import { describe, expect, it } from 'vitest'
import { jstToTs } from '../../src/domain/season'
import { summarize } from '../../src/stats/summary'
import { tiltStats } from '../../src/stats/tilt'
import { coinPValue, turnStats } from '../../src/stats/turn'
import { wilson } from '../../src/stats/winrate'
import { makeMatch, sequence } from './helpers'

describe('先後標準化勝率とコイン運', () => {
  it('先後それぞれの勝率を等しく重み付けし、実際の勝率との差を出す', () => {
    const matches = [...sequence('WWWL'), ...sequence('LD', { turn: 'second' })]
    const s = turnStats(summarize(matches))
    expect(s.standardized).toBe(0.375)
    expect(s.contribution).toBeCloseTo(0.6 - 0.375)
  })

  it('片方の順番で勝敗がなければ標準化せず、未記録のコインは分母から外す', () => {
    const matches = [
      ...sequence('WWWWWWWW', { turn: 'first' }),
      ...sequence('DD', { turn: 'second', coin: 'tails' }),
      makeMatch({ coin: null, turn: null }),
    ]
    const s = turnStats(summarize(matches))
    expect(s.standardized).toBeNull()
    expect(s.contribution).toBeNull()
    expect(s.coinP).toBeCloseTo(0.109375, 12)
  })

  it('公平なコインの二項分布の両裾を足す。中央・端・空の記録にも対応する', () => {
    expect(coinPValue(8, 10)).toBeCloseTo(0.109375, 12)
    expect(coinPValue(2, 10)).toBe(coinPValue(8, 10))
    expect(coinPValue(10, 20)).toBe(1)
    expect(coinPValue(5, 11)).toBe(1)
    expect(coinPValue(0, 10)).toBeCloseTo(2 / 1024, 14)
    expect(coinPValue(0, 0)).toBeNull()
    expect(coinPValue(1000, 2000)).toBe(1)
    expect(coinPValue(1001, 2000)).toBeCloseTo(0.98216099, 7)
  })
})

describe('調子の分析', () => {
  it('直前の連敗数を集計し、引き分けやセッションの境目で連敗を切る', () => {
    const start = jstToTs(2026, 12, 9, 1)
    const first = sequence('LLLLDL', { ts: start })
    const later = sequence('W', { ts: start + 2 * 3600_000 })
    const { losses } = tiltStats([...later, ...first])
    expect(losses.map((r) => r.tally)).toEqual([
      { w: 1, l: 2, d: 0 },
      { w: 0, l: 1, d: 0 },
      { w: 0, l: 1, d: 0 },
      { w: 0, l: 1, d: 1 },
    ])
    expect(losses[3]?.ci).toEqual(wilson(0, 1))
  })

  it('セッションごとに対戦を数え直し、区切りの試合を正しく分ける', () => {
    const start = jstToTs(2026, 12, 9, 1)
    const matches = [...sequence('WWWLLLDDDDW', { ts: start }), ...sequence('D', { ts: start + 2 * 3600_000 })]
    const { position } = tiltStats(matches)
    expect(position.map((r) => r.tally)).toEqual([
      { w: 3, l: 0, d: 1 },
      { w: 0, l: 3, d: 0 },
      { w: 0, l: 0, d: 4 },
      { w: 1, l: 0, d: 0 },
    ])
    expect(position.map((r) => r.ci)).toEqual([wilson(3, 3), wilson(0, 3), null, wilson(1, 1)])
  })

  it('日本時間の 0 時、6 時、12 時、18 時で区分を切り替える', () => {
    const matches = [0, 5, 6, 11, 12, 17, 18, 23].map((h, i) =>
      makeMatch({ ts: jstToTs(2026, 12, 9, h, i % 2 ? 59 : 0), result: i % 2 ? 'draw' : 'win' }),
    )
    for (const row of tiltStats(matches).hours) {
      expect(row.tally).toEqual({ w: 1, l: 0, d: 1 })
      expect(row.ci).toEqual(wilson(1, 1))
    }
    for (const row of tiltStats([]).hours) expect(row.ci).toBeNull()
  })
})
