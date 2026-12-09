import { describe, expect, it } from 'vitest'
import type { Card } from '../../src/cards/convert'
import { addCards, countDeckGroups, parseDeckLine, validDeckList } from '../../src/cards/deckList'
import { indexCards, searchCards, suggestCards } from '../../src/cards/search'

const cards: Card[] = [
  ['試験の魔法', 'しけんのまほう', 's'],
  ['魔法の見本', 'まほうのみほん', 'm'],
  ['見本の罠', 'みほんのわな', 't'],
]
const catalog = indexCards(cards)

describe('カード名とデッキリスト', () => {
  it('名前と読みの前方一致を優先し、上限は 20 件', () => {
    expect(searchCards(catalog, '魔法').map(([name]) => name)).toEqual(['魔法の見本', '試験の魔法'])
    expect(searchCards(catalog, 'マホウ')).toEqual(searchCards(catalog, '魔法'))
    expect(searchCards(catalog, '')).toEqual([])
    const many: Card[] = Array.from({ length: 22 }, (_, i) => [`試験${i}`, '', 't'])
    expect(searchCards(indexCards(many), '試験')).toHaveLength(20)
    expect(suggestCards(catalog, '試験の魔砲')[0]?.[0]).toBe('試験の魔法')
  })

  it('枚数は前後どちらでも読める。全角数字・掛け算記号・省略にも対応する', () => {
    for (const line of ['試験の魔法 x3', '試験の魔法 ×３', '３　試験の魔法', '試験の魔法Ｘ３']) {
      expect(parseDeckLine(catalog, line)).toEqual({ name: '試験の魔法', n: 3, found: true })
    }
    expect(parseDeckLine(catalog, '見本の罠')).toEqual({ name: '見本の罠', n: 1, found: true })
    expect(parseDeckLine(catalog, '未登録 ×2')).toEqual({ name: '未登録', n: 2, found: false })
    const numberFirst = indexCards([['３ 枚の札', 'さんまいのふだ', 's']])
    expect(parseDeckLine(numberFirst, '3 枚の札')).toEqual({ name: '３ 枚の札', n: 1, found: true })
  })

  it('群外も総枚数に数え、同じ群に割り当てたカードの枚数を合算する', () => {
    const list = [
      { name: '札甲', n: 3 },
      { name: '札乙', n: 1 },
      { name: '札丙', n: 2 },
    ]
    const assignments = new Map([
      ['札甲', 0],
      ['札乙', 0],
      ['旧リストの札', 1],
    ])
    expect(countDeckGroups(list, assignments)).toEqual({ total: 6, copies: new Map([[0, 4]]) })
  })

  it('同じ名前は枚数を合算し、100 行を超える追加や不正な枚数を受け取らない', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ name: `試験札${i}`, n: 1 }))
    expect(addCards(rows, [rows[0] ?? { name: '試験札0', n: 1 }])?.[0]?.n).toBe(2)
    expect(addCards(rows, [{ name: '別の札', n: 1 }])).toBeNull()
    for (const list of [
      null,
      [{ name: '', n: 1 }],
      [{ name: '試験札', n: 0.5 }],
      [{ name: '試験札', n: 0 }],
      [...rows, rows[0]],
    ]) {
      expect(validDeckList(list)).toBe(false)
    }
  })
})
