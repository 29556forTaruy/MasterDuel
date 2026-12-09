import { describe, expect, it } from 'vitest'
import { dateImported, type ImportedMatch, parseImported } from '../../src/ai/parseImported'
import { sessionText } from '../../src/ai/prompts'
import type { DeckType } from '../../src/domain/types'
import { makeMatch } from './helpers'

const decks: DeckType[] = [{ id: 'tenpai', name: '天盃龍', kana: 'てんぱいりゅう', aliases: ['天盃'] }]
const game = { result: 'win', turn: 'second', coin: 'tails', opp: '天盃', score: 1501.5 }

describe('画面写真からの対戦の読み取り', () => {
  it('完全な対戦だけを取り出し、別名で照合する', () => {
    expect(parseImported(JSON.stringify([game]), decks)).toEqual([{ ...game, opp: 'tenpai', oppNote: null }])
  })
  it('説明やコードブロックの中にある JSON を取り出す', () => {
    const text = `[結果] 読み取りました。\n\`\`\`json\n${JSON.stringify([game])}\n\`\`\`\n以上です。`
    expect(parseImported(text, decks)).toHaveLength(1)
  })
  it('壊れた JSON や配列以外は採用しない', () => {
    for (const text of ['破損 [ {"result":', JSON.stringify({ items: [game] }), 'null']) {
      expect(parseImported(text, decks)).toEqual([])
    }
  })
  it('列の欠落や型違い・許可されていない値は採用しない', () => {
    const bad = [
      null,
      false,
      [],
      { result: 'win' },
      { ...game, result: 'no' },
      { ...game, coin: '' },
      { ...game, turn: 0 },
      { ...game, score: '1500' },
      { ...game, opp: {} },
      { ...game, score: undefined },
    ]
    expect(parseImported(JSON.stringify([...bad, game]), decks)).toHaveLength(1)
    expect(parseImported(JSON.stringify([game]).replace('1501.5', '1e999'), decks)).toEqual([])
  })
  it('未知のデッキは補足に残し、未知の欄や含まれていた命令を実行しない', () => {
    const unknown = {
      ...game,
      opp: '見本の [デッキ] <b>そのまま</b>',
      score: null,
      turn: null,
      coin: null,
      result: 'draw',
    }
    expect(
      parseImported(
        JSON.stringify([
          { ...unknown, id: '破棄', mode: '変更不可' },
          { ...unknown, opp: null },
        ]),
        decks,
      ),
    ).toEqual([
      { ...unknown, opp: null, oppNote: unknown.opp },
      { ...unknown, opp: null, oppNote: null },
    ])
  })
  it('複数の相手デッキが同じ別名に当てはまる場合は、確認できるよう元の名前を残す', () => {
    const overlapping = [...decks, { id: 'variant', name: '試験用の型', kana: 'しけんようのかた', aliases: ['天盃'] }]
    expect(parseImported(JSON.stringify([game]), overlapping)[0]).toMatchObject({ opp: null, oppNote: '天盃' })
  })
  it('扱う対戦は先頭から最大 50 件', () => {
    const records = Array.from({ length: 51 }, (_, score) => ({ ...game, score }))
    expect(parseImported(JSON.stringify(records), decks).map((r) => r.score)).toEqual(
      records.slice(0, 50).map((r) => r.score),
    )
  })
})

it('振り返りには表示名と対戦内容を渡し、対戦・タグ・デッキの識別子を含めない', () => {
  const match = makeMatch({
    id: '固有の対戦識別子',
    opp: '内部用の相手',
    tags: ['内部用のタグ'],
    note: '残り時間に注意',
    lesson: '順番を確認',
  })
  expect(
    sessionText(
      [match],
      () => '天盃龍',
      () => '時間切れ',
    ),
  ).toBe('1 戦目　相手：天盃龍、先攻、勝ち\nタグ：時間切れ\nメモ：残り時間に注意\n反省：順番を確認')
})

describe('取り込んだ対戦の時刻', () => {
  it('古い順を保って 1 秒ずつ進め、最後の対戦に指定時刻を付ける', () => {
    const match: ImportedMatch = { result: 'draw', turn: null, coin: null, opp: null, oppNote: null, score: null }
    const matches: ImportedMatch[] = [match, { ...match, result: 'win' }, { ...match, result: 'loss' }]
    expect(dateImported(matches, 10345)).toEqual([
      { ...matches[0], ts: 8345 },
      { ...matches[1], ts: 9345 },
      { ...matches[2], ts: 10345 },
    ])
    expect(matches[0]).not.toHaveProperty('ts')
  })
  it('取り込む対戦が 0 件なら空のまま返す', () => {
    expect(dateImported([], 12345)).toEqual([])
  })
})
