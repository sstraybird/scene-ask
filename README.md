# 场景提问

本地桌面应用。打开本机视频和已有字幕，选中一句，向 Gemini 提问。没有账号，没有云同步。

问答、复习卡片和视频上传记录都写在这台电脑的 SQLite 数据库里。Gemini API 密钥也只保存在这个数据库中，不会写进日志或仓库。

## 环境

- Node.js 22 或更新版本
- 能打开 Electron 窗口的桌面环境

## 本地运行

```bash
npm install
npm run dev
```

`npm run dev` 会先准备 Windows 版 libmpv（`resources/win32/libmpv-2.dll`）。播放在主进程里加载这份库，用软件渲染把画面画到页面上，字幕跟随 `time-pos`。

检查类型、跑测试，以及用构建结果启动：

```bash
npm test
npm run typecheck
npm run build
npm start
```

有图形界面时，构建之后可以再跑一遍窗口检查。Linux 上如果没有桌面，用 `xvfb-run`：

```bash
npm run build
xvfb-run -a npm run smoke
```

## 怎么用

1. 打开「设置」，保存 Gemini API 密钥。回答语言默认是中文，也可以改成 English。字幕语言默认是「自动」。
2. 在「播放提问」里打开本地视频，再加载对应的字幕文件。支持现成的 SRT、WebVTT、ASS/SSA，不会自动生成字幕。
3. 字幕会跟着播放滚动，当前句会高亮。点一句，视频会跳到那一句，并选中它。
4. 用三个预设问题（这句是什么意思 / 为什么这么说 / 有没有更常见的说法）或自己的文字提问。
5. 一部视频的第一次提问会把**完整视频**上传到 Gemini。之后的问题复用这次上传，并带上这部视频在本地保存的全部对话、当前字幕和时间。
6. 「保存这轮问答」会记下视频路径、当前句、时间、问题、回答，以及这一轮之前的对话。
7. 「复习」按视频列出卡片。打开卡片会回到原视频的那一句，并显示保存的问答。如果文件已经挪走，会请你重新选择；卡片上的文字保持不变。

## 上传规则

- 同一部视频以文件路径区分。上传记录里记着 Gemini 文件引用和上传时间。
- 上传超过 48 小时，或 Gemini 表示文件不存在，会重新上传完整视频，替换文件引用，对话仍用本地记录。
- 视频超过 2GB 时，上传前会先警告。取消则不会上传；继续则上传，若服务拒绝，会把原因显示出来。

## 数据放在哪

Electron 的用户数据目录下的 `scene-ask.sqlite`：

- Linux：`~/.config/scene-ask/scene-ask.sqlite`
- macOS：`~/Library/Application Support/scene-ask/scene-ask.sqlite`
- Windows：`%APPDATA%\scene-ask\scene-ask.sqlite`

不要把这个文件提交到仓库。

## 不在这个版本里

账号、云同步、多设备、自动字幕、上传前剪辑。

真实的 Gemini 调用需要你自己的密钥。仓库里的测试用的是假接口，不会联网提问。
