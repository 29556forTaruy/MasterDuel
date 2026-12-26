import { describe, expect, it, vi } from 'vitest'
import { parseImported } from '../../src/ai/parseImported'
import { dpWarnings, parseScore, parseScoreJson } from '../../src/domain/score'
import { jstToTs } from '../../src/domain/season'
import type { Match } from '../../src/domain/types'
import { scoreSeries, scoreStats } from '../../src/stats/rating'
import { ClaudeDocStore } from '../../src/store/claudeDb'
import { memorySmallStore } from '../../src/store/local'
import { ImportDpWarning, ImportScoreError, Repo } from '../../src/store/repo'
import { FakeDb, settle } from './fakeDb'
import { makeMatch } from './helpers'

const start = jstToTs(2026, 12, 18, 13)
const game = (i: number, score: number | null, extra: Partial<Match> = {}) =>
  makeMatch({ id: `g${i}`, ts: start + i * 1000, mode: 'dc2', score, ...extra })
const backup = (...matches: unknown[]) => ({ app: 'md-senseki-note', schema: 1, matches })

describe('対戦後のスコア', () => {
  it('全角・半角と正しい3桁区切りを扱い、0と未入力を区別する', () => {
    for (const [raw, value] of [
      ['２２００', 2200],
      ['2,000', 2000],
      ['　１２，３４５,６７８ ', 12345678],
      ['000', 0],
      ['０', 0],
      [0, 0],
      ['1,000,000', 1000000],
      ['9007199254740991', Number.MAX_SAFE_INTEGER],
      [null, null],
      [undefined, null],
      ['　 ', null],
      ['', null],
    ] as const)
      expect(parseScore('dc2', raw)).toEqual({ ok: true, value })
  })
  it('桁区切りの崩れ、符号、小数、指数表記や型違いを欠損値にしない', () => {
    for (const raw of [
      '-200',
      '−200',
      '+200',
      '12.5',
      '１２．０',
      '12.',
      '1e5',
      '1E+5',
      '0x10',
      '0b10',
      '1_000',
      'NaN',
      'Infinity',
      '①',
      '²',
      '2O00',
      '2200DP',
      '2 000',
      '2\n000',
      '2,00',
      '1,,000',
      '1,000,',
      ',012',
      '1234,567',
      '9007199254740992',
      Number.MAX_SAFE_INTEGER + 1,
      -1,
      12.5,
      Number.NaN,
      Infinity,
      true,
      false,
      [2000],
      {},
    ])
      expect(parseScore('dc2', raw), String(raw)).toMatchObject({ ok: false })
  })
  it('レートは小数を保ち、DPの整数規則を適用しない', () => {
    for (const raw of [1500.75, '1,500.75', '１５００．７５'])
      expect(parseScore('rating', raw)).toEqual({ ok: true, value: 1500.75 })
    for (const raw of ['1e5', '0x10', '15,00.5', '1.0.0', Infinity]) expect(parseScore('rating', raw).ok).toBe(false)
  })
  it('画像からの候補は確認まで数値の表記を保つ', () => {
    const data = [game(1, 123), { ...game(2, null), score: '２，１００' }]
    const rows = parseImported(`抽出結果 ${JSON.stringify(data).replace('"score":123', '"score":1e5')}`, [], true)
    expect(rows.map((m) => m.score)).toEqual(['1e5', '２，１００'])
  })
})

describe('直前の対戦との照合', () => {
  const first = game(1, 2000)
  it('デッキをまたぎ、他モード・削除済みを除き、勝敗が増減と逆のときだけ知らせる', () => {
    const history = [game(3, 0, { x: true }), game(2, 1000, { mode: 'rating' }), first]
    expect(dpWarnings(history, [game(4, 1500, { deck: '別デッキ' })])[0]).toContain('2000 → 1500')
    expect(dpWarnings(history, [game(4, 2500, { result: 'loss' })])[0]).toContain('負け')
    expect(dpWarnings(history, [game(4, 1500, { mode: 'rating' })])).toEqual([])
  })
  it('同値・引分け・大きな増減・初戦・シーズン境界は警告しない', () => {
    for (const next of [
      game(2, 2000),
      game(2, 2000, { result: 'loss' }),
      game(2, 0, { result: 'draw' }),
      game(2, 1000000),
      game(2, 0, { result: 'loss' }),
      game(2, 0, { ts: jstToTs(2027, 1, 1, 8) }),
    ]) {
      expect(dpWarnings([first], [next])).toEqual([])
    }
    expect(dpWarnings([], [game(2, 0)])).toEqual([])
    expect(dpWarnings([game(1, 0)], [game(2, 1, { result: 'loss' })])).toHaveLength(1)
  })
  it('間の未記録・旧不正値を飛ばして比較しない', () => {
    for (const score of [null, -1, 2500.5, Number.NaN, Infinity]) {
      expect(dpWarnings([first, game(2, score)], [game(3, 100)])).toEqual([])
    }
    expect(dpWarnings([first], [game(2, null)])).toEqual([])
  })
  it('同時刻は id 順に置き換え、編集対象の両隣だけを検査する', () => {
    const middle = game(2, 2400, { ts: first.ts })
    const history = [game(4, 100), game(3, 2500), middle, first]
    expect(dpWarnings(history, [{ ...middle, score: 2100 }])).toEqual([])
    expect(dpWarnings(history, [{ ...middle, score: 2600 }])[0]).toContain('次の対戦')
    expect(dpWarnings(history, [{ ...middle, result: 'loss' }])[0]).toContain('2000 → 2400')
  })
})

describe('保存・復元と取り込み', () => {
  it('保存層単独でも不正な新規・更新・モード変更を拒否し、送信待ちを汚さない', () => {
    const small = memorySmallStore()
    const repo = new Repo(small, () => start)
    const row = repo.addMatch(game(1, 2000))
    const rate = repo.addMatch(game(2, 1500.5, { mode: 'rating' }))
    const before = small.get('mdn:outbox')
    for (const score of [-200, 12.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => repo.addMatch(game(3, score))).toThrow(/DP/)
      expect(() => repo.restoreMatch(game(3, score))).toThrow(/DP/)
      expect(() => repo.updateMatch(row.id, { score, note: '保存しない' })).toThrow(/DP/)
    }
    expect(() => repo.updateMatch(rate.id, { mode: 'dc2' })).toThrow(/DP/)
    expect(small.get('mdn:outbox')).toBe(before)
    expect(repo.findMatch(row.id)).toMatchObject({ score: 2000, note: null })
    repo.updateMatch(row.id, { score: null })
    expect(repo.findMatch(row.id)?.score).toBeNull()
  })
  it('旧記録と送信待ちを保ち、メモの変更・削除の取消・訂正ができる', async () => {
    const row = game(1, -200)
    const small = memorySmallStore()
    small.set(
      'mdn:outbox',
      JSON.stringify([{ path: `log/${row.season}/${row.day}~旧`, patch: { m: { [row.id]: row } } }]),
    )
    const repo = new Repo(small, () => start + 10000)
    repo.updateMatch(row.id, { note: '原本を確認' })
    const removed = repo.deleteMatch(row.id)
    expect(repo.matches.value).toHaveLength(0)
    if (!removed) throw new Error('削除対象がありません')
    repo.restoreMatch(removed)
    expect((await repo.exportData()).matches[0]).toMatchObject({ score: -200, note: '原本を確認' })
    repo.updateMatch(row.id, { score: 2200 })
    expect(repo.findMatch(row.id)?.score).toBe(2200)
  })
  it('後半に形式不正があっても対戦・設定・デッキ・メモを一部だけ保存しない', async () => {
    const db = new FakeDb()
    const repo = new Repo(memorySmallStore(), () => start)
    repo.attach(new ClaudeDocStore(db, 'data/users/test'))
    await settle()
    for (const score of [-200, 12.5, '2,00', '1e5', '0x10', true, {}, [2000]]) {
      const raw = {
        ...backup(game(1, 1000), { ...game(2, null), score }),
        profile: { mode: 'dc2', u: start },
        decks: [{ id: 'd', name: '試験', createdAt: 1, u: start }],
        notes: { opp: { u: start, free: '試験' } },
      }
      await expect(repo.importData(raw)).rejects.toMatchObject({ index: 1, mode: 'dc2' })
    }
    await settle()
    expect(db.log).toEqual([])
    expect(repo.matches.value).toHaveLength(0)
    expect(repo.profile.value.mode).toBe('ranked')
    expect(repo.sync.value.pending).toBe(0)
    repo.dispose()
  })
  it('JSON数値の指数表記や丸めで整数に見える小数も入力時点で見分ける', async () => {
    const repo = new Repo(memorySmallStore())
    for (const literal of ['1e5', '1E+5', '1.00000000000000000001', '1e999']) {
      const raw = parseScoreJson(JSON.stringify(backup(game(1, 123))).replace('"score":123', `"score":${literal}`))
      await expect(repo.importData(raw)).rejects.toBeInstanceOf(ImportScoreError)
    }
    expect(repo.matches.value).toHaveLength(0)
  })
  it('JSON の元表記を渡さない環境でもメモに触れず指数表記を検出する', () => {
    const nativeParse = JSON.parse
    const legacy = vi.spyOn(JSON, 'parse').mockImplementation((source, reviver) =>
      nativeParse(
        source,
        reviver &&
          function (this: unknown, key: string, value: unknown) {
            return reviver.call(this, key, value)
          },
      ),
    )
    const note = '記入例は "score":1e5 です。'
    const text = JSON.stringify(backup({ ...game(1, 123), note })).replace('"score":123', '"sc\\u006fre":1e5')
    let parsed: unknown
    try {
      parsed = parseScoreJson(text)
    } finally {
      legacy.mockRestore()
    }
    expect(parsed).toEqual(backup({ ...game(1, 123), note, score: '1e5' }))
  })
  it('旧形式の欠損・0・小数レートと旧画像由来の数値を保持する。更新時刻と再読込の規則も保つ', async () => {
    const repo = new Repo(memorySmallStore())
    const raw = backup(
      game(1, 0),
      game(2, null),
      { ...game(3, null), score: undefined },
      { ...game(4, null), score: '２，２００' },
      game(5, 1500.75, { mode: 'rating' }),
      game(6, 1300, { mode: 'ranked' }),
      game(7, -100, { x: true }),
      game(1, -1, { u: 1 }),
    )
    expect((await repo.importData(parseScoreJson(JSON.stringify(raw)))).matches).toBe(6)
    expect((await repo.exportData()).matches.map((m) => m.score)).toEqual([0, null, null, 2200, 1500.75, 1300])
    expect((await repo.importData(raw)).matches).toBe(0)
    expect((await repo.importData(backup(game(1, -1, { u: 1 })))).matches).toBe(0)
    expect(raw.matches[3]).toMatchObject({ score: '２，２００' })
  })
  it('勝敗矛盾の確認前には書かず、承認後も警告が変わっていれば再確認する', async () => {
    const repo = new Repo(memorySmallStore())
    const raw = backup(game(2, 1000), game(1, 2000))
    const warning = await repo.importData(raw).catch((e: unknown) => e)
    if (!(warning instanceof ImportDpWarning)) throw new Error('確認が必要です')
    await expect(repo.importData(backup(game(1, 2000), game(2, 1500)), warning.message)).rejects.toBeInstanceOf(
      ImportDpWarning,
    )
    expect(repo.matches.value).toHaveLength(0)
    expect((await repo.importData(raw, warning.message)).matches).toBe(2)
  })
  it('正常な連戦は既存の増減・期待値・損益分岐勝率へそのまま渡る', async () => {
    const repo = new Repo(memorySmallStore())
    await repo.importData(
      backup(
        game(1, 0),
        { ...game(2, null), score: '１，２００' },
        game(3, 400, { result: 'loss' }),
        game(4, null),
        game(5, 3000),
      ),
    )
    const points = scoreSeries(repo.matches.value, 'dc2')
    expect(points.map((p) => p.delta)).toEqual([null, 1200, -800, null])
    expect(scoreStats(points)).toMatchObject({ gainN: 1, lossN: 1, expected: 200, breakEven: 0.4 })
  })
})

it('削除情報と不正なDPが混在する場合は、訂正完了まで削除も保留する', async () => {
  const repo = new Repo(memorySmallStore(), () => start)
  repo.attach(new ClaudeDocStore(new FakeDb(), 'data/users/test'))
  await settle()
  const original = game(1, 12000)
  await repo.importData(backup(original))
  await settle()
  const deletedMatches = [{ id: original.id, season: original.season, day: original.day, u: original.u + 1, x: true }]
  const raw = { ...backup(game(2, 15000), game(2, -1, { u: start + 3000 })), deletedMatches }
  await expect(repo.importData(raw)).rejects.toMatchObject({ index: 1 })
  expect(repo.findMatch(original.id)?.score).toBe(12000)
  expect(repo.findMatch('g2')).toBeUndefined()
  raw.matches[1] = game(2, 11000, { u: start + 3000 })
  await expect(repo.importData(raw)).resolves.toMatchObject({ matches: 1, deletedMatches: 1 })
  await settle()
  await repo.importData(backup(original))
  expect(repo.findMatch(original.id)).toBeUndefined()
  expect(repo.findMatch('g2')?.score).toBe(11000)
  repo.dispose()
})
