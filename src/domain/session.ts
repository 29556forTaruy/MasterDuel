import type { Match } from './types'

/** これ以上間が空いたら別のセッションとみなす */
export const SESSION_GAP_MS = 60 * 60_000

/** 時刻の昇順に並べる。同時刻は id 順（id は時刻順に採番される） */
export function sortByTime(matches: readonly Match[]): Match[] {
  return [...matches].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** 対戦をセッションに分ける。戻り値は古い順 */
export function splitSessions(matches: readonly Match[], gap: number = SESSION_GAP_MS): Match[][] {
  const sessions: Match[][] = []
  let current: Match[] = []
  let last = Number.NEGATIVE_INFINITY
  for (const m of sortByTime(matches)) {
    if (current.length > 0 && m.ts - last > gap) {
      sessions.push(current)
      current = []
    }
    current.push(m)
    last = m.ts
  }
  if (current.length > 0) sessions.push(current)
  return sessions
}

/** 今のセッション（最後の対戦から gap 以内なら続いているとみなす） */
export function currentSession(matches: readonly Match[], now: number, gap: number = SESSION_GAP_MS): Match[] {
  const sessions = splitSessions(matches, gap)
  const last = sessions[sessions.length - 1]
  const tail = last?.[last.length - 1]
  if (!last || !tail || now - tail.ts > gap) return []
  return last
}
