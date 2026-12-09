import { describe, expect, it } from 'vitest'
import { strongerProbability } from '../../src/stats/compare'
import { deckEstimates } from '../../src/stats/expected'
import { sequence } from './helpers'

const tally = (w: number, l: number, d = 0) => ({ w, l, d })

describe('ベータ事後分布の比較', () => {
  it('引き分けを除いて同じ戦績なら五分になる', () => {
    expect(strongerProbability(tally(40, 10), tally(40, 10, 2))).toBe(0.5)
  })

  it('入れ替えた確率の和は 1。100 勝対 100 敗ではほぼ確実に前者が上回る', () => {
    for (const [a, b] of [
      [tally(2, 4), tally(17, 3)],
      [tally(600, 0), tally(590, 0)],
    ] as const) {
      expect(strongerProbability(a, b) + strongerProbability(b, a)).toBeCloseTo(1, 6)
    }
    expect(strongerProbability(tally(100, 0), tally(0, 100))).toBeGreaterThanOrEqual(0.999999)
    expect(strongerProbability(tally(1, 0), tally(0, 0))).toBeCloseTo(2 / 3, 5)
  })

  it('60 勝 40 敗と 50 勝 50 敗の比較が固定シードの 20 万回の試行と一致する', () => {
    // 101 個の一様乱数の k 番目は Beta(k, 102-k) に従う。
    // 2 組を小さい順に混ぜ、B の 51 番目が A の 61 番目より先に出る回数を数える。
    let seed = 0x71592ac
    let stronger = 0
    for (let trial = 0; trial < 200_000; trial++) {
      let a = 0
      let b = 0
      while (a < 61 && b < 51) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        if (seed / 2 ** 32 < (101 - a) / (202 - a - b)) a++
        else b++
      }
      if (b === 51) stronger++
    }
    const probability = strongerProbability(tally(60, 40), tally(50, 50))
    expect(Math.abs(probability - stronger / 200_000)).toBeLessThan(0.01)
  })
})

describe('今の環境での期待勝率', () => {
  it('使用デッキが 1 つなら実際の勝率に近い', () => {
    const matches = [...sequence('WWWWLL', { opp: 'a' }), ...sequence('WWLLL', { opp: 'b' })]
    const [row] = deckEstimates(matches)
    expect(Math.abs((row?.expected ?? 0) - 6 / 11)).toBeLessThan(0.02)
  })

  it('相手が不明の対戦や使用デッキ未入力の対戦も環境に含め、未対戦の相手には全体勝率を使う', () => {
    const matches = [
      ...sequence('WW', { deck: 'a', opp: 'x' }),
      ...sequence('L', { deck: 'a', opp: 'y' }),
      ...sequence('D', { deck: 'b', opp: 'x' }),
      ...sequence('LL', { deck: null, opp: null }),
    ]
    const prior = 2 / 3
    const expected = (3 / 6) * ((2 + 8 * prior) / 10) + (1 / 6) * ((8 * prior) / 9) + (2 / 6) * prior
    const rows = deckEstimates(matches)
    expect(rows).toHaveLength(2)
    expect(rows[0]?.expected).toBeCloseTo(expected, 12)
    expect(rows[1]).toEqual({ deck: 'b', tally: tally(0, 0, 1), expected: null })
    expect(deckEstimates([])).toEqual([])
  })
})
