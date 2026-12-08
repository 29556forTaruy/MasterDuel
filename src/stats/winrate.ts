import type { Match, Result } from '../domain/types'

/** 勝ち・負け・引き分けの数 */
export interface Tally {
  w: number
  l: number
  d: number
}

export interface Interval {
  lo: number
  hi: number
}

export const emptyTally = (): Tally => ({ w: 0, l: 0, d: 0 })

export function addResult(t: Tally, result: Result): void {
  if (result === 'win') t.w += 1
  else if (result === 'loss') t.l += 1
  else t.d += 1
}

export function tallyOf(matches: readonly Match[]): Tally {
  const t = emptyTally()
  for (const m of matches) addResult(t, m.result)
  return t
}

/** 勝敗がついた試合数（引き分けを除く） */
export const decisive = (t: Tally): number => t.w + t.l

/** 勝率 = 勝ち ÷（勝ち + 負け）。引き分けは分母に入れない */
export function winRate(t: Tally): number | null {
  const n = decisive(t)
  return n > 0 ? t.w / n : null
}

/** 両側 95% の標準正規分位点 */
export const Z95 = 1.959963984540054
/** 検出力 80% に対応する分位点 */
export const Z80 = 0.8416212335729143

/** Wilson のスコア区間。少ない試合数でも 0〜1 の外に出ない */
export function wilson(w: number, n: number, z: number = Z95): Interval | null {
  if (n <= 0) return null
  const p = w / n
  const z2 = z * z
  const denom = 1 + z2 / n
  const center = (p + z2 / (2 * n)) / denom
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom
  // 0 勝なら下限は厳密に 0、全勝なら上限は厳密に 1（丸め誤差を残さない）
  return {
    lo: w <= 0 ? 0 : Math.max(0, center - half),
    hi: w >= n ? 1 : Math.min(1, center + half),
  }
}

export function wilsonOf(t: Tally): Interval | null {
  return wilson(t.w, decisive(t))
}

/** 縮小推定で仮に足す試合数 */
export const PRIOR_STRENGTH = 8

/**
 * 縮小推定勝率 =（勝ち + m × 事前勝率）÷（試合数 + m）。
 * 試合数が少ない対面を全体の勝率に引き寄せ、0 勝 3 敗のような偶然で順位が荒れるのを防ぐ。
 */
export function shrunkRate(w: number, n: number, prior: number, m: number = PRIOR_STRENGTH): number {
  return (w + m * prior) / (n + m)
}

/** 勝率を ±half の精度（95% 区間の半幅）で知るのに必要な試合数 */
export function gamesForHalfWidth(p: number, half: number, z: number = Z95): number {
  return Math.ceil((z * z * p * (1 - p)) / (half * half))
}

/** 勝率 p1 と p2 の差を見分ける（有意水準 5%、検出力 80%）のに必要な、それぞれの試合数 */
export function gamesToCompare(p1: number, p2: number, zAlpha: number = Z95, zBeta: number = Z80): number {
  const diff = p1 - p2
  if (diff === 0) return Number.POSITIVE_INFINITY
  const variance = p1 * (1 - p1) + p2 * (1 - p2)
  return Math.ceil(((zAlpha + zBeta) ** 2 * variance) / (diff * diff))
}
