import { normalize } from '../domain/normalize'
import type { DeckCard } from '../domain/types'
import type { CardIndex } from './search'

export const MAX_DECK_ROWS = 100

export function validDeckList(value: unknown): value is DeckCard[] {
  if (!Array.isArray(value) || value.length > MAX_DECK_ROWS) return false
  const names = new Set<string>()
  let total = 0
  for (const row of value) {
    if (
      !row ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      !Number.isSafeInteger(row.n) ||
      row.n <= 0 ||
      names.has(row.name)
    )
      return false
    names.add(row.name)
    total += row.n
  }
  return Number.isSafeInteger(total)
}

export function addCards(list: DeckCard[], incoming: DeckCard[]): DeckCard[] | null {
  const counts = new Map(list.map(({ name, n }) => [name, n]))
  for (const { name, n } of incoming) counts.set(name, (counts.get(name) ?? 0) + n)
  const next = Array.from(counts, ([name, n]) => ({ name, n }))
  return validDeckList(next) ? next : null
}

export function parseDeckLine(index: CardIndex, line: string) {
  const text = line.trim()
  const exact = index.exact.get(text) ?? index.normalized.get(normalize(text))
  if (exact) return { name: exact[0], n: 1, found: true }
  const normalized = text.normalize('NFKC')
  const suffix = /^(.+?)\s*[x×]\s*(\d+)$/iu.exec(normalized)
  const prefix = /^(\d+)\s+(.+)$/u.exec(normalized)
  const query = (suffix?.[1] ?? prefix?.[2] ?? normalized).trim()
  const n = Number(suffix?.[2] ?? prefix?.[1] ?? 1)
  const card = index.exact.get(query) ?? index.normalized.get(normalize(query))
  return { name: card?.[0] ?? query, n, found: !!card }
}

/** 群外のカードもデッキの合計に含める。 */
export function countDeckGroups(list: readonly DeckCard[], assignments: ReadonlyMap<string, number>) {
  const copies = new Map<number, number>()
  let total = 0
  for (const { name, n } of list) {
    total += n
    const group = assignments.get(name)
    if (group !== undefined) copies.set(group, (copies.get(group) ?? 0) + n)
  }
  return { total, copies }
}
