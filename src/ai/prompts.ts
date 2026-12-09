import type { Match } from '../domain/types'

export const imagePrompt =
  '画像にある対戦を古い順に並べてください。推測せず、不明な項目は null、勝敗が読めない対戦は除いてください。' +
  '返答は JSON 配列のみ。各要素の result は "win"、"loss"、"draw" のいずれか、turn は "first"、"second"、null のいずれか、' +
  'coin は "heads"、"tails"、null のいずれか、opp は相手デッキ名の文字列または null、score は数値または null としてください。' +
  '個人名や利用者を識別する情報は含めないでください。'

export const reflectionPrompt =
  '以下の対戦記録をもとに、今回できたことと次の対戦で試すことを簡潔に日本語で振り返ってください。少ない試合数から傾向を断定しないでください。'

export function sessionText(
  matches: readonly Match[],
  opponent: (id: string | null) => string,
  tag: (id: string) => string,
) {
  return matches
    .map((m, i) => {
      const result = m.result === 'win' ? '勝ち' : m.result === 'loss' ? '負け' : '引き分け'
      const turn = m.turn === 'first' ? '先攻' : m.turn === 'second' ? '後攻' : '順番不明'
      return [
        `${i + 1} 戦目　相手：${opponent(m.opp)}、${turn}、${result}`,
        m.tags?.length ? `タグ：${m.tags.map(tag).join('、')}` : '',
        m.note ? `メモ：${m.note}` : '',
        m.lesson ? `反省：${m.lesson}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    })
    .join('\n\n')
}
