import { normalize } from '../domain/normalize.ts'

export type Card = [name: string, reading: string, kind: 'm' | 's' | 't']

/** 表記にはルビの親文字を、検索用の読みには振り仮名とルビの外側の文字を使う。 */
function splitName(raw: string) {
  const name = raw
    .replace(/<rt>[^<]*<\/rt>/gi, '')
    .replace(/<\/?ruby>/gi, '')
    .trim()
  const reading = raw.replace(/<ruby>[^<]*<rt>([^<]*)<\/rt><\/ruby>/gi, '$1')
  return { name, reading }
}

const kinds = { Monster: 'm', Spell: 's', Trap: 't' } as const

export function convertCards(source: unknown): Card[] {
  if (!Array.isArray(source)) throw new Error('出典のカード一覧が配列ではありません')
  const seen = new Set<string>()
  const cards: Card[] = []
  for (const entry of source) {
    if (!entry || typeof entry.master_duel_rarity !== 'string' || !entry.master_duel_rarity.trim()) continue
    const type: unknown = entry.card_type
    if (type !== 'Monster' && type !== 'Spell' && type !== 'Trap') continue
    const raw = entry.name?.ja
    if (typeof raw !== 'string') continue
    const { name, reading } = splitName(raw)
    if (!name || /[<>]/.test(name + reading) || seen.has(name)) continue
    cards.push([name, normalize(reading), kinds[type]])
    seen.add(name)
  }
  return cards
}
