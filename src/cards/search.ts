import { normalize } from '../domain/normalize'
import type { Card } from './convert'

export function indexCards(cards: Card[]) {
  const exact = new Map<string, Card>()
  const normalized = new Map<string, Card | null>()
  const rows = cards.map((card) => {
    const name = normalize(card[0])
    exact.set(card[0], card)
    normalized.set(name, normalized.has(name) ? null : card)
    return { card, name, reading: normalize(card[1]) }
  })
  return { exact, normalized, rows }
}

export type CardIndex = ReturnType<typeof indexCards>

export function searchCards(index: CardIndex, input: string): Card[] {
  const query = normalize(input)
  if (!query) return []
  const prefix: Card[] = []
  const partial: Card[] = []
  for (const { card, name, reading } of index.rows) {
    if (name.startsWith(query) || reading.startsWith(query)) {
      prefix.push(card)
      if (prefix.length === 20) break
    } else if (partial.length < 20 && (name.includes(query) || reading.includes(query))) {
      partial.push(card)
    }
  }
  return [...prefix, ...partial].slice(0, 20)
}

/** 入力に誤字があるときは、連続する 2 文字を多く共有する名前を候補にする。 */
export function suggestCards(index: CardIndex, input: string): Card[] {
  const matches = searchCards(index, input)
  if (matches.length) return matches.slice(0, 3)
  const query = normalize(input)
  const pairs = new Set(Array.from({ length: query.length - 1 }, (_, i) => query.slice(i, i + 2)))
  if (!pairs.size) return []
  const scored = index.rows.map(({ card, name, reading }) => {
    const score = (s: string) => {
      let common = 0
      const seen = new Set<string>()
      for (let i = 1; i < s.length; i++) {
        const pair = s.slice(i - 1, i + 1)
        if (pairs.has(pair) && !seen.has(pair)) {
          seen.add(pair)
          common++
        }
      }
      return common / Math.max(query.length, s.length)
    }
    return { card, score: Math.max(score(name), score(reading)) }
  })
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.card)
}
