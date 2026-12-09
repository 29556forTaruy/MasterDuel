import type { Summary } from './summary'
import { winRate } from './winrate'

/** 公平なコインの両側正確二項検定。表と裏が同じ確率なので片側ずつ対称に足す。 */
export function coinPValue(heads: number, n: number): number | null {
  if (n === 0) return null
  const mode = Math.floor(n / 2)
  const observed = Math.min(heads, n - heads)
  // 最頻値の確率を 1 と置く。0 回から 2 の負べきで始めると、多数の記録で桁落ちする。
  let threshold = 1
  for (let i = mode; i > observed; i--) threshold *= i / (n - i + 1)
  threshold *= 1 + 1e-9

  let weight = 1
  let total = 0
  let tail = 0
  for (let i = mode; i >= 0; i--) {
    const pair = i === n - i ? weight : 2 * weight
    total += pair
    if (weight <= threshold) tail += pair
    weight *= i / (n - i + 1)
  }
  return tail / total
}

export function turnStats(s: Summary) {
  const first = winRate(s.first)
  const second = winRate(s.second)
  const standardized = first === null || second === null ? null : (first + second) / 2
  const contribution = standardized === null || s.wr === null ? null : s.wr - standardized
  return { standardized, contribution, coinP: coinPValue(s.heads, s.heads + s.tails) }
}
