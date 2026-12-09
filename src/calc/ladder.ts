import { applyResult, ladderIndex, normalize } from '../domain/rank'
import type { RankRules, RankState } from '../domain/types'

type Target = Pick<RankState, 'rank' | 'tier'>

interface Transition {
  win: number
  loss: number
}

interface LadderModel {
  /** 0 番は目標に到達した吸収状態 */
  start: number
  steps: Transition[]
}

/** 同じ開始位置と目標の組で、勝率ごとに遷移先を調べ直さずに済むようにする。 */
export function buildLadder(start: RankState, target: Target, rules: RankRules): LadderModel {
  const goal = ladderIndex(target, rules)
  const states: RankState[] = []
  const indices = new Map<string, number>()
  const steps: Transition[] = [{ win: 0, loss: 0 }]

  function indexOf(state: RankState): number {
    if (ladderIndex(state, rules) >= goal) return 0
    const key = `${state.rank}/${state.tier}/${state.left}/${state.lossRun}`
    const known = indices.get(key)
    if (known !== undefined) return known
    const index = states.push(state)
    indices.set(key, index)
    return index
  }

  const initial = indexOf(normalize(start, rules))
  // 発見した状態を末尾に追加し、先頭から順番に勝ち・負けの両方をたどる。
  for (const state of states) {
    steps.push({
      win: indexOf(applyResult(state, 'win', rules).next),
      loss: indexOf(applyResult(state, 'loss', rules).next),
    })
  }
  return { start: initial, steps }
}

/** 行列と状態分布は同じ状態番号で引く。範囲の食い違いは計算時点で検出する。 */
function at<T>(values: ArrayLike<T>, index: number): T {
  const value = values[index]
  if (value === undefined) throw new RangeError('状態番号が計算範囲を超えています')
  return value
}

/** E[i] − p E[勝ち先] − (1−p) E[負け先] = 1。吸収状態の期待値は 0。 */
function expectedGames(model: LadderModel, p: number): number | null {
  if (model.start === 0) return 0
  if (p === 0) return null
  const size = model.steps.length - 1
  const matrix = model.steps.slice(1).map(({ win, loss }, i) => {
    const row = new Float64Array(size + 1)
    row[i] = 1
    if (win !== 0) row[win - 1] = at(row, win - 1) - p
    if (loss !== 0) row[loss - 1] = at(row, loss - 1) - (1 - p)
    row[size] = 1
    return row
  })

  // 部分ピボット選択付きのガウス消去。入れ替えるのは方程式の順だけ。
  for (let col = 0; col < size; col++) {
    let pivot = col
    for (let i = col + 1; i < size; i++) {
      if (Math.abs(at(at(matrix, i), col)) > Math.abs(at(at(matrix, pivot), col))) pivot = i
    }
    const pivotRow = at(matrix, pivot)
    if (Math.abs(at(pivotRow, col)) < Number.EPSILON) return null
    matrix[pivot] = at(matrix, col)
    matrix[col] = pivotRow
    for (let i = col + 1; i < size; i++) {
      const row = at(matrix, i)
      if (row[col] === 0) continue
      const factor = at(row, col) / at(pivotRow, col)
      for (let j = col + 1; j <= size; j++) row[j] = at(row, j) - factor * at(pivotRow, j)
    }
  }
  const means = new Float64Array(size)
  for (let i = size - 1; i >= 0; i--) {
    const row = at(matrix, i)
    let value = at(row, size)
    for (let j = i + 1; j < size; j++) value -= at(row, j) * at(means, j)
    means[i] = value / at(row, i)
  }
  const answer = at(means, model.start - 1)
  return answer >= 0 && answer <= 100_000 ? answer : null
}

/** curve[i] は i+1 戦以内の到達確率。期待試合数は残り試合数で打ち切らない。 */
export function forecastLadder(model: LadderModel, p: number, games: number) {
  if (!Number.isFinite(p) || p < 0 || p > 1) throw new RangeError('勝率は 0〜100% の範囲で指定してください')
  if (!Number.isInteger(games) || games < 0 || games > 3000) {
    throw new RangeError('残り試合数は 0〜3000 の整数で指定してください')
  }
  let current = new Float64Array(model.steps.length)
  let next = new Float64Array(model.steps.length)
  current[model.start] = 1
  const curve: number[] = []
  for (let game = 0; game < games; game++) {
    next.fill(0)
    // 吸収済みの確率はそのまま残し、未到達の分だけ次の状態に配る。
    next[0] = at(current, 0)
    for (let i = 1; i < model.steps.length; i++) {
      const { win, loss } = at(model.steps, i)
      const mass = at(current, i)
      next[win] = at(next, win) + mass * p
      next[loss] = at(next, loss) + mass * (1 - p)
    }
    const previous = current
    current = next
    next = previous
    curve.push(Math.min(1, at(current, 0)))
  }
  return { probability: Math.min(1, at(current, 0)), expectedGames: expectedGames(model, p), curve }
}
