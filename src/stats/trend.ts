import { sortByTime } from '../domain/session'
import type { Match } from '../domain/types'

export interface TrendPoint {
  /** 何戦目か（1 始まり） */
  i: number
  ts: number
  /** 累積の勝ち越し数（勝ち − 負け） */
  net: number
  /** 直近 window 戦（勝敗がついたもの）の勝率。試合数が足りない間は null */
  rolling: number | null
}

/** 累積の勝ち越し数と移動勝率 */
export function trend(matches: readonly Match[], window = 20): TrendPoint[] {
  const points: TrendPoint[] = []
  const recent: number[] = []
  let wins = 0
  let net = 0
  let i = 0
  for (const m of sortByTime(matches)) {
    i += 1
    if (m.result !== 'draw') {
      const won = m.result === 'win' ? 1 : 0
      net += won ? 1 : -1
      recent.push(won)
      wins += won
      if (recent.length > window) wins -= recent.shift() ?? 0
    }
    points.push({ i, ts: m.ts, net, rolling: recent.length >= window ? wins / window : null })
  }
  return points
}
