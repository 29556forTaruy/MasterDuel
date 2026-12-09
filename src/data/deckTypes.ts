import { normalize } from '../domain/normalize'
import type { DeckType } from '../domain/types'

type DeckNames = Pick<DeckType, 'name' | 'aliases'>

function namesOf(deck: DeckNames): string[] {
  return [deck.name, ...(deck.aliases ?? [])].map(normalize)
}

/** 名前と別名を正規化して照合し、同じ入力の中で追加したデッキも重複の判定に含める。 */
export function parseDeckTypes(text: string, existing: readonly DeckNames[]) {
  const known = new Set(existing.flatMap(namesOf))
  const added: Omit<DeckType, 'id'>[] = []
  let skipped = 0
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const [name = '', kana = '', aliasText = '', extra] = line.split(/[,，]/).map((part) => part.trim())
    const aliases = aliasText.split(/\s+/).filter(Boolean)
    const names = namesOf({ name, aliases })
    if (!normalize(name) || extra !== undefined || names.some((key) => known.has(key))) {
      skipped++
      continue
    }
    added.push({ name, kana, aliases })
    for (const key of names) known.add(key)
  }
  return { added, skipped }
}
