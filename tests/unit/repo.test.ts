import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { DEFAULT_RANK_RULES, initialState } from '../../src/domain/rank'
import { jstToTs } from '../../src/domain/season'
import { scoreSeries } from '../../src/stats/rating'
import { tallyOf } from '../../src/stats/winrate'
import { ClaudeDocStore } from '../../src/store/claudeDb'
import { memoryStore } from '../../src/store/docstore'
import { openIdbStore } from '../../src/store/idb'
import { memorySmallStore } from '../../src/store/local'
import { mergeInto } from '../../src/store/patch'
import { type NewMatch, Repo, satisfied } from '../../src/store/repo'
import { FakeDb, settle } from './fakeDb'

const ROOT = 'data/users/u1'
const T0 = jstToTs(2026, 12, 9, 13, 0)

function clock(start = T0) {
  let t = start
  return () => {
    t += 1000
    return t
  }
}

const game = (result: NewMatch['result'], extra: Partial<NewMatch> = {}): NewMatch => ({
  mode: 'ranked',
  deck: 'd1',
  coin: 'heads',
  turn: 'first',
  opp: 'snake-eye',
  result,
  ...extra,
})

function claudeRepo(db: FakeDb, small = memorySmallStore(), now = clock()) {
  const repo = new Repo(small, now)
  repo.attach(new ClaudeDocStore(db, ROOT))
  return repo
}

describe('mergeInto / satisfied', () => {
  it('入れ子はマージし、配列は置き換える', () => {
    const merged = mergeInto({ a: { x: 1, y: [1, 2] }, b: 1 }, { a: { y: [3], z: 2 } })
    expect(merged).toEqual({ a: { x: 1, y: [3], z: 2 }, b: 1 })
  })
  it('更新時刻が新しいサーバー側の内容は「含んでいる」とみなす', () => {
    expect(satisfied({ m: { a: { u: 5, v: 'new' } } }, { m: { a: { u: 3, v: 'old' } } })).toBe(true)
    expect(satisfied({ m: { a: { u: 2, v: 'x' } } }, { m: { a: { u: 3, v: 'old' } } })).toBe(false)
    expect(satisfied(undefined, { m: {} })).toBe(false)
  })
})

describe('Repo（Claude 版データベース）', () => {
  it('記録するとすぐ画面に出て、サーバー確定後に送信待ちが空になる', async () => {
    const db = new FakeDb()
    const repo = claudeRepo(db)
    const m = repo.addMatch(game('win'))
    expect(repo.matches.value.map((x) => x.id)).toEqual([m.id])
    expect(repo.sync.value.pending).toBeGreaterThan(0)
    await settle()
    expect(repo.sync.value.pending).toBe(0)
    expect(repo.sync.value.state).toBe('ok')
    expect(repo.matches.value).toHaveLength(1)
    const path = `${ROOT}/log/2026-12/${m.day}~${repo.writer}`
    expect(db.data.get(path)?.m).toHaveProperty(m.id)
    expect(db.data.get(`${ROOT}/profile`)?.seasons).toEqual({ '2026-12': true })
  })

  it('文書の作成は 1 回だけで、以後はマージ更新する', async () => {
    const db = new FakeDb()
    const repo = claudeRepo(db)
    repo.addMatch(game('win'))
    await settle()
    repo.addMatch(game('loss'))
    await settle()
    const logWrites = db.log.filter((l) => l.includes('/log/'))
    expect(logWrites.filter((l) => l.startsWith('set'))).toHaveLength(1)
    expect(logWrites.filter((l) => l.startsWith('update'))).toHaveLength(1)
    expect(repo.matches.value).toHaveLength(2)
  })

  it('2 台で同時に記録しても互いの記録を消さない', async () => {
    const db = new FakeDb()
    const a = claudeRepo(db, memorySmallStore(), clock(T0))
    const b = claudeRepo(db, memorySmallStore(), clock(T0 + 500))
    a.addMatch(game('win'))
    b.addMatch(game('loss'))
    a.addMatch(game('win'))
    b.addMatch(game('win'))
    await settle(60)
    expect(a.matches.value).toHaveLength(4)
    expect(b.matches.value.map((m) => m.id)).toEqual(a.matches.value.map((m) => m.id))
    expect(a.sync.value.pending).toBe(0)
    expect(b.sync.value.pending).toBe(0)
  })

  it('他の端末の記録を編集・削除しても、新しい方が全端末で採用される', async () => {
    const db = new FakeDb()
    const a = claudeRepo(db, memorySmallStore(), clock(T0))
    const b = claudeRepo(db, memorySmallStore(), clock(T0 + 60_000))
    const m = a.addMatch(game('win'))
    await settle()
    b.updateMatch(m.id, { opp: 'tenpai', note: '型違い' })
    await settle()
    expect(a.findMatch(m.id)?.opp).toBe('tenpai')
    expect(a.findMatch(m.id)?.note).toBe('型違い')
    const removed = b.deleteMatch(m.id)
    await settle()
    expect(a.matches.value).toHaveLength(0)
    if (removed) b.restoreMatch(removed)
    await settle()
    expect(a.matches.value).toHaveLength(1)
  })

  it('通信できない間は送信待ちに残り、開き直した後に送られる', async () => {
    const db = new FakeDb()
    const small = memorySmallStore()
    db.offline = true
    const first = claudeRepo(db, small)
    const m = first.addMatch(game('win'))
    await settle()
    expect(first.sync.value.pending).toBeGreaterThan(0)
    expect(db.data.size).toBe(0)
    first.dispose()

    db.offline = false
    const second = claudeRepo(db, small)
    expect(second.matches.value.map((x) => x.id)).toEqual([m.id])
    await settle(60)
    expect(second.sync.value.pending).toBe(0)
    expect(second.matches.value.map((x) => x.id)).toEqual([m.id])
    expect([...db.data.keys()].some((k) => k.includes('/log/2026-12/'))).toBe(true)
  })

  it('保存先がない間の記録は消えず、接続後に送られる', async () => {
    const db = new FakeDb()
    const repo = new Repo(memorySmallStore(), clock())
    repo.addMatch(game('win'))
    repo.setUnavailable('接続できません')
    expect(repo.sync.value.state).toBe('nostore')
    expect(repo.matches.value).toHaveLength(1)
    repo.attach(new ClaudeDocStore(db, ROOT))
    await settle()
    expect(repo.sync.value.pending).toBe(0)
    expect(repo.matches.value).toHaveLength(1)
  })

  it('確定した読み取りがない間は文書を作らない', async () => {
    const db = new FakeDb()
    db.staleReads = true
    const repo = claudeRepo(db)
    repo.addMatch(game('win'))
    await settle()
    expect(db.log).toHaveLength(0)
    expect(repo.sync.value.pending).toBeGreaterThan(0)
  })

  it('ランク状態は記録から進み、手動設定が新しければそちらを使う', async () => {
    const db = new FakeDb()
    const repo = claudeRepo(db)
    repo.setRank(initialState('gold', 5, DEFAULT_RANK_RULES))
    repo.addMatch(game('win'))
    expect(repo.rank.value).toMatchObject({ rank: 'gold', tier: 5, left: 3 })
    repo.addMatch(game('win'))
    repo.addMatch(game('win'))
    repo.addMatch(game('win'))
    expect(repo.rank.value).toMatchObject({ rank: 'gold', tier: 4, left: 4 })
    repo.setRank(initialState('platinum', 5, DEFAULT_RANK_RULES))
    expect(repo.rank.value).toMatchObject({ rank: 'platinum', tier: 5 })
    await settle()
    expect(repo.rank.value).toMatchObject({ rank: 'platinum', tier: 5 })
  })

  it('対面メモを別の端末から読める。変更がなければ書かず、欄を消すと空欄が反映される', async () => {
    const db = new FakeDb()
    const a = claudeRepo(db)
    a.saveNote('tenpai', { stop: '展開前', first: '罠を残す' })
    await settle()
    const b = claudeRepo(db)
    await settle()
    expect(b.notes.value.tenpai).toEqual(a.notes.value.tenpai)
    expect(db.data.get(`${ROOT}/notes`)?.items).toMatchObject({ tenpai: { stop: '展開前', first: '罠を残す' } })
    const writes = db.log.length
    b.saveNote('tenpai', { stop: '展開前', first: '罠を残す' })
    await settle()
    expect(db.log).toHaveLength(writes)
    const previous = a.notes.value.tenpai?.u ?? 0
    b.saveNote('tenpai', { stop: '' })
    await settle()
    expect(a.notes.value.tenpai).toMatchObject({ first: '罠を残す', stop: null })
    expect(a.notes.value.tenpai?.u).toBeGreaterThan(previous)
    expect(b.sync.value.pending).toBe(0)
  })

  it('既存のメモを読み終える前に入力しても、別の欄にある記録を残す', async () => {
    const db = new FakeDb()
    const a = claudeRepo(db)
    a.saveNote('tenpai', { stop: '展開前' })
    await settle()
    const b = claudeRepo(db)
    expect(b.notes.value.tenpai).toBeUndefined()
    b.saveNote('tenpai', { first: '罠を残す' })
    await settle()
    expect(a.notes.value.tenpai).toMatchObject({ stop: '展開前', first: '罠を残す' })
    expect(b.notes.value.tenpai).toEqual(a.notes.value.tenpai)
    expect(b.sync.value.pending).toBe(0)
  })

  it('同じ対面で 2 台が別の欄を同時に編集しても両方の変更が残る', async () => {
    const db = new FakeDb()
    const a = claudeRepo(db)
    a.saveNote('tenpai', { stop: '展開前', free: '見直す' })
    await settle()
    const b = claudeRepo(db)
    await settle()
    a.saveNote('tenpai', { free: null })
    b.saveNote('tenpai', { stop: '効果発動時' })
    await settle()
    expect(a.notes.value.tenpai).toMatchObject({ stop: '効果発動時', free: null })
    expect(b.notes.value.tenpai).toEqual(a.notes.value.tenpai)
    expect(a.sync.value.pending + b.sync.value.pending).toBe(0)
  })

  it('デッキと設定を保存できる', async () => {
    const db = new FakeDb()
    const repo = claudeRepo(db)
    repo.saveDeck({ id: 'd1', name: '炎王スネークアイ', createdAt: 1 })
    repo.patchProfile({ activeDeck: 'd1', headsTurn: 'second' })
    await settle()
    const other = claudeRepo(db)
    await settle()
    expect(other.decks.value.map((d) => d.name)).toEqual(['炎王スネークアイ'])
    expect(other.profile.value).toMatchObject({ activeDeck: 'd1', headsTurn: 'second' })
  })
})

describe('Repo（端末内保存）', () => {
  it('メモリ保存で記録と読み直しができる', async () => {
    const store = memoryStore()
    const a = new Repo(memorySmallStore(), clock())
    a.attach(store)
    a.addMatch(game('win'))
    a.addMatch(game('loss'))
    await settle()
    expect(a.sync.value.pending).toBe(0)
    const b = new Repo(memorySmallStore(), clock())
    b.attach(store)
    await settle()
    expect(b.matches.value).toHaveLength(2)
  })

  it('IndexedDB に保存した内容を開き直して読める', async () => {
    const wait = () => new Promise((r) => setTimeout(r, 30))
    const store = await openIdbStore(indexedDB, 'test-db')
    if (!store) throw new Error('IndexedDB を開けません')
    const a = new Repo(memorySmallStore(), clock())
    a.attach(store)
    a.addMatch(game('win'))
    await wait()
    expect(a.sync.value.pending).toBe(0)
    const again = await openIdbStore(indexedDB, 'test-db')
    if (!again) throw new Error('IndexedDB を開けません')
    const b = new Repo(memorySmallStore(), clock())
    b.attach(again)
    await wait()
    expect(b.matches.value).toHaveLength(1)
  })

  it('IndexedDB の別接続から同じ対面の別の欄に同時に書き、両方の変更を残す', async () => {
    const a = await openIdbStore(indexedDB, 'test-notes-two-tabs')
    const b = await openIdbStore(indexedDB, 'test-notes-two-tabs')
    if (!a || !b) throw new Error('IndexedDB を開けません')
    await a.merge('notes', { items: { tenpai: { free: '残す欄', u: 1 } } })
    await Promise.all([
      a.merge('notes', { items: { tenpai: { stop: '序盤', u: 2 } } }),
      b.merge('notes', { items: { tenpai: { first: '罠を残す', u: 3 } } }),
    ])
    expect((await b.getDoc('notes')).data?.items).toMatchObject({
      tenpai: { stop: '序盤', first: '罠を残す', free: '残す欄' },
    })
  })

  it('書き出し → 別の保存先へ読み込みで元に戻り、2 回読み込んでも増えない', async () => {
    const a = new Repo(memorySmallStore(), clock())
    a.attach(memoryStore())
    a.saveDeck({ id: 'd1', name: 'デッキA', createdAt: 1 })
    a.saveNote('tenpai', { stop: '最初の効果', free: '見直す' })
    a.addMatch(game('win'))
    a.addMatch(game('loss', { ts: jstToTs(2026, 11, 20, 21, 0) }))
    const removed = a.addMatch(game('win'))
    a.deleteMatch(removed.id)
    await settle()
    const file = JSON.parse(JSON.stringify(await a.exportData()))
    expect(file.matches).toHaveLength(2)

    const b = new Repo(memorySmallStore(), clock())
    b.attach(memoryStore())
    await settle()
    expect(await b.importData(file)).toMatchObject({ matches: 2, decks: 1, notes: 1 })
    await settle()
    expect(await b.importData(file)).toMatchObject({ matches: 0, decks: 0, notes: 0 })
    await settle()
    await b.loadAllSeasons()
    expect(b.matches.value.map((m) => m.id)).toEqual(file.matches.map((m: { id: string }) => m.id))
    expect(b.decks.value).toHaveLength(1)
    expect(b.notes.value).toEqual(a.notes.value)
    const { notes: _notes, ...oldFile } = file
    expect(await b.importData(oldFile)).toMatchObject({ notes: 0 })
    expect(b.notes.value).toEqual(a.notes.value)
    const future = T0 + 86_400_000
    expect(await b.importData({ ...oldFile, notes: { tenpai: { stop: '次の効果', u: future } } })).toMatchObject({
      notes: 1,
    })
    expect(b.notes.value.tenpai).toMatchObject({ stop: '次の効果', free: null, u: future })
    expect(await b.importData(file)).toMatchObject({ notes: 0 })
    b.saveNote('tenpai', { stop: '最後の効果' })
    expect(b.notes.value.tenpai?.u).toBeGreaterThan(future)
    await expect(b.importData({ app: 'other' })).rejects.toThrow()
  })
})

describe('デッキリストの保存', () => {
  it('全行を置換して書き出し、別端末へ復元する。旧形式でリストが省略されても保持する', async () => {
    const a = new Repo(memorySmallStore(), clock())
    a.attach(memoryStore())
    const deck = { id: '自分のデッキ', name: '試験', createdAt: 1 }
    a.saveDeck({
      ...deck,
      list: [
        { name: '見本の札', n: 2 },
        { name: '別の札', n: 1 },
      ],
    })
    a.saveDeck({ ...deck, list: [{ name: '見本の札', n: 3 }] })
    await settle()
    const file = await a.exportData()
    const b = new Repo(memorySmallStore(), clock())
    b.attach(memoryStore())
    await settle()
    await b.importData(file)
    await settle()
    expect(b.decks.value[0]?.list).toEqual([{ name: '見本の札', n: 3 }])
    await b.importData({ ...file, decks: [{ ...deck, name: '旧形式の名前変更', u: T0 + 100_000 }] })
    await settle()
    expect(b.decks.value[0]).toMatchObject({ name: '旧形式の名前変更', list: [{ name: '見本の札', n: 3 }] })
    await expect(b.importData({ ...file, decks: [{ ...deck, list: [{ name: '札', n: -1 }] }] })).rejects.toThrow(
      'デッキリスト',
    )
  })
})

describe('対戦の削除情報を含む JSON の移行', () => {
  const file = { app: 'md-senseki-note', schema: 1 }
  const noChange = { matches: 0, deletedMatches: 0 }
  const local = (store = memoryStore(), now = clock()) => {
    const repo = new Repo(memorySmallStore(), now)
    repo.attach(store)
    return repo
  }
  const json = async (repo: Repo) => JSON.parse(JSON.stringify(await repo.exportData()))

  it('削除前の旧形式を再読込しても、削除元と空の移行先のどちらでも復活しない', async () => {
    let now = 100
    const a = local(memoryStore(), () => now)
    const b = claudeRepo(new FakeDb())
    await settle()
    const m = a.addMatch(game('win', { mode: 'dc2', score: 12500, note: '含めない', lesson: 'これも含めない' }))
    await settle()
    const old = await json(a)
    delete old.deletedMatches
    expect(old.matches[0].u).toBe(100)
    now = 200
    a.deleteMatch(m.id)
    await settle()
    const after = await json(a)
    expect(after.matches).toEqual([])
    expect(after.deletedMatches).toEqual([{ id: m.id, day: m.day, season: m.season, u: 200, x: true }])
    expect(await b.importData(after)).toMatchObject({ matches: 0, deletedMatches: 1 })
    await settle(60)
    for (const repo of [a, b]) {
      expect(await repo.importData(old)).toMatchObject(noChange)
      expect(await repo.importData(after)).toMatchObject(noChange)
      await settle()
      expect(repo.sync.value.pending).toBe(0)
      expect(repo.matches.value).toEqual([])
      expect((await json(repo)).deletedMatches).toEqual(after.deletedMatches)
    }
  })

  it('独立版から Claude 版へ移し、時計の遅い側で編集・削除・取り消しをして戻す', async () => {
    const a = local(memoryStore(), clock(T0 + 60_000))
    const db = new FakeDb()
    const b = claudeRepo(db, memorySmallStore(), () => T0)
    await settle()
    const m = a.addMatch(game('win', { mode: 'dc2', score: 12500 }))
    const before = await json(a)
    await b.importData(before)
    await settle()
    b.updateMatch(m.id, { score: 13000 })
    const removed = b.deleteMatch(m.id)
    if (!removed) throw new Error('削除対象がありません')
    expect(removed.u).toBeGreaterThan(m.u)
    const after = await json(b)
    expect(after.deletedMatches[0].u).toBeGreaterThan(removed.u)
    expect(await a.importData(after)).toMatchObject({ matches: 0, deletedMatches: 1 })
    expect(a.matches.value).toEqual([])
    await settle(80)
    b.dispose()
    const reopened = claudeRepo(db, memorySmallStore(), () => T0)
    await settle()
    reopened.restoreMatch(removed)
    const undone = await json(reopened)
    expect(undone.deletedMatches).toEqual([])
    expect(undone.matches[0].u).toBeGreaterThan(after.deletedMatches[0].u)
    expect(await a.importData(undone)).toMatchObject({ matches: 1, deletedMatches: 0 })
    for (const older of [after, before, undone]) expect(await a.importData(older)).toMatchObject(noChange)
    await settle()
    expect(a.matches.value).toMatchObject([{ id: m.id, score: 13000 }])
    expect(a.sync.value.pending).toBe(0)
  })

  it('旧形式にない戦績は消さず、削除情報のない空の移行先では旧形式の対戦を読み込める', async () => {
    const a = local()
    const b = local()
    await settle()
    const m = a.addMatch(game('win'))
    const old = { ...file, matches: [m] }
    await a.importData({ ...file, matches: [], exportedAt: T0 + 999_999 })
    expect(a.findMatch(m.id)).toBeDefined()
    expect(await b.importData(old)).toMatchObject({ matches: 1, deletedMatches: 0 })
    expect(await b.importData(old)).toMatchObject(noChange)
    expect(b.matches.value).toHaveLength(1)
  })

  it('ファイル内の重複を ID ごとにまとめ、同時刻は読み込み順を問わず削除を優先する', async () => {
    const a = local()
    const b = local()
    await settle()
    const m = a.addMatch(game('win'))
    const deletion = { id: m.id, day: m.day, season: m.season, u: m.u, x: true }
    const mixed = {
      ...file,
      matches: [m, { ...m, u: m.u - 1 }],
      deletedMatches: [deletion, { ...deletion, u: m.u - 2 }],
    }
    for (const repo of [a, b]) {
      expect(await repo.importData(mixed)).toMatchObject({ matches: 0, deletedMatches: 1 })
      expect(await repo.importData({ ...file, matches: [m] })).toMatchObject(noChange)
      await settle(60)
      expect(repo.matches.value).toEqual([])
      expect((await json(repo)).deletedMatches).toEqual([deletion])
      const newer = { ...m, u: m.u + 1, x: false }
      expect(await repo.importData({ ...mixed, matches: [newer, m] })).toMatchObject({ matches: 1, deletedMatches: 0 })
      expect(repo.findMatch(m.id)?.u).toBe(newer.u)
    }
    expect(satisfied({ u: m.u, x: false }, deletion)).toBe(false)
    expect(satisfied(deletion, { u: m.u, x: false })).toBe(true)
  })

  it('削除印だけの過去シーズンも登録し、開き直した後の再移行で失わない', async () => {
    const store = memoryStore()
    const a = local()
    const b = local(store)
    await settle()
    const m = a.addMatch(game('loss', { ts: jstToTs(2026, 12, 1, 7) }))
    expect(m.season).toBe('2026-11')
    const before = await json(a)
    a.deleteMatch(m.id)
    const after = await json(a)
    await b.importData(after)
    await settle(80)
    b.dispose()
    const reopened = local(store)
    // 起動直後、シーズン一覧の初回通知より前に書き出す。
    const roundTrip = await json(reopened)
    expect(reopened.profile.value.seasons?.[m.season]).toBe(true)
    expect(roundTrip.deletedMatches).toEqual(after.deletedMatches)
    const c = claudeRepo(new FakeDb())
    await settle()
    await c.importData(before)
    await c.importData(roundTrip)
    await settle(80)
    expect(await c.importData(before)).toMatchObject(noChange)
    expect(c.matches.value).toEqual([])
  })

  it('別の画面で過去シーズンを削除した後、以前読んだ一覧から書き出さない', async () => {
    const db = new FakeDb()
    const a = claudeRepo(db)
    await settle()
    const m = a.addMatch(game('win', { ts: jstToTs(2026, 11, 29) }))
    await settle(60)
    const b = claudeRepo(db)
    await settle()
    const old = await json(b)
    expect(old.matches).toHaveLength(1)
    a.deleteMatch(m.id)
    await settle()
    expect((await json(b)).deletedMatches).toMatchObject([{ id: m.id }])
    expect(await b.importData(old)).toMatchObject(noChange)
  })

  it('未送信の削除も照合し、通信回復後に開き直しても再送や重複がない', async () => {
    const db = new FakeDb()
    const small = memorySmallStore()
    const a = claudeRepo(db, small)
    await settle()
    const m = a.addMatch(game('loss'))
    await settle()
    const old = await json(a)
    db.offline = true
    a.deleteMatch(m.id)
    await settle()
    expect(a.sync.value.pending).toBeGreaterThan(0)
    const pending = await json(a)
    expect(pending.deletedMatches).toMatchObject([{ id: m.id }])
    expect(await a.importData(old)).toMatchObject(noChange)
    a.dispose()
    db.offline = false
    const b = claudeRepo(db, small)
    await settle(80)
    expect(b.sync.value.pending).toBe(0)
    const writes = db.log.length
    for (const backup of [pending, old, pending]) expect(await b.importData(backup)).toMatchObject(noChange)
    await settle()
    expect(db.log).toHaveLength(writes)
    expect(b.matches.value).toEqual([])
  })

  it('時計が遅い移行先でも同じファイルで設定や削除情報を再送しない', async () => {
    const a = local(memoryStore(), clock(T0 + 60_000))
    const db = new FakeDb()
    const b = claudeRepo(db, memorySmallStore(), () => T0)
    await settle()
    const m = a.addMatch(game('loss'))
    a.deleteMatch(m.id)
    const after = await json(a)
    await b.importData(after)
    await settle(80)
    const writes = db.log.length
    expect(await b.importData(after)).toMatchObject(noChange)
    await settle()
    expect(db.log).toHaveLength(writes)
    b.patchProfile({ mode: 'dc2' })
    await b.importData(after)
    expect(b.profile.value.mode).toBe('dc2')
  })

  it('古い取り消し操作で別端末の新しい DP を上書きしない', async () => {
    const a = local()
    await settle()
    const m = a.addMatch(game('win', { mode: 'dc2', score: 12500 }))
    a.deleteMatch(m.id)
    const newer = { ...m, score: 14000, u: T0 + 60_000 }
    await a.importData({ ...file, matches: [newer] })
    a.restoreMatch(m)
    expect(a.findMatch(m.id)?.score).toBe(14000)
  })

  it('削除した誤入力を勝敗と DP の基準に含めない', async () => {
    const a = local()
    const b = local()
    await settle()
    a.addMatch(game('win', { mode: 'dc2', score: 10000 }))
    const bad = a.addMatch(game('loss', { mode: 'dc2', score: 9000 }))
    a.addMatch(game('win', { mode: 'dc2', score: 11500 }))
    const before = await json(a)
    await b.importData(before)
    a.deleteMatch(bad.id)
    await b.importData(await json(a))
    await b.importData(before)
    await settle(80)
    expect(tallyOf(b.matches.value)).toEqual({ w: 2, l: 0, d: 0 })
    expect(scoreSeries(b.matches.value, 'dc2').map((p) => p.delta)).toEqual([null, 1500])
  })

  it('壊れた削除情報を含むファイルは、他の対戦や設定を書き込む前に拒否する', async () => {
    const a = local()
    await settle()
    const m = a.addMatch(game('win'))
    await settle()
    const mark = { id: m.id, season: m.season, day: m.day, u: m.u + 10, x: true }
    for (const invalid of [
      null,
      'true',
      [{ ...mark, x: 'true' }],
      [{ ...mark, u: 0.5 }],
      [{ ...mark, day: '../' }],
      [{ ...mark, u: Number.MAX_SAFE_INTEGER - 1 }],
      [{ ...mark, day: '2026-11-31' }],
      [{ ...mark, season: '2026-10' }],
    ]) {
      const raw = {
        ...file,
        matches: [{ ...m, id: '別の対戦' }],
        profile: { u: m.u + 100, mode: 'dc2' },
        deletedMatches: invalid,
      }
      await expect(a.importData(raw)).rejects.toThrow('削除情報')
    }
    expect(a.matches.value.map((entry) => entry.id)).toEqual([m.id])
    expect(a.profile.value.mode).toBe('ranked')
    expect(a.sync.value.pending).toBe(0)
  })
})
