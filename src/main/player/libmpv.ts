import koffi, { type LibraryHandle } from 'koffi'
import path from 'node:path'
import { bgr0ToRgba, bgrStride, frameSize } from './pixels'

const MpvHandle = koffi.pointer('mpv_handle', koffi.opaque())
const MpvRender = koffi.pointer('mpv_render_context', koffi.opaque())

const MpvEvent = koffi.struct('mpv_event', {
  event_id: 'int',
  error: 'int',
  reply_userdata: 'uint64',
  data: 'void *'
})

const MpvProperty = koffi.struct('mpv_event_property', {
  name: 'string',
  format: 'int',
  data: 'void *'
})

const EndFile = koffi.struct('mpv_event_end_file_head', {
  reason: 'int',
  error: 'int'
})

const RenderParam = koffi.struct('mpv_render_param', {
  type: 'int',
  data: 'void *'
})

const API_TYPE = 1
const SW_SIZE = 17
const SW_FORMAT = 18
const SW_STRIDE = 19
const SW_POINTER = 20
const UPDATE_FRAME = 1
const FMT_FLAG = 3
const FMT_DOUBLE = 5
const FILE_LOADED = 8
const END_FILE = 7
const PLAYBACK_RESTART = 21
const PROPERTY_CHANGE = 22
const SHUTDOWN = 1

export type EngineEvent =
  | { kind: 'none' }
  | { kind: 'file-loaded' }
  | { kind: 'playback-restart' }
  | { kind: 'shutdown' }
  | { kind: 'end-file'; reason: number; error: number; message: string }
  | { kind: 'property'; name: string }
  | { kind: 'other' }

interface MpvFns {
  create: () => unknown
  setOption: (handle: unknown, name: string, value: string) => number
  initialize: (handle: unknown) => number
  command: (handle: unknown, args: Array<string | null>) => number
  setString: (handle: unknown, name: string, value: string) => number
  observe: (handle: unknown, reply: number, name: string, format: number) => number
  waitEvent: (handle: unknown, timeout: number) => unknown
  errorString: (code: number) => string
  terminate: (handle: unknown) => void
  renderCreate: (out: unknown[], handle: unknown, params: Array<{ type: number; data: unknown }>) => number
  renderUpdate: (render: unknown) => bigint | number
  renderFrame: (render: unknown, params: Array<{ type: number; data: unknown }>) => number
  renderSwap: (render: unknown) => void
  renderFree: (render: unknown) => void
}

/** In-process libmpv. One engine per worker thread: wait_event and the software renderer stay on that thread. */
export class LibmpvEngine {
  position = 0
  duration = 0
  paused = true
  private handle: unknown
  private context: unknown = null
  private width = 960
  private height = 540
  private pixels: unknown = null
  private pixelBytes = 0
  private readonly mpv: MpvFns
  private readonly copyMem: (dest: Buffer, src: unknown, length: number) => void
  private readonly swApi: Buffer
  private readonly bgrFormat: Buffer
  private readonly sizePtr: unknown
  private readonly stridePtr: unknown

  constructor(dllPath: string) {
    const kernel32 = koffi.load('kernel32.dll')
    const setDllDirectory = kernel32.func('int __stdcall SetDllDirectoryW(str16 path)')
    const resetDllDirectory = kernel32.func('int __stdcall SetDllDirectoryW(void *path)')
    this.copyMem = kernel32.func('void __stdcall RtlMoveMemory(void *dest, const void *src, size_t length)') as LibmpvEngine['copyMem']
    setDllDirectory(path.dirname(dllPath))
    let lib: LibraryHandle
    try {
      lib = koffi.load(dllPath)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`无法加载 libmpv（${dllPath}）。先运行 npm run libmpv。${detail}`)
    } finally {
      resetDllDirectory(null)
    }
    this.mpv = bind(lib)
    this.swApi = Buffer.from('sw\0')
    this.bgrFormat = Buffer.from('bgr0\0')
    this.sizePtr = koffi.alloc('int', 2)
    this.stridePtr = koffi.alloc('uint64', 1)

    const handle = this.mpv.create()
    if (!handle) throw new Error('mpv_create 失败')
    this.handle = handle
    this.option('vo', 'libmpv')
    this.option('hwdec', 'no')
    this.option('pause', 'yes')
    this.option('keep-open', 'yes')
    this.option('idle', 'yes')
    this.option('force-window', 'no')
    this.option('osc', 'no')
    this.option('load-scripts', 'no')
    this.option('sid', 'no')
    this.option('input-default-bindings', 'no')
    this.option('input-vo-keyboard', 'no')
    this.option('terminal', 'no')
    this.check(this.mpv.initialize(handle), '初始化播放器')
    this.check(this.mpv.observe(handle, 1, 'time-pos', FMT_DOUBLE), '监听播放位置')
    this.check(this.mpv.observe(handle, 2, 'duration', FMT_DOUBLE), '监听时长')
    this.check(this.mpv.observe(handle, 3, 'pause', FMT_FLAG), '监听暂停')
    this.attachRenderer()
  }

  resize(width: number, height: number): void {
    const next = frameSize(width, height)
    this.width = next.width
    this.height = next.height
  }

  open(filePath: string): void {
    this.position = 0
    this.duration = 0
    this.paused = true
    this.setString('pause', 'yes')
    this.check(this.mpv.command(this.handle, ['loadfile', filePath, 'replace', null]), '打开视频')
  }

  seek(seconds: number): void {
    this.setString('time-pos', String(seconds))
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    this.setString('pause', paused ? 'yes' : 'no')
  }

  setVolume(volume: number): void {
    const next = Math.min(100, Math.max(0, volume))
    this.setString('volume', String(next))
  }

  wait(timeoutSeconds: number): EngineEvent {
    const ptr = this.mpv.waitEvent(this.handle, timeoutSeconds)
    const event = koffi.decode(ptr, MpvEvent) as {
      event_id: number
      error: number
      data: unknown
    }
    if (event.event_id === FILE_LOADED) return { kind: 'file-loaded' }
    if (event.event_id === PLAYBACK_RESTART) return { kind: 'playback-restart' }
    if (event.event_id === SHUTDOWN) return { kind: 'shutdown' }
    if (event.event_id === END_FILE && event.data) {
      const end = koffi.decode(event.data, EndFile) as { reason: number; error: number }
      const message = end.reason === 4 ? this.mpv.errorString(end.error) : ''
      return { kind: 'end-file', reason: end.reason, error: end.error, message }
    }
    if (event.event_id === PROPERTY_CHANGE && event.data) {
      this.readProperty(event.data)
      return { kind: 'property', name: 'updated' }
    }
    return event.event_id === 0 ? { kind: 'none' } : { kind: 'other' }
  }

  render(force: boolean): { width: number; height: number; buffer: ArrayBuffer } | null {
    if (!this.context) return null
    const flags = Number(this.mpv.renderUpdate(this.context))
    if (!force && (flags & UPDATE_FRAME) === 0) return null
    const width = this.width
    const height = this.height
    const stride = bgrStride(width)
    const bytes = stride * height
    if (!this.pixels || this.pixelBytes < bytes) {
      this.pixels = koffi.alloc('uint8', bytes)
      this.pixelBytes = bytes
    }
    koffi.encode(this.sizePtr, 'int', [width, height], 2)
    koffi.encode(this.stridePtr, 'uint64', BigInt(stride))
    const rc = this.mpv.renderFrame(this.context, [
      { type: SW_SIZE, data: this.sizePtr },
      { type: SW_FORMAT, data: koffi.address(this.bgrFormat) },
      { type: SW_STRIDE, data: this.stridePtr },
      { type: SW_POINTER, data: this.pixels },
      { type: 0, data: null }
    ])
    if (rc < 0) throw new Error(`渲染画面失败：${this.mpv.errorString(rc)}`)
    this.mpv.renderSwap(this.context)
    const view = Buffer.allocUnsafe(bytes)
    this.copyMem(view, this.pixels, bytes)
    return { width, height, buffer: bgr0ToRgba(view, width, height, stride) }
  }

  destroy(): void {
    if (this.context) this.mpv.renderFree(this.context)
    this.context = null
    if (this.handle) this.mpv.terminate(this.handle)
    this.handle = null
  }

  private attachRenderer(): void {
    const out: unknown[] = [null]
    this.check(
      this.mpv.renderCreate(out, this.handle, [
        { type: API_TYPE, data: koffi.address(this.swApi) },
        { type: 0, data: null }
      ]),
      '创建渲染器'
    )
    this.context = out[0]
    if (!this.context) throw new Error('播放器没有返回渲染器')
  }

  private readProperty(ptr: unknown): void {
    const prop = koffi.decode(ptr, MpvProperty) as { name: string; format: number; data: unknown }
    if (prop.format === FMT_DOUBLE && prop.data) {
      const value = Number(koffi.decode(prop.data, 'double'))
      if (!Number.isFinite(value) || value < 0) return
      if (prop.name === 'time-pos') this.position = value
      if (prop.name === 'duration') this.duration = value
    }
    if (prop.format === FMT_FLAG && prop.data && prop.name === 'pause') {
      this.paused = Number(koffi.decode(prop.data, 'int')) !== 0
    }
  }

  private option(name: string, value: string): void {
    this.check(this.mpv.setOption(this.handle, name, value), `设置 ${name}`)
  }

  private setString(name: string, value: string): void {
    const rc = this.mpv.setString(this.handle, name, value)
    if (rc < 0) throw new Error(`设置 ${name} 失败：${this.mpv.errorString(rc)}`)
  }

  private check(rc: number, what: string): void {
    if (rc >= 0) return
    throw new Error(`${what}失败：${this.mpv.errorString(rc)}`)
  }
}

function bind(lib: LibraryHandle): MpvFns {
  if (!MpvHandle || !MpvRender || koffi.sizeof(MpvEvent) < 16 || koffi.sizeof(RenderParam) < 8) {
    throw new Error('libmpv 类型没有注册')
  }
  return {
    create: lib.func('mpv_handle *mpv_create()') as MpvFns['create'],
    setOption: lib.func('int mpv_set_option_string(mpv_handle *ctx, const char *name, const char *data)') as MpvFns['setOption'],
    initialize: lib.func('int mpv_initialize(mpv_handle *ctx)') as MpvFns['initialize'],
    command: lib.func('int mpv_command(mpv_handle *ctx, const char **args)') as MpvFns['command'],
    setString: lib.func('int mpv_set_property_string(mpv_handle *ctx, const char *name, const char *data)') as MpvFns['setString'],
    observe: lib.func('int mpv_observe_property(mpv_handle *ctx, uint64 reply, const char *name, int format)') as MpvFns['observe'],
    waitEvent: lib.func('void *mpv_wait_event(mpv_handle *ctx, double timeout)') as MpvFns['waitEvent'],
    errorString: lib.func('const char *mpv_error_string(int error)') as MpvFns['errorString'],
    terminate: lib.func('void mpv_terminate_destroy(mpv_handle *ctx)') as MpvFns['terminate'],
    renderCreate: lib.func(
      'int mpv_render_context_create(_Out_ mpv_render_context **res, mpv_handle *ctx, mpv_render_param *params)'
    ) as MpvFns['renderCreate'],
    renderUpdate: lib.func('uint64 mpv_render_context_update(mpv_render_context *ctx)') as MpvFns['renderUpdate'],
    renderFrame: lib.func('int mpv_render_context_render(mpv_render_context *ctx, mpv_render_param *params)') as MpvFns['renderFrame'],
    renderSwap: lib.func('void mpv_render_context_report_swap(mpv_render_context *ctx)') as MpvFns['renderSwap'],
    renderFree: lib.func('void mpv_render_context_free(mpv_render_context *ctx)') as MpvFns['renderFree']
  }
}
