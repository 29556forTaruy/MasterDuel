import type { DbColRef, DbDocRef, DbDocSnap, DbLike, DbMeta, DbQuerySnap } from '../../src/store/claudeDb'
import { clone, type Json, mergeInto } from '../../src/store/patch'

const CONFIRMED: DbMeta = { fromCache: false, hasPendingWrites: false }

/**
 * Claude 版データベースの文書化された挙動を模した偽物。
 * - update は文書がなければ invalid_argument で拒否する
 * - set は文書全体を置き換える
 * - 監視は最初に「以前の訪問時の写し」（fromCache: true）を届けてから確定した内容を届ける
 * - 自分の書き込みは hasPendingWrites: true の状態で先に見える
 * - offline の間は書き込みが unavailable で失敗する
 */
export class FakeDb implements DbLike {
  readonly data = new Map<string, Json>()
  readonly log: string[] = []
  offline = false
  /** true の間、get は確定していない読み取りを返す */
  staleReads = false
  private readonly docSubs = new Map<string, Set<(snap: DbDocSnap) => void>>()
  private readonly colSubs = new Map<string, Set<(snap: DbQuerySnap) => void>>()

  private snap(path: string, meta: DbMeta): DbDocSnap {
    const body = this.data.get(path)
    const frozen = body ? Object.freeze(clone(body)) : undefined
    return {
      id: path.slice(path.lastIndexOf('/') + 1),
      exists: body !== undefined,
      data: () => frozen,
      metadata: meta,
    }
  }

  private query(col: string, meta: DbMeta): DbQuerySnap {
    const prefix = `${col}/`
    const docs = [...this.data.keys()]
      .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
      .sort()
      .map((p) => this.snap(p, meta))
    return { docs, metadata: meta }
  }

  private emit(path: string, meta: DbMeta): void {
    for (const fn of this.docSubs.get(path) ?? []) fn(this.snap(path, meta))
    const col = path.slice(0, path.lastIndexOf('/'))
    for (const fn of this.colSubs.get(col) ?? []) fn(this.query(col, meta))
  }

  private async write(path: string, apply: () => void): Promise<void> {
    await Promise.resolve()
    if (this.offline) throw { code: 'unavailable', message: 'offline' }
    apply()
    this.emit(path, { fromCache: false, hasPendingWrites: true })
    await Promise.resolve()
    this.emit(path, CONFIRMED)
  }

  doc(path: string): DbDocRef {
    if (path.split('/').length % 2 !== 0) throw new TypeError(`文書のパスではありません: ${path}`)
    return {
      get: async () => this.snap(path, this.staleReads ? { fromCache: true, hasPendingWrites: false } : CONFIRMED),
      set: (data) =>
        this.write(path, () => {
          this.log.push(`set ${path}`)
          this.data.set(path, clone(data))
        }),
      update: (data) =>
        this.write(path, () => {
          const current = this.data.get(path)
          if (!current) throw { code: 'invalid_argument', message: 'no such document' }
          this.log.push(`update ${path}`)
          this.data.set(path, mergeInto(current, data))
        }),
      onSnapshot: (next) => {
        const set = this.docSubs.get(path) ?? new Set()
        this.docSubs.set(path, set)
        set.add(next)
        next({ ...this.snap(path, { fromCache: true, hasPendingWrites: false }), exists: false, data: () => undefined })
        void Promise.resolve().then(() => set.has(next) && next(this.snap(path, CONFIRMED)))
        return () => set.delete(next)
      },
    }
  }

  collection(path: string): DbColRef {
    if (path.split('/').length % 2 !== 1) throw new TypeError(`コレクションのパスではありません: ${path}`)
    return {
      get: async () => this.query(path, CONFIRMED),
      onSnapshot: (next) => {
        const set = this.colSubs.get(path) ?? new Set()
        this.colSubs.set(path, set)
        set.add(next)
        next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } })
        void Promise.resolve().then(() => set.has(next) && next(this.query(path, CONFIRMED)))
        return () => set.delete(next)
      },
    }
  }
}

/** 保留中の非同期処理を進める */
export async function settle(times = 30): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve()
}
