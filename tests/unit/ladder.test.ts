import { describe, expect, it } from 'vitest'
import { buildLadder, forecastLadder } from '../../src/calc/ladder'
import { applyResult, DEFAULT_RANK_RULES, initialState, ladderIndex } from '../../src/domain/rank'

const rules = DEFAULT_RANK_RULES
const gold = initialState('gold', 5, rules)
const platinum = initialState('platinum', 5, rules)
const gold4 = buildLadder(gold, { rank: 'gold', tier: 4 }, rules)
const platinum3 = buildLadder(platinum, { rank: 'platinum', tier: 3 }, rules)

describe('ランク戦の到達見通し', () => {
  it('全勝ならゴールド 5 から 4 にはちょうど 4 戦必要', () => {
    expect(forecastLadder(gold4, 1, 5)).toEqual({ expectedGames: 4, probability: 1, curve: [0, 0, 0, 1, 1] })
  })

  it('目標以上なら 0 戦で到達済み。開始位置が下なら勝率ゼロでは届かない', () => {
    const below = buildLadder(platinum, gold, rules)
    expect(forecastLadder(below, 0, 0)).toEqual({ expectedGames: 0, probability: 1, curve: [] })
    expect(forecastLadder(gold4, 0, 3000).probability).toBe(0)
    expect(forecastLadder(gold4, 0, 0).expectedGames).toBeNull()
    expect(forecastLadder(gold4, 0.001, 5).expectedGames).toBeNull()
  })

  it('昇格に必要な勝利数を設定で変えると見通しに反映される', () => {
    const custom = { ...rules, ranks: rules.ranks.map((r) => (r.rank === 'gold' ? { ...r, wins: 2 } : r)) }
    const model = buildLadder(gold, { rank: 'gold', tier: 3 }, custom)
    expect(forecastLadder(model, 1, 4).expectedGames).toBe(4)
  })

  it('残り試合数と勝率が増えても到達確率は下がらない', () => {
    let previous = 0
    for (const p of [0, 0.25, 0.45, 0.475, 0.5, 0.55, 0.65, 0.75, 1]) {
      const { curve, probability } = forecastLadder(platinum3, p, 60)
      expect(probability).toBeGreaterThanOrEqual(previous)
      expect(curve.every((v, i) => v >= (curve[i - 1] ?? 0) && v <= 1)).toBe(true)
      previous = probability
    }
    expect(() => forecastLadder(platinum3, 0.6, 3001)).toThrow('残り試合数')
    expect(() => forecastLadder(platinum3, Number.NaN, 10)).toThrow('勝率')
  })

  it('降格のある区間で固定シードの 2 万回の模擬対戦と一致する', () => {
    let seed = 42
    const p = 0.55
    const limit = 40
    const trials = 20_000
    const target = ladderIndex({ rank: 'platinum', tier: 3 }, rules)
    let total = 0
    let reached = 0
    for (let trial = 0; trial < trials; trial++) {
      let state = platinum
      let games = 0
      while (ladderIndex(state, rules) < target) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        state = applyResult(state, seed / 2 ** 32 < p ? 'win' : 'loss', rules).next
        games++
      }
      total += games
      if (games <= limit) reached++
    }
    const forecast = forecastLadder(platinum3, p, limit)
    const average = total / trials
    expect(forecast.expectedGames).toBeGreaterThan(average * 0.97)
    expect(forecast.expectedGames).toBeLessThan(average * 1.03)
    expect(Math.abs(forecast.probability - reached / trials)).toBeLessThan(0.02)
  })
})
