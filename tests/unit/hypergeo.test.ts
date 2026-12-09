import { describe, expect, it } from 'vitest'
import { handProbability } from '../../src/calc/hypergeo'

const range = (group: number, min: number, max: number) => ({ group, min, max })
const pattern = (...all: ReturnType<typeof range>[]) => ({ all })

function success(...args: Parameters<typeof handProbability>) {
  const result = handProbability(...args)
  if (!result.ok) throw new Error(result.error)
  return result
}

// パスカルの三角形から独立に組合せ数を求め、各確率を手札の総数に換算して照合する。
function combinations(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n
  const row = Array<bigint>(k + 1).fill(0n)
  row[0] = 1n
  for (let i = 1; i <= n; i++) {
    for (let j = Math.min(i, k); j > 0; j--) row[j] = (row[j] ?? 0n) + (row[j - 1] ?? 0n)
  }
  return row[k] ?? 0n
}

describe('初手確率', () => {
  it('40 枚中に 3 枚ある群を 5 枚引きで 1 枚以上引く確率は 33.76%（既約分数）', () => {
    const result = success(40, 5, [3], { any: [pattern(range(0, 1, 5))] })
    expect(result.numerator * 658008n).toBe((658008n - 435897n) * result.denominator)
    expect([result.numerator, result.denominator]).toEqual([667n, 1976n])
    expect((100 * result.probability).toFixed(2)).toBe('33.76')
  })

  it('各 3 枚の 2 群から 1 枚以上ずつ引く確率は包除原理と厳密に一致する', () => {
    const result = success(40, 5, [3, 3], { any: [pattern(range(0, 1, 5), range(1, 1, 5))] })
    const total = combinations(40, 5)
    const favorable = total - 2n * combinations(37, 5) + combinations(34, 5)
    expect(result.numerator * total).toBe(result.denominator * favorable)
  })

  it('各群の枚数を固定した手札を合計すると、条件を満たす場合の数の総和は全手札数に一致する', () => {
    const total = combinations(12, 4)
    let sum = 0n
    for (let a = 0; a <= 3; a++) {
      for (let b = 0; b <= 2; b++) {
        for (let c = 0; c <= 4; c++) {
          const result = success(12, 4, [3, 2, 4], {
            any: [pattern(range(0, a, a), range(1, b, b), range(2, c, c))],
          })
          const favorable =
            combinations(3, a) * combinations(2, b) * combinations(4, c) * combinations(3, 4 - a - b - c)
          expect(result.numerator * total).toBe(favorable * result.denominator)
          sum += (result.numerator * total) / result.denominator
        }
      }
    }
    expect(sum).toBe(total)
  })

  it('複数パターンに当てはまる手札は 1 回だけ数える', () => {
    const a = pattern(range(0, 1, 2))
    const b = pattern(range(1, 1, 2))
    const result = success(10, 2, [2, 3], { any: [a, b, a] })
    // どちらの群も引かない 5 枚からの 2 枚取りを除く。
    expect([result.numerator, result.denominator]).toEqual([7n, 9n])
  })

  it('半分より多く引くときも条件を適用し、全枚数を引けば各群の枚数が確定する', () => {
    const condition = { any: [pattern(range(0, 1, 1), range(1, 3, 3))] }
    const result = success(12, 8, [3, 4], condition)
    const favorable = combinations(3, 1) * combinations(4, 3) * combinations(5, 4)
    expect(result.numerator * combinations(12, 8)).toBe(favorable * result.denominator)
    expect(success(12, 12, [3, 4], condition).probability).toBe(0)
  })

  it('条件のないパターンは全手札、パターンがない場合は 0 通り。0 枚引きにも 1 通りある', () => {
    expect(success(0, 0, [], { any: [pattern()] })).toMatchObject({ numerator: 1n, denominator: 1n, probability: 1 })
    expect(success(40, 0, [3], { any: [pattern(range(0, 0, 0))] }).probability).toBe(1)
    expect(success(40, 5, [3], { any: [] })).toMatchObject({ numerator: 0n, denominator: 1n, probability: 0 })
    expect(success(40, 5, [0], { any: [pattern(range(0, 1, 5))] }).probability).toBe(0)
  })

  it('不正な枚数や群番号は計算せず日本語で理由を返す', () => {
    const condition = { any: [pattern(range(0, 1, 3))] }
    const invalid: Parameters<typeof handProbability>[] = [
      [5, 1, [4, 2], condition],
      [3, 4, [2], condition],
      [-1, 0, [], { any: [] }],
      [10, -1, [1], condition],
      [10, 2.5, [1], condition],
      [10, 2, [-1], condition],
      [10.1, 2, [1], condition],
      [10, 2, [1.1], condition],
      [10, 2, [1], { any: [pattern(range(1, 0, 1))] }],
      [10, 2, [1], { any: [pattern(range(0, -1, 2))] }],
      [10, 2, [1], { any: [pattern(range(0, 0, 2.5))] }],
      [10, 2, [1, 1, 1, 1, 1, 1, 1], condition],
    ]
    for (const args of invalid) {
      const result = handProbability(...args)
      expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/[ぁ-んァ-ヶ一-龠]/u) })
    }
  })
})
