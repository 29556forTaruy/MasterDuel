import type { Match } from '../domain/types'
import {
  addResult,
  decisive,
  emptyTally,
  type Interval,
  shrunkRate,
  type Tally,
  tallyOf,
  wilsonOf,
  winRate,
} from './winrate'

export interface MatchupRow {
  /** 相手デッキ種別 id。null は不明 */
  opp: string | null
  /** 遭遇数（引き分けを含む） */
  n: number
  /** 遭遇率 */
  share: number
  all: Tally
  first: Tally
  second: Tally
  wr: number | null
  ci: Interval | null
  /** 縮小推定勝率 */
  shrunk: number | null
  /** 損失寄与 = 遭遇率 ×（1 − 縮小推定勝率）。全体の負けのうちこの対面が占める大きさ */
  lossShare: number | null
}

export interface MatchupTable {
  rows: MatchupRow[]
  n: number
  /** 全体の勝率（縮小推定の事前値） */
  overall: number | null
}

/** 相手デッキ別の成績表。遭遇数の多い順 */
export function matchupTable(matches: readonly Match[]): MatchupTable {
  const overall = winRate(tallyOf(matches))
  const groups = new Map<string | null, { all: Tally; first: Tally; second: Tally; n: number }>()
  for (const m of matches) {
    let g = groups.get(m.opp)
    if (!g) {
      g = { all: emptyTally(), first: emptyTally(), second: emptyTally(), n: 0 }
      groups.set(m.opp, g)
    }
    g.n += 1
    addResult(g.all, m.result)
    if (m.turn === 'first') addResult(g.first, m.result)
    else if (m.turn === 'second') addResult(g.second, m.result)
  }

  const total = matches.length
  const rows: MatchupRow[] = []
  for (const [opp, g] of groups) {
    const share = total > 0 ? g.n / total : 0
    const shrunk = overall === null ? null : shrunkRate(g.all.w, decisive(g.all), overall)
    rows.push({
      opp,
      n: g.n,
      share,
      all: g.all,
      first: g.first,
      second: g.second,
      wr: winRate(g.all),
      ci: wilsonOf(g.all),
      shrunk,
      lossShare: shrunk === null ? null : share * (1 - shrunk),
    })
  }
  rows.sort((a, b) => b.n - a.n || (a.opp ?? '').localeCompare(b.opp ?? ''))
  return { rows, n: total, overall }
}

/** 特定の相手デッキに対する成績（対面パネル用） */
export function matchupOf(matches: readonly Match[], opp: string | null): MatchupRow | null {
  return matchupTable(matches).rows.find((r) => r.opp === opp) ?? null
}
