import type { Tally } from './winrate'

// Lanczos 近似（g = 7）。ここではベータ分布の正の整数パラメーターだけを扱う。
const COEFFICIENTS = [
  676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7,
]

function logGamma(z: number): number {
  let series = 0.9999999999998099
  for (const [i, coefficient] of COEFFICIENTS.entries()) series += coefficient / (z + i)
  const t = z + 6.5
  return Math.log(2 * Math.PI) / 2 + (z - 0.5) * Math.log(t) - t + Math.log(series)
}

function betaDensity({ w, l }: Tally) {
  const logBeta = logGamma(1 + w) + logGamma(1 + l) - logGamma(2 + w + l)
  return (x: number) => Math.exp(w * Math.log(x) + l * Math.log1p(-x) - logBeta)
}

/** 独立なベータ事後分布で、A の勝率が B を上回る確率。引き分けは除く。 */
export function strongerProbability(a: Tally, b: Tally): number {
  if (a.w === b.w && a.l === b.l) return 0.5
  const densityA = betaDensity(a)
  const densityB = betaDensity(b)
  // 勝率の端に鋭い山ができる全勝・全敗も扱えるよう x = sin²(θ/2) と置換する。
  const divisions = Math.max(2000, Math.ceil(12 * Math.sqrt(Math.max(a.w + a.l, b.w + b.l))))
  let totalA = 0
  let totalB = 0
  let greater = 0
  for (let i = 1; i < divisions; i++) {
    const theta = (i * Math.PI) / divisions
    const x = Math.sin(theta / 2) ** 2
    const jacobian = Math.sin(theta) / 2
    const massA = densityA(x) * jacobian
    const massB = densityB(x) * jacobian
    // 台形則で B の累積確率を積分し、各点で A の密度を掛ける。
    // 置換後の両端の密度は 0。共通の刻み幅は最後の正規化で相殺する。
    greater += massA * (totalB + massB / 2)
    totalA += massA
    totalB += massB
  }
  return Math.min(1, Math.max(0, greater / (totalA * totalB)))
}
