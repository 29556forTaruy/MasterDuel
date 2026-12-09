export interface HandCondition {
  any: { all: { group: number; min: number; max: number }[] }[]
}

type HandResult =
  | { ok: true; numerator: bigint; denominator: bigint; probability: number }
  | { ok: false; error: string }

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}

/** C(size, 0) から必要な枚数までを整数の漸化式で求める。 */
function combinations(size: number, draw: number): bigint[] {
  let coefficient = 1n
  const row = [coefficient]
  for (let k = 1; k <= Math.min(size, draw); k++) {
    coefficient = (coefficient * BigInt(size - k + 1)) / BigInt(k)
    row.push(coefficient)
  }
  return row
}

/** 分子・分母がそれぞれ浮動小数の範囲を超える場合も比を保つ。 */
function quotient(a: bigint, b: bigint): number {
  if (Number.isFinite(Number(b))) return Number(a) / Number(b)
  const x = a.toString()
  const y = b.toString()
  const leading = (s: string) => Number(s.slice(0, 16).padEnd(16, '0'))
  return Number(`${leading(x) / leading(y)}e${x.length - y.length}`)
}

const natural = (n: number) => Number.isSafeInteger(n) && n >= 0
const tooLarge = '組み合わせが多く計算に時間がかかります。引く枚数やカード群を減らしてください。'

/** どれかのパターンを満たす初手を数える。群番号は配列の添字で、最小・最大は両端を含む。 */
export function handProbability(
  deck: number,
  draw: number,
  groups: readonly number[],
  condition: HandCondition,
): HandResult {
  if (![deck, draw, ...groups].every(natural)) {
    return { ok: false, error: '各枚数を 0 以上の整数で入力してください。' }
  }
  if (groups.length > 6) return { ok: false, error: 'カード群は 6 群までです。' }
  if (draw > deck) return { ok: false, error: '引く枚数がデッキ枚数を超えています。' }
  const other = deck - groups.reduce((sum, size) => sum + size, 0)
  if (other < 0) return { ok: false, error: 'カード群の枚数の合計がデッキ枚数を超えています。' }

  // 多く引く場合は「引かずに残った枚数」を列挙した方が少ない組で済む。
  const complement = draw > deck / 2
  const sample = complement ? deck - draw : draw
  for (const pattern of condition.any) {
    for (const { group, min, max } of pattern.all) {
      if (!natural(group) || group >= groups.length) return { ok: false, error: '条件のカード群が見つかりません。' }
      if (!natural(min) || !natural(max) || min > max) {
        return { ok: false, error: '条件は 0 以上の整数で、最小枚数が最大枚数以下になるように入力してください。' }
      }
    }
  }

  // 中間の二項係数の総ビット数を見積もり、極端に大きい入力で画面を占有しない。
  if (sample > 0 && sample ** 2 * Math.log2((Math.E * deck) / sample) > 8_000_000) {
    return { ok: false, error: tooLarge }
  }
  let remaining = deck
  const rows = groups.map((size) => {
    remaining -= size
    return { size, remaining, weights: combinations(size, sample) }
  })
  const candidates = condition.any.map(({ all }, index) => ({ all, index }))
  const otherWays = combinations(other, sample)
  const memo = new Map<string, bigint>()
  let steps = 0

  // 同じ残り枚数・同じ候補パターンに合流した後の列挙結果を共有する。
  function count(group: number, left: number, patterns: typeof candidates): bigint | null {
    if (patterns.length === 0) return 0n
    const row = rows[group]
    if (!row) return otherWays[left] ?? 0n
    const key = `${group}/${left}/${patterns.map((p) => p.index).join(',')}`
    const known = memo.get(key)
    if (known !== undefined) return known
    let ways = 0n
    const lower = Math.max(0, left - row.remaining)
    const upper = Math.min(left, row.size)
    for (let k = lower; k <= upper; k++) {
      steps += patterns.length
      if (steps > 2_000_000) return null
      const inHand = complement ? row.size - k : k
      const next = patterns.filter(({ all }) =>
        all.every((rule) => rule.group !== group || (rule.min <= inHand && inHand <= rule.max)),
      )
      const rest = count(group + 1, left - k, next)
      if (rest === null) return null
      ways += (row.weights[k] ?? 0n) * rest
    }
    memo.set(key, ways)
    return ways
  }

  const ways = count(0, sample, candidates)
  if (ways === null) return { ok: false, error: tooLarge }
  const total = combinations(deck, sample).at(-1) ?? 1n
  const divisor = gcd(ways, total)
  const numerator = ways / divisor
  const denominator = total / divisor
  return { ok: true, numerator, denominator, probability: quotient(numerator, denominator) }
}
