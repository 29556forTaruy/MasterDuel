import type { Match } from '../domain/types'
import { addResult, decisive, emptyTally, shrunkRate, type Tally, winRate } from './winrate'

interface DeckEstimate {
  deck: string
  tally: Tally
  expected: number | null
}

/** 同じ期間・モードで遭遇した相手の割合に、各デッキの対面勝率を当てはめる。 */
export function deckEstimates(matches: readonly Match[]): DeckEstimate[] {
  const encounters = new Map<string | null, number>()
  const decks = new Map<string, { tally: Tally; opponents: Map<string | null, Tally> }>()
  for (const match of matches) {
    encounters.set(match.opp, (encounters.get(match.opp) ?? 0) + 1)
    if (match.deck === null) continue
    let deck = decks.get(match.deck)
    if (!deck) {
      deck = { tally: emptyTally(), opponents: new Map() }
      decks.set(match.deck, deck)
    }
    addResult(deck.tally, match.result)
    const against = deck.opponents.get(match.opp) ?? emptyTally()
    addResult(against, match.result)
    deck.opponents.set(match.opp, against)
  }

  return Array.from(decks, ([deck, { tally, opponents }]) => {
    const overall = winRate(tally)
    if (overall === null) return { deck, tally, expected: null }
    // 未対戦の相手は全体勝率で埋め、対戦した相手だけ差分を足す。
    let expected = overall
    for (const [opp, against] of opponents) {
      const adjusted = shrunkRate(against.w, decisive(against), overall)
      expected += ((encounters.get(opp) ?? 0) / matches.length) * (adjusted - overall)
    }
    return { deck, tally, expected }
  })
}
