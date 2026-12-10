import { describe, expect, it } from 'vitest'
import { jstToTs } from '../../src/domain/season'
import { applyFilter } from '../../src/stats/filter'
import { matchupTable } from '../../src/stats/matchup'
import { environment } from '../../src/stats/meta'
import { coinDeltaTable, scoreSeries, scoreStats } from '../../src/stats/rating'
import { summarize } from '../../src/stats/summary'
import { trend } from '../../src/stats/trend'
import { gamesForHalfWidth, gamesToCompare, shrunkRate, tallyOf, wilson, winRate } from '../../src/stats/winrate'
import { makeMatch, sequence } from './helpers'

describe('winrate', () => {
  it('勝率は引き分けを分母に入れない', () => {
    const t = tallyOf(sequence('WWLD'))
    expect(t).toEqual({ w: 2, l: 1, d: 1 })
    expect(winRate(t)).toBeCloseTo(2 / 3, 12)
    expect(winRate(tallyOf(sequence('DD')))).toBeNull()
  })

  it('Wilson 区間が参照値と一致する', () => {
    // 10 戦 7 勝 → (0.3968, 0.8922)
    const a = wilson(7, 10)
    expect(a?.lo).toBeCloseTo(0.3968, 4)
    expect(a?.hi).toBeCloseTo(0.8922, 4)
    // 3 戦 0 勝 → 上限は z² ÷ (n + z²) = 0.5615
    const b = wilson(0, 3)
    expect(b?.lo).toBe(0)
    expect(b?.hi).toBeCloseTo(0.5615, 4)
    // 100 戦 55 勝 → (0.4524, 0.6439)
    const c = wilson(55, 100)
    expect(c?.lo).toBeCloseTo(0.4524, 4)
    expect(c?.hi).toBeCloseTo(0.6439, 4)
    expect(wilson(0, 0)).toBeNull()
  })

  it('縮小推定は試合数が少ないほど全体勝率に寄る', () => {
    expect(shrunkRate(0, 3, 0.5)).toBeCloseTo(4 / 11, 12)
    expect(shrunkRate(30, 60, 0.6)).toBeCloseTo((30 + 4.8) / 68, 12)
    expect(shrunkRate(0, 0, 0.55)).toBeCloseTo(0.55, 12)
  })

  it('必要な試合数', () => {
    expect(gamesForHalfWidth(0.55, 0.05)).toBe(381)
    expect(gamesToCompare(0.55, 0.6)).toBe(1531)
    expect(gamesToCompare(0.5, 0.5)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('summary', () => {
  it('先攻・後攻・コイン・連勝を数える', () => {
    const ms = [
      makeMatch({ coin: 'heads', turn: 'first', result: 'win' }),
      makeMatch({ coin: 'tails', turn: 'second', result: 'loss' }),
      makeMatch({ coin: 'heads', turn: 'first', result: 'win' }),
      makeMatch({ coin: null, turn: null, result: 'win' }),
      makeMatch({ coin: 'tails', turn: 'second', result: 'win' }),
    ]
    const s = summarize(ms)
    expect(s.n).toBe(5)
    expect(s.total).toEqual({ w: 4, l: 1, d: 0 })
    expect(s.first).toEqual({ w: 2, l: 0, d: 0 })
    expect(s.second).toEqual({ w: 1, l: 1, d: 0 })
    expect(s.heads).toBe(2)
    expect(s.tails).toBe(2)
    expect(s.firstCount).toBe(2)
    expect(s.turnKnown).toBe(4)
    expect(s.streak).toEqual({ kind: 'win', n: 3 })
    expect(s.bestWinStreak).toBe(3)
    expect(s.worstLossStreak).toBe(1)
  })

  it('空でも壊れない', () => {
    const s = summarize([])
    expect(s.wr).toBeNull()
    expect(s.ci).toBeNull()
    expect(s.streak).toEqual({ kind: null, n: 0 })
  })
})

describe('matchup', () => {
  // 天盃龍 6 戦 2 勝、スネークアイ 3 戦 3 勝、不明 1 戦 0 勝 → 全体 10 戦 5 勝
  const ms = [
    ...sequence('WWLLLL', { opp: 'tenpai' }),
    ...sequence('WWW', { opp: 'snake-eye', turn: 'second', coin: 'tails' }),
    ...sequence('L', { opp: null }),
  ]
  const table = matchupTable(ms)

  it('遭遇数の多い順に並び、遭遇率の合計は 1 になる', () => {
    expect(table.rows.map((r) => r.opp)).toEqual(['tenpai', 'snake-eye', null])
    expect(table.rows.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1, 12)
    expect(table.overall).toBeCloseTo(0.5, 12)
  })

  it('損失寄与 = 遭遇率 ×（1 − 縮小推定勝率）', () => {
    const tenpai = table.rows[0]
    expect(tenpai?.wr).toBeCloseTo(2 / 6, 12)
    expect(tenpai?.shrunk).toBeCloseTo((2 + 8 * 0.5) / (6 + 8), 12)
    expect(tenpai?.lossShare).toBeCloseTo(0.6 * (1 - 6 / 14), 12)
    const snake = table.rows[1]
    expect(snake?.second).toEqual({ w: 3, l: 0, d: 0 })
    expect(snake?.first).toEqual({ w: 0, l: 0, d: 0 })
    expect(snake?.lossShare).toBeCloseTo(0.3 * (1 - 7 / 11), 12)
  })

  it('損失寄与が一番大きいのは、よく当たって負け越している対面', () => {
    const worst = [...table.rows].sort((a, b) => (b.lossShare ?? 0) - (a.lossShare ?? 0))[0]
    expect(worst?.opp).toBe('tenpai')
  })
})

describe('environment', () => {
  it('直近 7 日とそれ以前の比率を比べる', () => {
    const now = jstToTs(2026, 12, 20, 12)
    const old = jstToTs(2026, 12, 5, 12)
    const recent = jstToTs(2026, 12, 18, 12)
    const ms = [
      ...sequence('WWWWWWWW', { opp: 'a', ts: old }),
      ...sequence('WW', { opp: 'b', ts: old + 3600_000 }),
      ...sequence('WWWWW', { opp: 'a', ts: recent }),
      ...sequence('WWWWW', { opp: 'b', ts: recent + 3600_000 }),
    ]
    const env = environment(ms, now)
    expect(env.n).toBe(20)
    expect(env.recentN).toBe(10)
    expect(env.beforeN).toBe(10)
    const a = env.rows.find((r) => r.opp === 'a')
    expect(a?.share).toBeCloseTo(13 / 20, 12)
    expect(a?.before).toBeCloseTo(0.8, 12)
    expect(a?.recent).toBeCloseTo(0.5, 12)
    expect(a?.diff).toBeCloseTo(-0.3, 12)
  })

  it('試合数が足りない時は比較しない', () => {
    const env = environment(sequence('WWW', { opp: 'a' }), jstToTs(2026, 12, 9, 23))
    expect(env.rows[0]?.diff).toBeNull()
  })
})

describe('trend', () => {
  it('累積の勝ち越し数と移動勝率', () => {
    const points = trend(sequence('WWLDW'), 2)
    expect(points.map((p) => p.net)).toEqual([1, 2, 1, 1, 2])
    expect(points.map((p) => p.rolling)).toEqual([null, 1, 0.5, 0.5, 0.5])
    expect(points.map((p) => p.i)).toEqual([1, 2, 3, 4, 5])
  })
})

describe('rating', () => {
  const base = jstToTs(2026, 12, 9, 21)
  const ms = [
    makeMatch({ mode: 'rating', ts: base, result: 'win', score: 1510, coin: 'heads' }),
    makeMatch({ mode: 'rating', ts: base + 60_000, result: 'loss', score: 1498, coin: 'tails' }),
    makeMatch({ mode: 'rating', ts: base + 120_000, result: 'win', score: null }),
    makeMatch({ mode: 'rating', ts: base + 180_000, result: 'win', score: 1520, coin: 'heads' }),
    makeMatch({ mode: 'rating', ts: base + 240_000, result: 'win', score: 1528, coin: 'tails' }),
    makeMatch({ mode: 'ranked', ts: base + 300_000, result: 'win', score: 9999 }),
  ]
  const points = scoreSeries(ms, 'rating')

  it('シーズン最初は 1500 からの増減。値のない対戦をまたぐ増減は出さない', () => {
    expect(points.map((p) => p.score)).toEqual([1510, 1498, 1520, 1528])
    expect(points.map((p) => p.delta)).toEqual([10, -12, null, 8])
  })

  it('損益分岐勝率と 1 戦あたりの期待増減', () => {
    const s = scoreStats(points)
    expect(s.current).toBe(1528)
    expect(s.peak).toBe(1528)
    expect(s.low).toBe(1498)
    expect(s.gainAvg).toBeCloseTo(9, 12)
    expect(s.lossAvg).toBeCloseTo(12, 12)
    expect(s.breakEven).toBeCloseTo(12 / 21, 12)
    expect(s.wr).toBeCloseTo(2 / 3, 12)
    expect(s.expected).toBeCloseTo((2 / 3) * 9 - (1 / 3) * 12, 12)
  })

  it('DC はシーズン最初の増減を出さない', () => {
    const dc = [
      makeMatch({ mode: 'dc2', ts: base, result: 'win', score: 1000, coin: 'heads' }),
      makeMatch({ mode: 'dc2', ts: base + 60_000, result: 'win', score: 2100, coin: 'tails' }),
      makeMatch({ mode: 'dc2', ts: base + 120_000, result: 'loss', score: 1000, coin: 'heads' }),
    ]
    const p = scoreSeries(dc, 'dc2')
    expect(p.map((x) => x.delta)).toEqual([null, 1100, -1100])
    const cells = coinDeltaTable(p)
    expect(cells.find((c) => c.coin === 'tails' && c.result === 'win')).toMatchObject({ n: 1, avg: 1100 })
    expect(cells.find((c) => c.coin === 'heads' && c.result === 'loss')).toMatchObject({ n: 1, avg: -1100 })
    expect(cells.find((c) => c.coin === 'heads' && c.result === 'win')).toMatchObject({ n: 0, avg: null })
  })

  it('DC のデッキ別増減には別デッキの増減が混ざらず、未入力の対戦も飛ばさない', () => {
    const dc = [
      makeMatch({ mode: 'dc2', deck: 'b', score: 0 }),
      makeMatch({ mode: 'dc2', deck: 'a', score: 1000 }),
      makeMatch({ mode: 'dc2', deck: 'b', score: 2100 }),
      makeMatch({ mode: 'dc2', deck: 'a', score: 1200, result: 'loss' }),
      makeMatch({ mode: 'dc2', deck: 'b', score: null }),
      makeMatch({ mode: 'dc2', deck: 'a', score: 2200 }),
    ]
    const selected = new Set(dc.filter((m) => m.deck === 'a').map((m) => m.id))
    const points = scoreSeries(dc, 'dc2', selected)
    expect(points.map((p) => [p.score, p.delta])).toEqual([
      [1000, 1000],
      [1200, -900],
      [2200, null],
    ])
    expect(scoreStats(points)).toMatchObject({ gainN: 1, gainAvg: 1000, lossN: 1, lossAvg: 900, current: 2200 })
  })

  it('期間外の直前値は使い、前シーズンや別モードの値は引き継がない', () => {
    const prev = jstToTs(2026, 11, 30, 21)
    const dec = jstToTs(2026, 12, 1, 21)
    const jan = jstToTs(2027, 1, 1, 21)
    const dc = [
      makeMatch({ mode: 'dc2', ts: prev, score: 8000 }),
      makeMatch({ mode: 'dc2', ts: dec, score: 1200 }),
      makeMatch({ mode: 'rating', ts: dec + 1, score: 1600 }),
      makeMatch({ mode: 'dc2', ts: dec + 2, score: 2300 }),
      makeMatch({ mode: 'dc2', ts: jan, score: 800 }),
    ]
    const ids = new Set(dc.slice(3).map((m) => m.id))
    expect(scoreSeries(dc, 'dc2', ids).map((p) => p.delta)).toEqual([1100, null])
  })

  it('絞り込み後の最初のレート戦をシーズン開始とみなさない', () => {
    const before = makeMatch({ mode: 'rating', ts: base, score: 1600 })
    const after = makeMatch({ mode: 'rating', ts: base + 60_000, score: 1608 })
    expect(scoreSeries([after, before], 'rating', new Set([after.id])).map((p) => p.delta)).toEqual([8])
  })

  it('値がなければ統計は null', () => {
    expect(scoreStats([])).toMatchObject({ n: 0, current: null, breakEven: null, expected: null })
  })
})

describe('filter', () => {
  const now = jstToTs(2026, 12, 9, 22)
  const ms = [
    makeMatch({ ts: jstToTs(2026, 11, 20, 20), mode: 'ranked', deck: 'd1' }),
    makeMatch({ ts: jstToTs(2026, 12, 8, 20), mode: 'ranked', deck: 'd2' }),
    makeMatch({ ts: jstToTs(2026, 12, 9, 10), mode: 'rating', deck: 'd1' }),
    makeMatch({ ts: jstToTs(2026, 12, 9, 21, 30), mode: 'ranked', deck: 'd1' }),
  ]

  it('期間で絞る', () => {
    expect(applyFilter(ms, { period: 'all', mode: 'all', deck: 'all' }, now)).toHaveLength(4)
    expect(applyFilter(ms, { period: 'season', mode: 'all', deck: 'all' }, now)).toHaveLength(3)
    expect(applyFilter(ms, { period: 'prevSeason', mode: 'all', deck: 'all' }, now)).toHaveLength(1)
    expect(applyFilter(ms, { period: 'today', mode: 'all', deck: 'all' }, now)).toHaveLength(2)
    expect(applyFilter(ms, { period: 'session', mode: 'all', deck: 'all' }, now)).toHaveLength(1)
  })

  it('モードとデッキで絞る。結果は古い順', () => {
    const r = applyFilter([...ms].reverse(), { period: 'all', mode: 'ranked', deck: 'd1' }, now)
    expect(r).toHaveLength(2)
    expect(r[0]?.ts).toBeLessThan(r[1]?.ts ?? 0)
  })

  it('直近 N 戦は絞り込みの後で数える', () => {
    const many = sequence('W'.repeat(60), { mode: 'ranked' }).concat(sequence('L'.repeat(60), { mode: 'rating' }))
    expect(applyFilter(many, { period: 'last50', mode: 'ranked', deck: 'all' }, now)).toHaveLength(50)
    expect(applyFilter(many, { period: 'last100', mode: 'all', deck: 'all' }, now)).toHaveLength(100)
  })
})
