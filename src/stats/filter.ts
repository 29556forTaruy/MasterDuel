import { dayKey, seasonKey, shiftSeason } from '../domain/season'
import { currentSession, sortByTime } from '../domain/session'
import type { Match, Mode } from '../domain/types'

export type Period = 'today' | 'session' | 'season' | 'prevSeason' | 'last50' | 'last100' | 'all'

export interface Filter {
  period: Period
  mode: Mode | 'all'
  deck: string | 'all'
}

export const PERIOD_LABEL: Record<Period, string> = {
  today: '今日',
  session: '今のセッション',
  season: '今シーズン',
  prevSeason: '前シーズン',
  last50: '直近 50 戦',
  last100: '直近 100 戦',
  all: '全期間',
}

export const DEFAULT_FILTER: Filter = { period: 'season', mode: 'all', deck: 'all' }

/** 絞り込んだ対戦を古い順に返す。「直近 N 戦」はモードとデッキで絞った後に数える */
export function applyFilter(matches: readonly Match[], filter: Filter, now: number): Match[] {
  const base = sortByTime(
    matches.filter(
      (m) => (filter.mode === 'all' || m.mode === filter.mode) && (filter.deck === 'all' || m.deck === filter.deck),
    ),
  )
  switch (filter.period) {
    case 'today': {
      const today = dayKey(now)
      return base.filter((m) => dayKey(m.ts) === today)
    }
    case 'session':
      return currentSession(base, now)
    case 'season': {
      const season = seasonKey(now)
      return base.filter((m) => m.season === season)
    }
    case 'prevSeason': {
      const season = shiftSeason(seasonKey(now), -1)
      return base.filter((m) => m.season === season)
    }
    case 'last50':
      return base.slice(-50)
    case 'last100':
      return base.slice(-100)
    case 'all':
      return base
  }
}
