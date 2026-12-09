import { type Json, mergeInto } from './patch'

export interface DocSnap {
  path: string
  exists: boolean
  data: Json | undefined
  /** サーバー未確定の内容（以前の訪問時の写しなど）なら true */
  fromCache: boolean
}

export interface ColSnap {
  path: string
  docs: { id: string; data: Json }[]
  fromCache: boolean
}

export type Unsubscribe = () => void
export type StoreKind = 'claude' | 'idb' | 'memory'

/**
 * 文書ストアの共通インターフェース。パスは利用者ごとの領域からの相対パス。
 * 「profile」のような 1 区切りは文書、「log/2026-12」はコレクション、
 * 「log/2026-12/2026-12-09_ab12cd」は文書。
 */
export interface DocStore {
  readonly kind: StoreKind
  watchDoc(path: string, next: (snap: DocSnap) => void, error?: (e: unknown) => void): Unsubscribe
  watchCollection(path: string, next: (snap: ColSnap) => void, error?: (e: unknown) => void): Unsubscribe
  getDoc(path: string): Promise<DocSnap>
  getCollection(path: string): Promise<ColSnap>
  /** マージ更新。文書がなければ作る */
  merge(path: string, patch: Json): Promise<void>
}

/** 端末内保存の入れ物（メモリまたは IndexedDB） */
export interface KvBackend {
  get(path: string): Promise<Json | undefined>
  /** prefix で始まるキーをすべて返す */
  list(prefix: string): Promise<{ path: string; data: Json }[]>
  put(path: string, data: Json): Promise<void>
  /** 複数の接続から書き込める保存先では、読み取りとマージ更新をひとまとめにする。 */
  merge?(path: string, patch: Json): Promise<void>
}

export class MemoryBackend implements KvBackend {
  private readonly map = new Map<string, Json>()
  async get(path: string) {
    return this.map.get(path)
  }
  async list(prefix: string) {
    const out: { path: string; data: Json }[] = []
    for (const [path, data] of this.map) if (path.startsWith(prefix)) out.push({ path, data })
    return out.sort((a, b) => (a.path < b.path ? -1 : 1))
  }
  async put(path: string, data: Json) {
    this.map.set(path, data)
  }
}

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'))
const idOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** 端末内に保存する文書ストア。独立版とテストで使う */
export class LocalDocStore implements DocStore {
  private readonly docWatchers = new Map<string, Set<(snap: DocSnap) => void>>()
  private readonly colWatchers = new Map<string, Set<(snap: ColSnap) => void>>()
  private queue: Promise<void> = Promise.resolve()

  constructor(
    readonly kind: StoreKind,
    private readonly backend: KvBackend,
  ) {}

  async getDoc(path: string): Promise<DocSnap> {
    const data = await this.backend.get(path)
    return { path, exists: data !== undefined, data, fromCache: false }
  }

  async getCollection(path: string): Promise<ColSnap> {
    const prefix = `${path}/`
    const all = await this.backend.list(prefix)
    const docs = all
      .filter((d) => !d.path.slice(prefix.length).includes('/'))
      .map((d) => ({ id: idOf(d.path), data: d.data }))
    return { path, docs, fromCache: false }
  }

  watchDoc(path: string, next: (snap: DocSnap) => void, error?: (e: unknown) => void): Unsubscribe {
    const set = this.docWatchers.get(path) ?? new Set()
    this.docWatchers.set(path, set)
    set.add(next)
    this.getDoc(path).then((snap) => set.has(next) && next(snap), error)
    return () => set.delete(next)
  }

  watchCollection(path: string, next: (snap: ColSnap) => void, error?: (e: unknown) => void): Unsubscribe {
    const set = this.colWatchers.get(path) ?? new Set()
    this.colWatchers.set(path, set)
    set.add(next)
    this.getCollection(path).then((snap) => set.has(next) && next(snap), error)
    return () => set.delete(next)
  }

  merge(path: string, patch: Json): Promise<void> {
    // 読んでから書くので、順番に 1 つずつ処理する
    const run = this.queue.then(async () => {
      if (this.backend.merge) {
        await this.backend.merge(path, patch)
      } else {
        const current = await this.backend.get(path)
        await this.backend.put(path, mergeInto(current, patch))
      }
      await this.notify(path)
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  /** 別のタブで変更があった時などに、監視中の文書を読み直して通知する */
  async notify(path: string): Promise<void> {
    const docSet = this.docWatchers.get(path)
    if (docSet?.size) {
      const snap = await this.getDoc(path)
      for (const fn of docSet) fn(snap)
    }
    const colSet = this.colWatchers.get(parentOf(path))
    if (colSet?.size) {
      const snap = await this.getCollection(parentOf(path))
      for (const fn of colSet) fn(snap)
    }
  }
}

export function memoryStore(): LocalDocStore {
  return new LocalDocStore('memory', new MemoryBackend())
}
