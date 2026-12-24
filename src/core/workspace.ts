import type { Database } from "bun:sqlite"
import { deleteRow, openDb, readRow, readTable, writeRow } from "./db.ts"
import { TABLE_NAMES, type TableName, type Tables, type User } from "./schema.ts"

export type Change = {
  [T in TableName]: { table: T; id: string; before: Tables[T] | null; after: Tables[T] | null }
}[TableName]

export interface Commit {
  /** What happened, in the past tense: "Moved NAV-12 to Done". */
  label: string
  /** The whole workspace was replaced. `changes` is empty then, and any id may be gone. */
  replaced?: true
  actorId: string
  at: number
  changes: Change[]
  /** False for commits that undo skips, such as reading a notification. */
  undoable: boolean
  /** "external" commits come from another process, such as the command line or an agent. */
  origin: "local" | "undo" | "redo" | "external"
}

type RowChange<T extends TableName> = { table: T; id: string; before: Tables[T] | null; after: Tables[T] | null }
type Listener = (commit: Commit) => void
type LogEntry = { seq: number; at: number; actorId: string; label: string; rows: string | null }

/** History, filters, templates and drafts may name things that are gone. */
const LOOSE: readonly TableName[] = ["activities", "views", "templates", "drafts"]

/** Log entries kept for other processes. A process that falls further behind reloads everything. */
const LOG_LIMIT = 5000

/**
 * The whole workspace in memory, backed by SQLite.
 *
 * Reads are plain object lookups. Every write runs inside `transact`, which saves the changed rows in one
 * database transaction, tells subscribers, and records the change for undo. `sync` picks up commits
 * that other processes made.
 */
export class Workspace {
  readonly db: Database
  /** Who the changes of this process belong to. */
  actorId = ""
  /** The current time. Tests and the demo recording replace it. */
  now: () => number = Date.now
  /** Goes up by one with every commit. */
  version = 0

  private readonly rows = Object.fromEntries(TABLE_NAMES.map((name) => [name, new Map()])) as unknown as {
    [T in TableName]: Map<string, Tables[T]>
  }
  private readonly tableVersions = Object.fromEntries(TABLE_NAMES.map((name) => [name, 0])) as Record<TableName, number>
  private readonly caches = new Map<string, { version: number; value: unknown }>()
  private readonly listeners = new Set<Listener>()
  private undoStack: Commit[] = []
  private redoStack: Commit[] = []
  private pending: Change[] | null = null
  private seq = 0
  private dataVersion = 0

  constructor(path: string) {
    this.db = openDb(path)
    this.dataVersion = this.readDataVersion()
    this.db.transaction(() => this.reload())()
  }

  close(): void {
    this.listeners.clear()
    this.db.close()
  }

  // Reads

  get<T extends TableName>(table: T, id: string | null | undefined): Tables[T] | undefined {
    return id ? this.rows[table].get(id) : undefined
  }

  all<T extends TableName>(table: T): readonly Tables[T][] {
    return this.cached(table, table, () => [...this.rows[table].values()])
  }

  /** Rows of a table grouped by one field. Array fields list the row under each of their values. */
  index<T extends TableName>(table: T, field: keyof Tables[T] & string): ReadonlyMap<string, readonly Tables[T][]> {
    return this.cached(table, `${table}.${field}`, () => {
      const groups = new Map<string, Tables[T][]>()
      for (const row of this.rows[table].values()) {
        const value = row[field] as unknown
        for (const key of Array.isArray(value) ? value : [value]) {
          if (key === null) continue
          const group = groups.get(String(key))
          if (group) group.push(row)
          else groups.set(String(key), [row])
        }
      }
      return groups
    })
  }

  /** The rows whose `field` equals `value`. */
  where<T extends TableName>(table: T, field: keyof Tables[T] & string, value: string): readonly Tables[T][] {
    return this.index(table, field).get(value) ?? []
  }

  private cached<V>(table: TableName, key: string, compute: () => V): V {
    const version = this.tableVersions[table]
    const hit = this.caches.get(key)
    if (hit && hit.version === version) return hit.value as V
    const value = compute()
    this.caches.set(key, { version, value })
    return value
  }

  /** The person using this workspace. */
  get me(): User {
    const me = this.get("users", this.setting("me", ""))
    if (!me) throw new Error("This workspace has no user yet. Create it with createWorkspace or the sample data.")
    return me
  }

  setting<V>(id: string, fallback: V): V {
    const row = this.get("settings", id)
    return row ? (row.value as V) : fallback
  }

  // Writes

  /**
   * Runs `fn`, saves every row it changed, and returns its result. Nested calls join the outer transaction.
   * When `fn` throws, nothing changes. A label function receives the result, for labels that name a new row.
   */
  transact<R>(label: string | ((result: R) => string), fn: () => R, options: { undoable?: boolean } = {}): R {
    if (this.pending) return fn()
    const { result, commit } = this.commit(label, "local", fn)
    if (!commit) return result
    if (options.undoable === false) {
      // Rows that are gone for good cannot take part in an undo any more.
      const gone = new Set(commit.changes.filter((change) => change.after === null).map((change) => change.id))
      const intact = (step: Commit) => !step.changes.some((change) => gone.has(change.id))
      this.undoStack = this.undoStack.filter(intact)
      this.redoStack = this.redoStack.filter(intact)
      this.emit({ ...commit, undoable: false })
    } else {
      this.undoStack.push(commit)
      if (this.undoStack.length > 200) this.undoStack.shift()
      this.redoStack = []
      this.emit(commit)
    }
    return result
  }

  private commit<R>(
    describe: string | ((result: R) => string),
    origin: Commit["origin"],
    fn: () => R,
  ): { result: R; commit: Commit | null } {
    const at = this.now()
    const pending: Change[] = []
    let external: Commit[] = []
    this.db.run("BEGIN IMMEDIATE")
    try {
      // The write lock is held from here on, so nobody can commit between this read and our write.
      external = this.pull()
      this.pending = pending
      const result = fn()
      const label = typeof describe === "string" ? describe : describe(result)
      const changes = this.save(pending)
      this.log(label, at, changes)
      this.db.run("COMMIT")
      return {
        result,
        commit: changes.length > 0 ? { label, actorId: this.actorId, at, changes, undoable: true, origin } : null,
      }
    } catch (error) {
      for (const change of pending.toReversed()) this.put(change.table, change.id, change.before)
      this.db.run("ROLLBACK")
      throw error
    } finally {
      this.pending = null
      for (const other of external) this.emit(other)
    }
  }

  insert<T extends TableName>(table: T, row: Tables[T]): Tables[T] {
    if (this.rows[table].has(row.id)) throw new Error(`${table} already has a row with id ${row.id}`)
    this.record(table, row.id, null, row)
    return row
  }

  /** Changes the given fields. Returns the new row, or the current one when nothing differs. */
  update<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>): Tables[T] {
    const before = this.rows[table].get(id)
    if (!before) throw new Error(`${table} has no row with id ${id}`)
    if (!Object.entries(patch).some(([field, value]) => !same(before[field as keyof Tables[T]], value))) return before
    const after = { ...before, ...patch }
    this.record(table, id, before, after)
    return after
  }

  remove<T extends TableName>(table: T, id: string): void {
    const before = this.rows[table].get(id)
    if (before) this.record(table, id, before, null)
  }

  setSetting(id: string, value: unknown): void {
    this.transact(
      `Changed ${id}`,
      () => {
        if (this.get("settings", id)) this.update("settings", id, { value })
        else this.insert("settings", { id, value })
      },
      { undoable: false },
    )
  }

  private record<T extends TableName>(table: T, id: string, before: Tables[T] | null, after: Tables[T] | null): void {
    if (!this.pending) throw new Error(`Changing ${table} needs a transaction`)
    this.pending.push({ table, id, before, after } as Change)
    this.put(table, id, after)
  }

  private put<T extends TableName>(table: T, id: string, row: Tables[T] | null): void {
    if (row) this.rows[table].set(id, row)
    else this.rows[table].delete(id)
    this.tableVersions[table]++
  }

  /** Writes the net effect of `changes` and returns it with one entry per row. */
  private save(changes: Change[]): Change[] {
    const net = new Map<string, Change>()
    for (const change of changes) {
      const key = `${change.table}:${change.id}`
      const first = net.get(key)
      net.set(key, (first ? { ...change, before: first.before } : change) as Change)
    }
    const saved = [...net.values()].filter((change) => change.before !== null || change.after !== null)
    for (const change of saved) {
      if (change.after) writeRow(this.db, change.table, change.after)
      else deleteRow(this.db, change.table, change.id)
    }
    return saved
  }

  private log(label: string, at: number, changes: Change[]): void {
    if (changes.length === 0) return
    const rows = JSON.stringify(changes.map((change) => [change.table, change.id]))
    const { lastInsertRowid } = this.db
      .query("INSERT INTO log (at, actorId, label, rows) VALUES (?, ?, ?, ?)")
      .run(at, this.actorId, label, rows)
    this.seq = Number(lastInsertRowid)
    this.db.query("DELETE FROM log WHERE seq <= ?").run(this.seq - LOG_LIMIT)
  }

  // Undo

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  /**
   * Reverts this process's latest commit and returns it, or null when there is none. When something else has changed
   * the same things since, nothing changes, the step is dropped, and the error says so.
   */
  undo(): Commit | null {
    return this.revert(this.undoStack, this.redoStack, "undo")
  }

  redo(): Commit | null {
    return this.revert(this.redoStack, this.undoStack, "redo")
  }

  private revert(from: Commit[], to: Commit[], origin: "undo" | "redo"): Commit | null {
    const target = from.at(-1)
    if (!target) return null
    const { commit } = this.commit(`${origin === "undo" ? "Undid" : "Redid"}: ${target.label}`, origin, () => {
      const current = from.pop() === target
      if (!current || target.changes.some((change) => this.overtaken(change)))
        throw new Error(`Cannot ${origin} "${target.label}": something changed it again since`)
      for (const change of target.changes.toReversed()) this.applyInverse(change)
      if (this.leavesGaps(target.changes))
        throw new Error(`Cannot ${origin} "${target.label}": something else uses it now`)
    })
    if (commit) {
      to.push({ ...target, changes: commit.changes })
      this.emit({ ...commit, label: target.label })
    }
    return target
  }

  /** True when another process or a sync has changed what the change left behind. */
  private overtaken<T extends TableName>({ table, id, before, after }: RowChange<T>): boolean {
    const current = this.rows[table].get(id)
    if (!current || !after) return current !== undefined || after !== null
    if (!before) return !sameRow(after, current)
    return changedFields(before, after).some((field) => {
      if (same(current[field], after[field]) || Array.isArray(after[field])) return false
      if (field === "updatedAt") return false
      // Issue numbers that others took stay taken. Taking one again would use it twice.
      return !(field === "nextNumber" && before[field] < after[field])
    })
  }

  /** True when a row points at something that reverting `changes` took away, or that somebody else deleted. */
  private leavesGaps(changes: Change[]): boolean {
    const removed = new Set(changes.flatMap((change) => (change.before === null ? change.id : [])))
    const tables = TABLE_NAMES.filter((table) => !LOOSE.includes(table))
    const pointsAtRemoved = (row: object) => references(row).some((id) => removed.has(id))
    if (removed.size > 0 && tables.some((table) => this.all(table).some(pointsAtRemoved))) return true
    return changes.some(({ table, before, after }) => {
      if (LOOSE.includes(table)) return false
      const known = new Set(references(after))
      return references(before).some((id) => !known.has(id) && !TABLE_NAMES.some((name) => this.rows[name].has(id)))
    })
  }

  /** Restores only what the change touched, so later edits to other fields and other list entries survive an undo. */
  private applyInverse<T extends TableName>({ table, id, before, after }: RowChange<T>): void {
    if (before === null) return this.remove(table, id)
    if (after === null) return void this.insert(table, before)
    const current = this.rows[table].get(id)!
    const patch: Partial<Tables[T]> = {}
    for (const field of changedFields(before, after)) {
      if (same(current[field], after[field])) patch[field] = before[field]
      else if (Array.isArray(after[field]))
        patch[field] = revertList(current[field] as unknown[], before[field] as unknown[], after[field]) as never
    }
    this.update(table, id, patch)
  }

  // Other processes

  /** Applies commits that other processes made since the last call. Returns true when there were any. */
  sync(): boolean {
    // One read transaction, so that rows of a commit made meanwhile do not mix with older ones.
    const commits = this.db.transaction(() => this.pull())()
    for (const commit of commits) this.emit(commit)
    return commits.length > 0
  }

  private pull(): Commit[] {
    const dataVersion = this.readDataVersion()
    if (dataVersion === this.dataVersion) return []
    this.dataVersion = dataVersion
    const entries = this.db
      .query<LogEntry, [number]>("SELECT seq, at, actorId, label, rows FROM log WHERE seq > ? ORDER BY seq")
      .all(this.seq)
    const first = entries[0]
    if (!first) return []
    const last = entries.at(-1)!
    if (first.seq > this.seq + 1 || entries.some((entry) => entry.rows === null)) {
      this.reload()
      return [
        {
          label: last.label,
          actorId: last.actorId,
          at: last.at,
          changes: [],
          replaced: true,
          undoable: false,
          origin: "external",
        },
      ]
    }
    this.seq = last.seq
    return entries.map((entry) => {
      const changes: Change[] = []
      for (const [table, id] of JSON.parse(entry.rows!) as [TableName, string][]) {
        const before = this.rows[table].get(id) ?? null
        const after = readRow(this.db, table, id)
        if (before && after && sameRow(before, after)) continue
        changes.push({ table, id, before, after } as Change)
        this.put(table, id, after)
      }
      return { label: entry.label, actorId: entry.actorId, at: entry.at, changes, undoable: false, origin: "external" }
    })
  }

  /** Replaces the content of every table, for sample data and imports. */
  replaceAll(label: string, tables: { [T in TableName]: Tables[T][] }): void {
    this.db.transaction(() => {
      for (const table of TABLE_NAMES) {
        this.db.run(`DELETE FROM ${table}`)
        for (const row of tables[table]) writeRow(this.db, table, row as Tables[typeof table])
      }
      this.db
        .query("INSERT INTO log (at, actorId, label, rows) VALUES (?, ?, ?, NULL)")
        .run(this.now(), this.actorId, label)
      this.reload()
    })()
    this.emit({
      label,
      actorId: this.actorId,
      at: this.now(),
      changes: [],
      replaced: true,
      undoable: false,
      origin: "local",
    })
  }

  /** Reads everything again. Undo steps belong to the rows that were there before, so they end here. */
  private reload(): void {
    this.undoStack.length = 0
    this.redoStack.length = 0
    for (const table of TABLE_NAMES) {
      const map = this.rows[table] as Map<string, unknown>
      map.clear()
      for (const row of readTable(this.db, table)) map.set(row.id, row)
      this.tableVersions[table]++
    }
    this.seq = this.db.query<{ seq: number | null }, []>("SELECT MAX(seq) AS seq FROM log").get()?.seq ?? 0
    if (!this.rows.users.has(this.actorId)) this.actorId = this.setting("me", "")
  }

  private readDataVersion(): number {
    return this.db.query<{ data_version: number }, []>("PRAGMA data_version").get()!.data_version
  }

  // Subscriptions

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(commit: Commit): void {
    this.version++
    for (const listener of this.listeners) listener(commit)
  }
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

function changedFields<R extends object>(before: R, after: R): (keyof R)[] {
  return (Object.keys(before) as (keyof R)[]).filter((field) => !same(before[field], after[field]))
}

/** Takes out of a list what a change added, and puts back what it removed. */
function revertList(current: unknown[], before: unknown[], after: unknown[]): unknown[] {
  const kept = current.filter((entry) => before.includes(entry) || !after.includes(entry))
  return [...kept, ...before.filter((entry) => !after.includes(entry) && !kept.includes(entry))]
}

/** The ids of other rows inside a row, also in lists and nested fields. */
function references(value: unknown): string[] {
  if (typeof value === "string") return /^[a-z]{3}_[0-9a-z]{12}$/.test(value) ? [value] : []
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(references) : []
}

function sameRow(a: object, b: object): boolean {
  return Object.keys(b).every((key) => same(a[key as keyof typeof a], b[key as keyof typeof b]))
}
