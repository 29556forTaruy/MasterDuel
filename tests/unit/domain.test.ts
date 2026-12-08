import { describe, expect, it } from 'vitest'
import { newId } from '../../src/domain/ids'
import {
  applyResult,
  initialState,
  isTop,
  ladderIndex,
  normalize,
  DEFAULT_RANK_RULES as R,
  rankLabel,
} from '../../src/domain/rank'
import {
  dayKey,
  jstToTs,
  seasonKey,
  seasonLabel,
  seasonNumber,
  seasonRange,
  seasonsBetween,
  shiftSeason,
} from '../../src/domain/season'
import { currentSession, splitSessions } from '../../src/domain/session'
import type { RankState } from '../../src/domain/types'
import { sequence } from './helpers'

describe('season', () => {
  it('1 日 8:00（日本時間）でシーズンが切り替わる', () => {
    expect(seasonKey(jstToTs(2026, 12, 1, 7, 59))).toBe('2026-11')
    expect(seasonKey(jstToTs(2026, 12, 1, 8, 0))).toBe('2026-12')
    expect(seasonKey(jstToTs(2027, 1, 1, 3, 0))).toBe('2026-12')
  })

  it('日付は日本時間で決まる', () => {
    expect(dayKey(Date.UTC(2026, 11, 8, 15, 0))).toBe('2026-12-09')
    expect(dayKey(Date.UTC(2026, 11, 8, 14, 59))).toBe('2026-12-08')
  })

  it('シーズンの前後と範囲', () => {
    expect(shiftSeason('2026-12', 1)).toBe('2027-01')
    expect(shiftSeason('2026-01', -1)).toBe('2025-12')
    expect(seasonsBetween('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
    const range = seasonRange('2026-12')
    expect(range.start).toBe(jstToTs(2026, 12, 1, 8))
    expect(range.end).toBe(jstToTs(2027, 1, 1, 8))
  })

  it('シーズン番号は 2025 年 1 月 = 37 から数える', () => {
    expect(seasonNumber('2025-01')).toBe(37)
    expect(seasonNumber('2026-03')).toBe(51)
    expect(seasonNumber('2026-08')).toBe(56)
    expect(seasonNumber('2026-12')).toBe(60)
    expect(seasonLabel('2026-12')).toBe('2026年12月（シーズン60）')
  })
})

describe('rank', () => {
  const dia3: RankState = { rank: 'diamond', tier: 3, left: 4, lossRun: 0 }

  it('勝つと「あと N 勝」が減り、0 になると昇格する', () => {
    let s = dia3
    for (let i = 0; i < 3; i++) s = applyResult(s, 'win', R).next
    expect(s).toEqual({ rank: 'diamond', tier: 3, left: 1, lossRun: 0 })
    const up = applyResult(s, 'win', R)
    expect(up.event).toBe('promote')
    expect(up.next).toEqual({ rank: 'diamond', tier: 2, left: 4, lossRun: 0 })
  })

  it('Tier1 から勝ち抜くと次のランクの Tier5 になる', () => {
    const up = applyResult({ rank: 'diamond', tier: 1, left: 1, lossRun: 0 }, 'win', R)
    expect(up.next).toEqual({ rank: 'master', tier: 5, left: 5, lossRun: 0 })
    expect(rankLabel(up.next)).toBe('マスター 5')
  })

  it('負けると「あと N 勝」が 1 増える（最大まで）', () => {
    const s = applyResult({ ...dia3, left: 2 }, 'loss', R).next
    expect(s.left).toBe(3)
    expect(s.lossRun).toBe(0)
  })

  it('「あと最大」の状態で 3 連敗すると 1 Tier 降格する', () => {
    let s = dia3
    s = applyResult(s, 'loss', R).next
    s = applyResult(s, 'loss', R).next
    expect(s).toEqual({ ...dia3, lossRun: 2 })
    const down = applyResult(s, 'loss', R)
    expect(down.event).toBe('demote')
    expect(down.next).toEqual({ rank: 'diamond', tier: 4, left: 4, lossRun: 0 })
  })

  it('勝ちを挟むと連敗の数え直しになる', () => {
    let s = dia3
    s = applyResult(s, 'loss', R).next
    s = applyResult(s, 'loss', R).next
    s = applyResult(s, 'win', R).next
    s = applyResult(s, 'loss', R).next
    expect(s).toEqual({ ...dia3, lossRun: 0 })
  })

  it('Tier5 は何連敗しても降格しない', () => {
    let s: RankState = { rank: 'diamond', tier: 5, left: 4, lossRun: 0 }
    for (let i = 0; i < 10; i++) s = applyResult(s, 'loss', R).next
    expect(s.rank).toBe('diamond')
    expect(s.tier).toBe(5)
  })

  it('降格のないランクでは Tier が下がらない', () => {
    let s: RankState = { rank: 'silver', tier: 3, left: 3, lossRun: 0 }
    for (let i = 0; i < 10; i++) s = applyResult(s, 'loss', R).next
    expect(s.tier).toBe(3)
  })

  it('マスター Tier1 は変化しない。引き分けも変化しない', () => {
    const top: RankState = { rank: 'master', tier: 1, left: 5, lossRun: 0 }
    expect(isTop(top)).toBe(true)
    expect(applyResult(top, 'loss', R).next).toBe(top)
    expect(applyResult(dia3, 'draw', R).next).toBe(dia3)
  })

  it('通し番号は上位ほど大きい', () => {
    expect(ladderIndex({ rank: 'rookie', tier: 2 }, R)).toBe(0)
    expect(ladderIndex({ rank: 'bronze', tier: 5 }, R)).toBe(2)
    expect(ladderIndex({ rank: 'master', tier: 1 }, R)).toBe(31)
  })

  it('範囲外の値を整える', () => {
    expect(normalize({ rank: 'master', tier: 9, left: 99, lossRun: 7 }, R)).toEqual({
      rank: 'master',
      tier: 5,
      left: 5,
      lossRun: 2,
    })
    expect(normalize({ rank: 'gold', tier: 2, left: 2, lossRun: 2 }, R).lossRun).toBe(0)
    expect(initialState('platinum', 5, R)).toEqual({ rank: 'platinum', tier: 5, left: 4, lossRun: 0 })
  })
})

describe('session', () => {
  it('60 分以上空いたら別のセッションになる', () => {
    const base = jstToTs(2026, 12, 9, 20, 0)
    const a = sequence('WL', { ts: base })
    const b = sequence('W', { ts: base + 62 * 60_000 })
    const sessions = splitSessions([...b, ...a])
    expect(sessions.map((s) => s.length)).toEqual([2, 1])
    expect(currentSession([...a, ...b], base + 70 * 60_000)).toHaveLength(1)
    expect(currentSession([...a, ...b], base + 200 * 60_000)).toHaveLength(0)
  })
})

describe('ids', () => {
  it('時刻順に並び、パスに使える文字だけでできている', () => {
    const a = newId('m', 1_000)
    const b = newId('m', 2_000)
    expect(a < b).toBe(true)
    expect(a).toMatch(/^m[0-9a-z]{15}$/)
    expect(newId('m')).not.toBe(newId('m'))
  })
})
