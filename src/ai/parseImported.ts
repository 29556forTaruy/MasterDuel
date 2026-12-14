import { searchDeckTypes } from '../domain/deckSearch'
import { normalize } from '../domain/normalize'
import { parseScoreJson } from '../domain/score'
import type { Coin, DeckType, Result, Turn } from '../domain/types'

export interface ImportedMatch {
  result: Result
  turn: Turn | null
  coin: Coin | null
  opp: string | null
  oppNote: string | null
  score: number | null
}

/** 返答全体が JSON ならその形を保つ。説明が付いていたら、引用符内の括弧を避けて配列を取り出す。 */
function responseArray(text: string, review: boolean): unknown {
  const parse = (json: string) => (review ? parseScoreJson(json, true) : JSON.parse(json))
  try {
    return parse(text)
  } catch {
    /* 前後に説明のある場合 */
  }
  let start = -1
  let depth = 0
  let quoted = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (depth === 0) {
      if (ch === '[') {
        start = i
        depth = 1
      }
    } else if (quoted) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === '[') depth++
    else if (ch === ']' && --depth === 0) {
      try {
        return parse(text.slice(start, i + 1))
      } catch {
        /* 説明中の角括弧を飛ばす */
      }
    }
  }
  return null
}

type ReviewRow = Omit<ImportedMatch, 'score'> & { score: string }

/** 確認画面では、モードが決まるまでスコアの表記を残し、誤読した値も行ごと訂正できるようにする。 */
export function parseImported(text: string, deckTypes: readonly DeckType[], review: true): ReviewRow[]
export function parseImported(text: string, deckTypes: readonly DeckType[]): ImportedMatch[]
export function parseImported(
  text: string,
  deckTypes: readonly DeckType[],
  review = false,
): (ImportedMatch | ReviewRow)[] {
  const data: unknown = responseArray(text, review)
  if (!Array.isArray(data)) return []
  const rows: (ImportedMatch | ReviewRow)[] = []
  for (const row of data) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue
    const { result, turn, coin, opp, score } = row
    if (result !== 'win' && result !== 'loss' && result !== 'draw') continue
    if (turn !== null && turn !== 'first' && turn !== 'second') continue
    if (coin !== null && coin !== 'heads' && coin !== 'tails') continue
    if (
      score !== null &&
      !(review && typeof score === 'string') &&
      (typeof score !== 'number' || !Number.isFinite(score))
    )
      continue
    if (opp !== null && typeof opp !== 'string') continue
    const name = typeof opp === 'string' ? opp.trim() : ''
    const key = normalize(name)
    const candidates = key ? searchDeckTypes(deckTypes, name) : []
    const exact = candidates.filter((d) =>
      [d.name, d.kana, d.id, ...(d.aliases ?? [])].some((s) => normalize(s) === key),
    )
    const choices = exact.length ? exact : candidates
    const known = choices.length === 1 ? choices[0] : undefined
    rows.push({
      result,
      turn,
      coin,
      score: review ? String(score ?? '') : score,
      opp: known?.id ?? null,
      oppNote: known ? null : name || null,
    })
    if (rows.length === 50) break
  }
  return rows
}

/** 確認済みの並び順を保ち、最後の試合が取り込み時刻になるように並べる。 */
export function dateImported<T extends ImportedMatch>(
  matches: readonly T[],
  importedAt: number,
): (T & { ts: number })[] {
  const start = importedAt - (matches.length - 1) * 1000
  return matches.map((match, i) => ({ ...match, ts: start + i * 1000 }))
}
