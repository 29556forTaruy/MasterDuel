import { describe, expect, it } from 'vitest'
import { parseDeckTypes } from '../../src/data/deckTypes'
import { SEED_DECK_TYPES } from '../../src/data/deckTypes.seed'
import frozenIds from './deckTypeIds.snapshot.json'

describe('相手デッキの初期一覧', () => {
  it('ID は英小文字・数字・ハイフンで一意、名前と読みがあり、読みはひらがな', () => {
    const ids = SEED_DECK_TYPES.map((d) => d.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const deck of SEED_DECK_TYPES) {
      expect(deck.id).toMatch(/^[a-z0-9-]+$/)
      expect(deck.name.trim()).not.toBe('')
      expect(deck.kana, deck.id).toMatch(/^[ぁ-ゖー・]+$/u)
    }
  })

  it('凍結済みの ID をすべて保持する', () => {
    const ids = new Set(SEED_DECK_TYPES.map((d) => d.id))
    expect(frozenIds.filter((id) => !ids.has(id))).toEqual([])
  })
})

describe('相手デッキの一括追加', () => {
  it('名前のみ、読み付き、複数の別名付きの行を取り込む', () => {
    expect(parseDeckTypes('新型Ａ\n新型Ｂ，しんがたびー\r\n新型Ｃ,しんがたしー,別名1　別名2', [])).toEqual({
      added: [
        { name: '新型Ａ', kana: '', aliases: [] },
        { name: '新型Ｂ', kana: 'しんがたびー', aliases: [] },
        { name: '新型Ｃ', kana: 'しんがたしー', aliases: ['別名1', '別名2'] },
      ],
      skipped: 0,
    })
  })

  it('既存の名前・別名と、貼り付けた行同士の重複を正規化して飛ばす', () => {
    const current = [{ name: 'デッキＡ', aliases: ['テストA'] }]
    const text = 'でっきa\nﾃｽﾄＡ\n甲,こう,きのえ\nキノエ\n乙,おつ,甲\n丙\n丙'
    const result = parseDeckTypes(text, current)
    expect(result.added.map((deck) => deck.name)).toEqual(['甲', '丙'])
    expect(result.skipped).toBe(5)
  })

  it('空行は数えず、名前がない行や欄が多すぎる行は飛ばす', () => {
    expect(parseDeckTypes(' \n,よみ\n---\nデッキ,よみ,別名,余分\n', [])).toEqual({ added: [], skipped: 3 })
  })
})
