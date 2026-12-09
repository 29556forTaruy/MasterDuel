import type { AiClient } from './client'

/** テスト専用。画像も指示文も送信しない。 */
export const aiClient: AiClient = {
  async available() {
    return true
  },
  async ask({ images }) {
    return images?.length
      ? JSON.stringify([
          { result: 'loss', turn: 'second', coin: 'tails', opp: '天盃龍', score: null },
          { result: 'draw', turn: null, coin: null, opp: '見本のデッキ', score: null },
        ])
      : '次の対戦では、先攻と後攻の方針を確認しましょう。'
  },
}
