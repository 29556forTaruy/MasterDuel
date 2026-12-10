import { sortByTime } from '../domain/session'
import type { Coin, Match, Mode, Result } from '../domain/types'

/** レート戦の開始値。シーズンごとにここへ戻る */
export const RATING_START = 1500

export interface ScorePoint {
  id: string
  ts: number
  /** 対戦後のレートまたは DP */
  score: number
  /** 直前の対戦からの増減。直前の値が分からなければ null */
  delta: number | null
  result: Result
  coin: Coin | null
}

/**
 * レートまたは DP の推移。
 * 増減は、同じモード・同じシーズンの直前の対戦にも値が入っている時だけ計算する
 * （間に値のない対戦があると、その分の増減が混ざるため）。
 * レート戦はシーズン最初の対戦に限り開始値 1500 からの増減とする。
 * 表示対象は増減の計算後に絞る。対象外の対戦も直前の値を決めるために使う。
 */
export function scoreSeries(matches: readonly Match[], mode: Mode, selectedIds?: ReadonlySet<string>): ScorePoint[] {
  const points: ScorePoint[] = []
  let prevScore: number | null = null
  let prevSeason: string | null = null
  for (const m of sortByTime(matches.filter((x) => x.mode === mode))) {
    if (m.season !== prevSeason) {
      prevScore = mode === 'rating' ? RATING_START : null
      prevSeason = m.season
    }
    const score = typeof m.score === 'number' && Number.isFinite(m.score) ? m.score : null
    if (score !== null && (selectedIds === undefined || selectedIds.has(m.id))) {
      points.push({
        id: m.id,
        ts: m.ts,
        score,
        delta: prevScore === null ? null : score - prevScore,
        result: m.result,
        coin: m.coin,
      })
    }
    prevScore = score
  }
  return points
}

export interface ScoreStats {
  n: number
  current: number | null
  peak: number | null
  low: number | null
  /** 勝った時の平均増分と件数 */
  gainAvg: number | null
  gainN: number
  /** 負けた時の平均減分（正の数）と件数 */
  lossAvg: number | null
  lossN: number
  /** 損益分岐勝率 = 平均減分 ÷（平均増分 + 平均減分）。これを上回る勝率なら続けるほど増える */
  breakEven: number | null
  /** 増減が分かる対戦での勝率 */
  wr: number | null
  /** 1 戦あたりの期待増減 = 勝率 × 平均増分 −（1 − 勝率）× 平均減分 */
  expected: number | null
}

const mean = (xs: readonly number[]): number | null =>
  xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null

export function scoreStats(points: readonly ScorePoint[]): ScoreStats {
  const gains: number[] = []
  const losses: number[] = []
  for (const p of points) {
    if (p.delta === null) continue
    if (p.result === 'win') gains.push(p.delta)
    else if (p.result === 'loss') losses.push(-p.delta)
  }
  const gainAvg = mean(gains)
  const lossAvg = mean(losses)
  const decided = gains.length + losses.length
  const wr = decided > 0 ? gains.length / decided : null
  const usable = gainAvg !== null && lossAvg !== null && gainAvg + lossAvg > 0
  const scores = points.map((p) => p.score)
  return {
    n: points.length,
    current: scores.length > 0 ? (scores[scores.length - 1] ?? null) : null,
    peak: scores.length > 0 ? Math.max(...scores) : null,
    low: scores.length > 0 ? Math.min(...scores) : null,
    gainAvg,
    gainN: gains.length,
    lossAvg,
    lossN: losses.length,
    breakEven: usable ? lossAvg / (gainAvg + lossAvg) : null,
    wr,
    expected: usable && wr !== null ? wr * gainAvg - (1 - wr) * lossAvg : null,
  }
}

export interface CoinDeltaCell {
  coin: Coin
  result: 'win' | 'loss'
  n: number
  /** 平均の増減（負けは負の数） */
  avg: number | null
}

/** コインの表裏 × 勝敗ごとの平均増減。DC でコイントスにより DP の増減が変わる分を実測する */
export function coinDeltaTable(points: readonly ScorePoint[]): CoinDeltaCell[] {
  const cells: CoinDeltaCell[] = []
  for (const coin of ['heads', 'tails'] as const) {
    for (const result of ['win', 'loss'] as const) {
      const deltas = points
        .filter((p) => p.coin === coin && p.result === result && p.delta !== null)
        .map((p) => p.delta as number)
      cells.push({ coin, result, n: deltas.length, avg: mean(deltas) })
    }
  }
  return cells
}
