import type { Match } from '../domain/types'
import { type Interval, wilson } from './winrate'

export interface ShareRow {
  opp: string | null
  n: number
  share: number
  ci: Interval | null
  /** 直近の比率と、それ以前の比率。どちらかの試合数が足りなければ null */
  recent: number | null
  before: number | null
  diff: number | null
}

export interface Environment {
  rows: ShareRow[]
  n: number
  recentN: number
  beforeN: number
}

const DAY_MS = 24 * 3600_000
/** 比率の比較に必要な最小試合数（直近・それ以前のそれぞれ） */
export const MIN_TREND_GAMES = 10

/** 環境分布。相手デッキごとの遭遇率と、直近 recentDays 日とそれ以前の比較 */
export function environment(matches: readonly Match[], now: number, recentDays = 7): Environment {
  const cutoff = now - recentDays * DAY_MS
  const counts = new Map<string | null, { n: number; recent: number }>()
  let recentN = 0
  for (const m of matches) {
    let c = counts.get(m.opp)
    if (!c) {
      c = { n: 0, recent: 0 }
      counts.set(m.opp, c)
    }
    c.n += 1
    if (m.ts >= cutoff) {
      c.recent += 1
      recentN += 1
    }
  }
  const n = matches.length
  const beforeN = n - recentN
  const comparable = recentN >= MIN_TREND_GAMES && beforeN >= MIN_TREND_GAMES

  const rows: ShareRow[] = []
  for (const [opp, c] of counts) {
    const recent = comparable ? c.recent / recentN : null
    const before = comparable ? (c.n - c.recent) / beforeN : null
    rows.push({
      opp,
      n: c.n,
      share: n > 0 ? c.n / n : 0,
      ci: wilson(c.n, n),
      recent,
      before,
      diff: recent !== null && before !== null ? recent - before : null,
    })
  }
  rows.sort((a, b) => b.n - a.n || (a.opp ?? '').localeCompare(b.opp ?? ''))
  return { rows, n, recentN, beforeN }
}
