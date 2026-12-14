import { formatTime } from './season'
import type { Match, Mode } from './types'

type ParsedScore = { ok: true; value: number | null } | { ok: false; error: string }

const dpFormat = /^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/
const ratingFormat = /^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?$/

export function isDp(score: unknown): score is number {
  return typeof score === 'number' && Number.isSafeInteger(score) && score >= 0
}

/** 省略と誤入力を区別する。区切り位置を検査してから数値に変換する。 */
export function parseScore(mode: Mode, raw: unknown): ParsedScore {
  if (raw == null) return { ok: true, value: null }
  const dp = mode === 'dc2'
  const invalid = {
    ok: false,
    error: dp
      ? 'DPは 2200 や 2,200 のように、0以上の整数で入力してください。'
      : mode === 'rating'
        ? 'レートは 1500.5 のように、0以上の数値で入力してください。'
        : 'スコアの形式を確認してください。',
  } as const
  // 旧版の画像取り込みでは、ほかのモードにも数値が入っていることがある。
  if (!dp && mode !== 'rating' && typeof raw === 'number' && Number.isFinite(raw)) return { ok: true, value: raw }

  let value: number
  if (typeof raw === 'number') value = raw
  else if (typeof raw === 'string') {
    // NFKC では丸数字や上付き数字まで通常の数字になるため、全角の数字と記号だけを変換する。
    const text = raw.trim().replace(/[０-９，．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    if (!text) return { ok: true, value: null }
    if (!(dp ? dpFormat : ratingFormat).test(text)) return invalid
    value = Number(text.replaceAll(',', ''))
  } else return invalid

  if (!Number.isFinite(value) || value < 0 || (dp && !isDp(value))) return invalid
  return { ok: true, value }
}

type DpEntry = Pick<Match, 'ts' | 'season' | 'result' | 'mode' | 'score'> & { id?: string }

/** 同じシーズンの DC 2nd だけを時刻・id 順に並べる。編集時は次の対戦への影響も確認する。 */
export function dpWarnings(history: readonly Match[], changes: readonly DpEntry[]): string[] {
  const changed = new Set(changes.filter((m) => m.mode === 'dc2'))
  if (!changed.size) return []
  const replaced = new Set(changes.map((m) => m.id))
  const timeline: DpEntry[] = history.filter((m) => m.mode === 'dc2' && !m.x && !replaced.has(m.id))
  timeline.push(...changed)
  timeline.sort((a, b) => {
    if (a.ts !== b.ts) return a.ts - b.ts
    if (a.id === b.id) return 0
    if (a.id === undefined || b.id === undefined) return a.id === undefined ? 1 : -1
    return a.id < b.id ? -1 : 1
  })

  const warnings: string[] = []
  let prev: DpEntry | undefined
  for (const current of timeline) {
    const before = prev
    prev = current // 空欄や旧版の不正な値を飛び越えて比較しない。
    if (!before || before.season !== current.season || (!changed.has(current) && !changed.has(before))) continue
    if (!isDp(before.score) || !isDp(current.score)) continue
    const winDown = current.result === 'win' && current.score < before.score
    const lossUp = current.result === 'loss' && current.score > before.score
    if (winDown || lossUp) {
      const reason = winDown ? '勝ちでDPが減っています' : '負けでDPが増えています'
      const when = changed.has(current) ? formatTime(current.ts) : `次の対戦（${formatTime(current.ts)}）`
      warnings.push(`${when} は${reason}（${before.score} → ${current.score}）。`)
    }
  }
  return warnings
}

/**
 * JSON の数値に 1e5 などがあると、変換後は整数と見分けられない。
 * 元の表記を取得できる場合は、スコア欄だけを文字列のまま検証に渡す。
 */
export function parseScoreJson(text: string, image = false): unknown {
  let missingSource = false
  const result = JSON.parse(
    text,
    function (this: Record<string, unknown>, key: string, value: unknown, context?: { source?: string }) {
      if (key === 'score' && typeof value === 'number' && (image || this.mode === 'dc2' || this.mode === 'rating')) {
        if (context?.source === undefined) missingSource = true
        return context?.source ?? value
      }
      return value
    },
  )
  if (!missingSource) return result

  // 旧ブラウザでは、構文検査済みの JSON から文字列を丸ごと読み飛ばし、score の数値だけを引用する。
  // メモ内の「"score":1e5」や他の数値は書き換えない。
  const tokens = /"(?:[^"\\]|\\.)*"(?:\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?))?/g
  return JSON.parse(
    text.replace(tokens, (token, number?: string) => {
      if (!number || JSON.parse(token.slice(0, token.lastIndexOf(':'))) !== 'score') return token
      return token.slice(0, -number.length) + JSON.stringify(number)
    }),
  )
}
