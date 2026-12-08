/**
 * シーズンと日付の計算。ゲームの切り替えが日本時間基準なので、
 * 端末のタイムゾーンに関係なく日本時間（UTC+9）で計算する。
 */
const JST_OFFSET = 9 * 3600_000
/** シーズンは毎月 1 日のこの時刻（日本時間）に切り替わるとみなす */
export const SEASON_BOUNDARY_HOUR = 8

const pad = (n: number) => String(n).padStart(2, '0')

export interface JstParts {
  y: number
  m: number
  d: number
  h: number
  min: number
  /** 0 = 日曜 */
  dow: number
}

export function jstParts(ts: number): JstParts {
  const d = new Date(ts + JST_OFFSET)
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    min: d.getUTCMinutes(),
    dow: d.getUTCDay(),
  }
}

/** 日本時間の年月日時分からエポックミリ秒を作る */
export function jstToTs(y: number, m: number, d: number, h = 0, min = 0): number {
  return Date.UTC(y, m - 1, d, h, min) - JST_OFFSET
}

/** YYYY-MM-DD（日本時間） */
export function dayKey(ts: number): string {
  const p = jstParts(ts)
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`
}

/** YYYY-MM。1 日の切り替え時刻より前は前月のシーズンに入れる */
export function seasonKey(ts: number): string {
  const p = jstParts(ts - SEASON_BOUNDARY_HOUR * 3600_000)
  return `${p.y}-${pad(p.m)}`
}

function parseSeason(season: string): { y: number; m: number } {
  const [y, m] = season.split('-').map(Number)
  if (!y || !m) throw new Error(`シーズンの形式が不正です: ${season}`)
  return { y, m }
}

export function shiftSeason(season: string, months: number): string {
  const { y, m } = parseSeason(season)
  const index = y * 12 + (m - 1) + months
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

/** シーズンの開始と終了（終了は次シーズンの開始時刻） */
export function seasonRange(season: string): { start: number; end: number } {
  const { y, m } = parseSeason(season)
  const next = parseSeason(shiftSeason(season, 1))
  return {
    start: jstToTs(y, m, 1, SEASON_BOUNDARY_HOUR),
    end: jstToTs(next.y, next.m, 1, SEASON_BOUNDARY_HOUR),
  }
}

/** シーズン番号。シーズン 37 が 2025 年 1 月という対応から数える */
export function seasonNumber(season: string): number {
  const { y, m } = parseSeason(season)
  return 37 + (y - 2025) * 12 + (m - 1)
}

export function seasonLabel(season: string): string {
  const { y, m } = parseSeason(season)
  return `${y}年${m}月（シーズン${seasonNumber(season)}）`
}

/** from から to までのシーズンを古い順に並べる */
export function seasonsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let s = from; s <= to; s = shiftSeason(s, 1)) out.push(s)
  return out
}

/** 画面表示用の時刻（M/D HH:MM、日本時間） */
export function formatTime(ts: number): string {
  const p = jstParts(ts)
  return `${p.m}/${p.d} ${pad(p.h)}:${pad(p.min)}`
}

export function formatClock(ts: number): string {
  const p = jstParts(ts)
  return `${pad(p.h)}:${pad(p.min)}`
}
