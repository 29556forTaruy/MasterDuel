import { sortByTime } from '../domain/session'
import type { Match } from '../domain/types'
import { addResult, emptyTally, type Interval, type Tally, wilsonOf, winRate } from './winrate'

export interface Summary {
  /** 対戦数（引き分けを含む） */
  n: number
  total: Tally
  wr: number | null
  ci: Interval | null
  first: Tally
  second: Tally
  /** コインの表・裏の回数（記録があるものだけ） */
  heads: number
  tails: number
  /** 先攻になった回数と、順番の記録がある対戦数 */
  firstCount: number
  turnKnown: number
  /** 現在の連勝・連敗 */
  streak: { kind: 'win' | 'loss' | null; n: number }
  bestWinStreak: number
  worstLossStreak: number
}

export function summarize(matches: readonly Match[]): Summary {
  const total = emptyTally()
  const first = emptyTally()
  const second = emptyTally()
  let heads = 0
  let tails = 0
  let firstCount = 0
  let turnKnown = 0
  let kind: 'win' | 'loss' | null = null
  let run = 0
  let bestWinStreak = 0
  let worstLossStreak = 0

  for (const m of sortByTime(matches)) {
    addResult(total, m.result)
    if (m.turn === 'first') {
      addResult(first, m.result)
      firstCount += 1
      turnKnown += 1
    } else if (m.turn === 'second') {
      addResult(second, m.result)
      turnKnown += 1
    }
    if (m.coin === 'heads') heads += 1
    else if (m.coin === 'tails') tails += 1

    if (m.result === 'draw') {
      kind = null
      run = 0
    } else if (m.result === kind) {
      run += 1
    } else {
      kind = m.result
      run = 1
    }
    if (kind === 'win') bestWinStreak = Math.max(bestWinStreak, run)
    if (kind === 'loss') worstLossStreak = Math.max(worstLossStreak, run)
  }

  return {
    n: matches.length,
    total,
    wr: winRate(total),
    ci: wilsonOf(total),
    first,
    second,
    heads,
    tails,
    firstCount,
    turnKnown,
    streak: { kind, n: run },
    bestWinStreak,
    worstLossStreak,
  }
}
