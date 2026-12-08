import { dayKey, jstToTs, seasonKey } from '../../src/domain/season'
import type { Match } from '../../src/domain/types'

let counter = 0

/** テスト用の対戦データ。ts を渡すとシーズンと日付はそこから決まる */
export function makeMatch(partial: Partial<Match> = {}): Match {
  counter += 1
  const ts = partial.ts ?? jstToTs(2026, 12, 9, 20, 0) + counter * 60_000
  return {
    id: `m${String(counter).padStart(5, '0')}`,
    ts,
    season: seasonKey(ts),
    day: dayKey(ts),
    mode: 'ranked',
    deck: 'd1',
    coin: 'heads',
    turn: 'first',
    opp: 'tenpai',
    result: 'win',
    u: ts,
    ...partial,
  }
}

/** "WLWW" のような文字列から対戦列を作る。1 分おきに並ぶ */
export function sequence(results: string, partial: Partial<Match> = {}): Match[] {
  const start = partial.ts ?? jstToTs(2026, 12, 9, 20, 0)
  return [...results].map((c, i) =>
    makeMatch({
      ...partial,
      ts: start + i * 60_000,
      result: c === 'W' ? 'win' : c === 'L' ? 'loss' : 'draw',
    }),
  )
}
