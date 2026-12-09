import { jstParts } from '../domain/season'
import { splitSessions } from '../domain/session'
import type { Match, Result } from '../domain/types'
import { addResult, emptyTally, type Interval, type Tally, wilsonOf } from './winrate'

export interface TiltRow {
  label: string
  tally: Tally
  ci: Interval | null
}

/** 区間の上端と見出しを対応させる。境界上の値は次の区間に入る。 */
function distribution(ranges: [number, string][]) {
  const buckets = ranges.map(([end, label]) => ({ end, label, tally: emptyTally() }))
  return {
    add(value: number, result: Result) {
      const bucket = buckets.find((b) => value < b.end)
      if (bucket) addResult(bucket.tally, result)
    },
    rows(): TiltRow[] {
      return buckets.map(({ label, tally }) => ({ label, tally, ci: wilsonOf(tally) }))
    },
  }
}

export function tiltStats(matches: readonly Match[]) {
  const losses = distribution([
    [1, '0 連敗'],
    [2, '1 連敗'],
    [3, '2 連敗'],
    [Infinity, '3 連敗以上'],
  ])
  const position = distribution([
    [4, '1〜3 戦目'],
    [7, '4〜6 戦目'],
    [11, '7〜10 戦目'],
    [Infinity, '11 戦目以降'],
  ])
  const hours = distribution([
    [6, '0〜6 時'],
    [12, '6〜12 時'],
    [18, '12〜18 時'],
    [24, '18〜24 時'],
  ])
  for (const session of splitSessions(matches)) {
    let streak = 0
    for (const [i, m] of session.entries()) {
      losses.add(streak, m.result)
      position.add(i + 1, m.result)
      hours.add(jstParts(m.ts).h, m.result)
      streak = m.result === 'loss' ? streak + 1 : 0
    }
  }
  return { losses: losses.rows(), position: position.rows(), hours: hours.rows() }
}
