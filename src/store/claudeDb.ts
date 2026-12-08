import type { ColSnap, DocSnap, DocStore, Unsubscribe } from './docstore'
import type { Json } from './patch'

/** Claude 版データベースのうち、このアプリが使う部分だけを型にしたもの */
export interface DbMeta {
  fromCache: boolean
  hasPendingWrites: boolean
}
export interface DbDocSnap {
  id: string
  exists: boolean
  data(): Json | undefined
  metadata: DbMeta
}
export interface DbQuerySnap {
  docs: DbDocSnap[]
  metadata: DbMeta
}
export interface DbError {
  code: string
  message: string
}
export interface DbDocRef {
  get(): Promise<DbDocSnap>
  set(data: Json): Promise<void>
  update(data: Json): Promise<void>
  onSnapshot(next: (snap: DbDocSnap) => void, error?: (e: DbError) => void): Unsubscribe
}
export interface DbColRef {
  get(): Promise<DbQuerySnap>
  onSnapshot(next: (snap: DbQuerySnap) => void, error?: (e: DbError) => void): Unsubscribe
}
export interface DbLike {
  doc(path: string): DbDocRef
  collection(path: string): DbColRef
}

export function errorCode(e: unknown): string {
  if (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string') return e.code
  return 'unavailable'
}

/** やり直しても成功しないエラーか */
export function isPermanent(code: string): boolean {
  return code === 'invalid_argument' || code === 'quota_exceeded' || code === 'transform_error'
}

const unconfirmed = (meta: DbMeta): boolean => meta.fromCache || meta.hasPendingWrites

/**
 * Claude 版データベースの文書ストア。
 * - 文書ごとに書き込みを 1 つずつ順番に行う
 * - 文書の作成（set）は、サーバーが確定した読み取りで「存在しない」と分かった時だけ行う。
 *   それ以外の変更はすべて update（マージ）で行い、既存の内容を置き換えない
 */
export class ClaudeDocStore implements DocStore {
  readonly kind = 'claude' as const
  private readonly known = new Set<string>()
  private readonly queues = new Map<string, Promise<void>>()

  constructor(
    private readonly db: DbLike,
    /** 利用者ごとの領域。例: data/users/<id> */
    readonly root: string,
  ) {}

  private full(path: string): string {
    return `${this.root}/${path}`
  }

  private toDoc(path: string, snap: DbDocSnap): DocSnap {
    const fromCache = unconfirmed(snap.metadata)
    if (snap.exists && !fromCache) this.known.add(path)
    return { path, exists: snap.exists, data: snap.exists ? snap.data() : undefined, fromCache }
  }

  private toCol(path: string, snap: DbQuerySnap): ColSnap {
    const fromCache = unconfirmed(snap.metadata)
    const docs: { id: string; data: Json }[] = []
    for (const doc of snap.docs) {
      const data = doc.exists ? doc.data() : undefined
      if (!data) continue
      docs.push({ id: doc.id, data })
      if (!fromCache && !unconfirmed(doc.metadata)) this.known.add(`${path}/${doc.id}`)
    }
    return { path, docs, fromCache }
  }

  async getDoc(path: string): Promise<DocSnap> {
    return this.toDoc(path, await this.db.doc(this.full(path)).get())
  }

  async getCollection(path: string): Promise<ColSnap> {
    return this.toCol(path, await this.db.collection(this.full(path)).get())
  }

  watchDoc(path: string, next: (snap: DocSnap) => void, error?: (e: unknown) => void): Unsubscribe {
    return this.db.doc(this.full(path)).onSnapshot((snap) => next(this.toDoc(path, snap)), error)
  }

  watchCollection(path: string, next: (snap: ColSnap) => void, error?: (e: unknown) => void): Unsubscribe {
    return this.db.collection(this.full(path)).onSnapshot((snap) => next(this.toCol(path, snap)), error)
  }

  merge(path: string, patch: Json): Promise<void> {
    const previous = this.queues.get(path) ?? Promise.resolve()
    const run = previous.then(() => this.write(path, patch))
    const tail = run.catch(() => undefined)
    this.queues.set(path, tail)
    void tail.then(() => {
      if (this.queues.get(path) === tail) this.queues.delete(path)
    })
    return run
  }

  private async write(path: string, patch: Json): Promise<void> {
    const ref = this.db.doc(this.full(path))
    if (this.known.has(path)) {
      try {
        await ref.update(patch)
        return
      } catch (e) {
        // 文書が消えていた場合も invalid_argument になるので、読み直して確かめる
        if (errorCode(e) !== 'invalid_argument') throw e
        this.known.delete(path)
      }
    }
    const snap = await ref.get()
    if (unconfirmed(snap.metadata)) {
      throw { code: 'unavailable', message: 'サーバーの確定した読み取りがまだありません' } satisfies DbError
    }
    if (snap.exists) await ref.update(patch)
    else await ref.set(patch)
    this.known.add(path)
  }
}
