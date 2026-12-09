import { describe, expect, it } from 'vitest'
import { convertCards } from '../../src/cards/convert'

const source = (ja: string, card_type = 'Monster') => ({ card_type, name: { ja } })

describe('配信用のカード名への変換', () => {
  it('表示用の表記と全文の読みを分け、同じ名前のカードを一つにまとめる', () => {
    const card = source('<ruby>氷<rt>こおり</rt></ruby>のツバサ')
    expect(convertCards([card, card, source('試験の魔法', 'Spell'), source('ワナ', 'Trap')])).toEqual([
      ['氷のツバサ', 'こおりのつばさ', 'm'],
      ['試験の魔法', '試験の魔法', 's'],
      ['ワナ', 'わな', 't'],
    ])
  })
  it('名前に使われている全角の山括弧を保持する', () => {
    expect(convertCards([source('テスト＜アオ＞')])).toEqual([['テスト＜アオ＞', 'てすと<あお>', 'm']])
  })
  it('収録情報のないカードも含める', () => {
    expect(convertCards([{ ...source('新しいワザ'), master_duel_rarity: null }])).toEqual([
      ['新しいワザ', '新しいわざ', 'm'],
    ])
  })
  it('和名なし・未知の種別・壊れた表記を除外する', () => {
    expect(
      convertCards([
        null,
        {},
        source('  '),
        source('例', 'Other'),
        source('<ruby>壊れた'),
        { card_type: 'Monster', name: { en: 'No Japanese name' } },
      ]),
    ).toEqual([])
    expect(() => convertCards({})).toThrow('配列')
  })
})
