import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { TABLES, TABLE_NAMES, type ColumnKind, type TableName, type Tables } from "./schema.ts"

const SQL_TYPES: Record<ColumnKind, string> = {
  text: "TEXT",
  int: "INTEGER",
  real: "REAL",
  bool: "INTEGER",
  json: "TEXT",
}
const quote = (name: string) => `"${name}"`

/** Text columns that full-text search covers, by table. */
export const SEARCHED = {
  issues: ["title", "description"],
  comments: ["body"],
  projects: ["name", "summary", "description"],
  documents: ["title", "body"],
} as const satisfies { [T in TableName]?: readonly (keyof Tables[T])[] }

export type SearchedTable = keyof typeof SEARCHED

/** Where the workspace lives when neither --db nor FURROW_DB says otherwise. */
export function defaultDbPath(): string {
  const home = homedir()
  const base =
    process.platform === "win32"
      ? (process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"))
      : process.platform === "darwin"
        ? join(home, "Library", "Application Support")
        : (process.env.XDG_DATA_HOME ?? join(home, ".local", "share"))
  return join(base, "furrow", "furrow.db")
}

/** Opens the database file, creating it and adding any missing tables or columns. */
export function openDb(path: string): Database {
  // A bare file name has the folder ".", which mkdir refuses on Windows. The full path works everywhere.
  if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true })
  const db = new Database(path, { create: true })
  const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'").all()
  if (tables.length > 0 && !tables.some(({ name }) => name === "issues_fts")) {
    db.close()
    throw new Error("the file is a database of another program")
  }
  db.run("PRAGMA busy_timeout = 5000")
  db.run("PRAGMA journal_mode = WAL")
  db.run("PRAGMA synchronous = NORMAL")
  db.transaction(() => {
    for (const table of TABLE_NAMES) migrateTable(db, table)
    // One row per commit. Other processes read it to learn which rows changed.
    db.run(
      "CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, actorId TEXT, label TEXT, rows TEXT)",
    )
    for (const table of Object.keys(SEARCHED) as SearchedTable[]) createSearchIndex(db, table)
  })()
  return db
}

function migrateTable(db: Database, table: TableName): void {
  const columns = Object.entries(TABLES[table]) as [string, ColumnKind][]
  const definitions = columns.map(
    ([name, kind]) => `${quote(name)} ${SQL_TYPES[kind]}${name === "id" ? " PRIMARY KEY" : ""}`,
  )
  db.run(`CREATE TABLE IF NOT EXISTS ${table} (${definitions.join(", ")})`)
  const existing = new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${table})`)
      .all()
      .map((column) => column.name),
  )
  for (const [name, kind] of columns) {
    if (!existing.has(name)) db.run(`ALTER TABLE ${table} ADD COLUMN ${quote(name)} ${SQL_TYPES[kind]}`)
  }
}

function createSearchIndex(db: Database, table: SearchedTable): void {
  const columns = SEARCHED[table].join(", ")
  const values = (row: "new" | "old") => SEARCHED[table].map((column) => `${row}.${column}`).join(", ")
  const index = `${table}_fts`
  const remove = `INSERT INTO ${index}(${index}, rowid, ${columns}) VALUES ('delete', old.rowid, ${values("old")});`
  const add = `INSERT INTO ${index}(rowid, ${columns}) VALUES (new.rowid, ${values("new")});`
  db.run(
    `CREATE VIRTUAL TABLE IF NOT EXISTS ${index} USING fts5(${columns}, content='${table}', content_rowid='rowid', tokenize='unicode61')`,
  )
  db.run(`CREATE TRIGGER IF NOT EXISTS ${index}_insert AFTER INSERT ON ${table} BEGIN ${add} END`)
  db.run(`CREATE TRIGGER IF NOT EXISTS ${index}_delete AFTER DELETE ON ${table} BEGIN ${remove} END`)
  db.run(
    `CREATE TRIGGER IF NOT EXISTS ${index}_update AFTER UPDATE OF ${columns} ON ${table} BEGIN ${remove} ${add} END`,
  )
}

type SqlValue = string | number | null

function encode(kind: ColumnKind, value: unknown): SqlValue {
  if (value === null || value === undefined) return null
  if (kind === "json") return JSON.stringify(value)
  if (kind === "bool") return value ? 1 : 0
  return value as SqlValue
}

function decode(kind: ColumnKind, value: SqlValue): unknown {
  if (kind === "bool") return value === 1
  if (value === null) return null
  return kind === "json" ? JSON.parse(value as string) : value
}

function decodeRow<T extends TableName>(table: T, raw: Record<string, SqlValue>): Tables[T] {
  const row: Record<string, unknown> = {}
  for (const [name, kind] of Object.entries(TABLES[table]) as [string, ColumnKind][])
    row[name] = decode(kind, raw[name] ?? null)
  return row as unknown as Tables[T]
}

export function readTable<T extends TableName>(db: Database, table: T): Tables[T][] {
  return db
    .query<Record<string, SqlValue>, []>(`SELECT * FROM ${table} ORDER BY rowid`)
    .all()
    .map((raw) => decodeRow(table, raw))
}

export function readRow<T extends TableName>(db: Database, table: T, id: string): Tables[T] | null {
  const raw = db.query<Record<string, SqlValue>, [string]>(`SELECT * FROM ${table} WHERE id = ?`).get(id)
  return raw ? decodeRow(table, raw) : null
}

/** Columns and the insert statement of every table, worked out once because imports write thousands of rows. */
const WRITERS = Object.fromEntries(
  TABLE_NAMES.map((table) => {
    const columns = Object.entries(TABLES[table]) as [string, ColumnKind][]
    const names = columns.map(([name]) => quote(name))
    const updates = names.slice(1).map((name) => `${name} = excluded.${name}`)
    // An upsert keeps the rowid, which the search index refers to. INSERT OR REPLACE would change it.
    const sql = `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")}) ON CONFLICT(id) DO UPDATE SET ${updates.join(", ")}`
    return [table, { columns, sql }]
  }),
) as Record<TableName, { columns: [string, ColumnKind][]; sql: string }>

export function writeRow<T extends TableName>(db: Database, table: T, row: Tables[T]): void {
  const { columns, sql } = WRITERS[table]
  const values = row as unknown as Record<string, unknown>
  db.query(sql).run(...columns.map(([name, kind]) => encode(kind, values[name])))
}

export function deleteRow(db: Database, table: TableName, id: string): void {
  db.query(`DELETE FROM ${table} WHERE id = ?`).run(id)
}
