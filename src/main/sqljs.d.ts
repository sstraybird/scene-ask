declare module 'sql.js' {
  export type SqlValue = string | number | bigint | null | Uint8Array

  export interface Statement {
    bind(values?: SqlValue[]): boolean
    step(): boolean
    getAsObject(): Record<string, SqlValue>
    free(): boolean
  }

  export interface Database {
    run(sql: string, params?: SqlValue[]): Database
    prepare(sql: string): Statement
    export(): Uint8Array
    close(): void
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | null) => Database
  }

  export default function initSqlJs(config?: { wasmBinary?: ArrayBuffer | Uint8Array }): Promise<SqlJsStatic>
}
