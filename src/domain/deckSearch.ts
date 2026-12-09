import { normalize } from './normalize'
import type { DeckType } from './types'

export function searchDeckTypes(list: readonly DeckType[], query: string): DeckType[] {
  const q = normalize(query)
  if (!q) return [...list]
  const scored: { d: DeckType; rank: number }[] = []
  for (const d of list) {
    const keys = [d.name, d.kana, d.id, ...(d.aliases ?? [])].map(normalize)
    if (keys.some((k) => k.startsWith(q))) scored.push({ d, rank: 0 })
    else if (keys.some((k) => k.includes(q))) scored.push({ d, rank: 1 })
  }
  return scored.sort((a, b) => a.rank - b.rank).map((x) => x.d)
}
