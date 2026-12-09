import { computed, signal } from '@preact/signals'
import { SEED_DECK_TYPES } from '../data/deckTypes.seed'
import { DEFAULT_TAGS } from '../data/tags'
import { DEFAULT_RANK_RULES } from '../domain/rank'
import type { Coin, DeckType, Mode, RankRules, TagDef, Turn } from '../domain/types'
import { browserSmallStore, readJson } from '../store/local'
import { Repo } from '../store/repo'
import { shareExport } from './backup'

export const small = browserSmallStore()
export const repo = new Repo(small)
export const storageProtection = signal<boolean | null>(null)

// ───────── 画面の切り替え ─────────

export const ROUTES = ['log', 'stats', 'matchups', 'tools', 'prefs'] as const
export type Route = (typeof ROUTES)[number]
export const ROUTE_LABEL: Record<Route, string> = {
  log: '記録',
  stats: '分析',
  matchups: '対面',
  tools: 'ツール',
  prefs: '設定',
}

function readRoute(): Route {
  const name = globalThis.location?.hash.replace(/^#/, '') ?? ''
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'log'
}
export const route = signal<Route>(readRoute())
globalThis.addEventListener?.('hashchange', () => {
  route.value = readRoute()
})
export function go(next: Route): void {
  route.value = next
  try {
    history.replaceState(null, '', `#${next}`)
  } catch {
    // 履歴を書き換えられない環境では表示だけ切り替える
  }
}

// ───────── お知らせ ─────────

export interface Toast {
  text: string
  action?: { label: string; run: () => void }
}
export const toast = signal<Toast | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined
export function notify(next: Toast, ms = 6000): void {
  toast.value = next
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, ms)
}

// ───────── 相手デッキ ─────────

/** 検索用に文字をそろえる（カタカナ → ひらがな、小文字、記号と空白を除く） */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・\-ー_.@＠]/g, '')
}

export const deckTypes = computed<DeckType[]>(() => {
  const overrides = repo.deckTypes.value
  const list: DeckType[] = []
  const seen = new Set<string>()
  for (const seed of SEED_DECK_TYPES) {
    seen.add(seed.id)
    const o = overrides[seed.id]
    if (o?.hidden) continue
    list.push({
      ...seed,
      name: o?.name || seed.name,
      kana: o?.kana || seed.kana,
      aliases: o?.aliases ?? seed.aliases ?? [],
    })
  }
  for (const [id, o] of Object.entries(overrides)) {
    if (seen.has(id) || !o.custom || o.hidden || !o.name) continue
    list.push({ id, name: o.name, kana: o.kana ?? '', aliases: o.aliases ?? [] })
  }
  return list
})

const deckTypeIndex = computed(() => {
  const map = new Map<string, DeckType>()
  for (const seed of SEED_DECK_TYPES) map.set(seed.id, seed)
  for (const [id, o] of Object.entries(repo.deckTypes.value)) {
    const base = map.get(id)
    if (o.name) map.set(id, { id, name: o.name, kana: o.kana ?? base?.kana ?? '', aliases: o.aliases ?? [] })
  }
  return map
})

export function oppName(id: string | null): string {
  if (id === null) return '不明'
  return deckTypeIndex.value.get(id)?.name ?? id
}

/** 相手デッキを、よく当たる順（直近 300 戦）に並べる */
export const deckTypesByFrequency = computed<DeckType[]>(() => {
  const counts = new Map<string, number>()
  for (const m of repo.matches.value.slice(-300)) {
    if (m.opp) counts.set(m.opp, (counts.get(m.opp) ?? 0) + 1)
  }
  const pinned = repo.deckTypes.value
  return deckTypes.value
    .map((d, i) => ({ d, i, score: (counts.get(d.id) ?? 0) + (pinned[d.id]?.pinned ? 1000 : 0) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.d)
})

export function searchDeckTypes(list: DeckType[], query: string): DeckType[] {
  const q = normalize(query)
  if (!q) return list
  const scored: { d: DeckType; rank: number }[] = []
  for (const d of list) {
    const keys = [d.name, d.kana, d.id, ...(d.aliases ?? [])].map(normalize)
    if (keys.some((k) => k.startsWith(q))) scored.push({ d, rank: 0 })
    else if (keys.some((k) => k.includes(q))) scored.push({ d, rank: 1 })
  }
  return scored.sort((a, b) => a.rank - b.rank).map((x) => x.d)
}

// ───────── 設定から導く値 ─────────

export const rankRules = computed<RankRules>(() => repo.profile.value.rankRules ?? DEFAULT_RANK_RULES)
export const tagDefs = computed<Record<string, TagDef>>(() => ({
  ...DEFAULT_TAGS,
  ...(repo.profile.value.tags ?? {}),
}))
export const activeDecks = computed(() => repo.decks.value.filter((d) => !d.archived))
export function deckName(id: string | null): string {
  if (!id) return 'デッキ未設定'
  return repo.decks.value.find((d) => d.id === id)?.name ?? '（削除されたデッキ）'
}

// ───────── 入力途中の内容 ─────────

export interface Draft {
  coin: Coin | null
  turn: Turn | null
  opp: string | null | undefined
  score: string
  tags: string[]
  note: string
  lesson: string
}
export const EMPTY_DRAFT: Draft = { coin: null, turn: null, opp: undefined, score: '', tags: [], note: '', lesson: '' }
const DRAFT_KEY = 'mdn:draft'
export const draft = signal<Draft>({ ...EMPTY_DRAFT, ...(readJson<Partial<Draft>>(small, DRAFT_KEY) ?? {}) })
export function setDraft(changes: Partial<Draft>): void {
  draft.value = { ...draft.value, ...changes }
  small.set(DRAFT_KEY, JSON.stringify(draft.value))
}
export function clearDraft(): void {
  draft.value = { ...EMPTY_DRAFT }
  small.remove(DRAFT_KEY)
}

export const MODES: readonly Mode[] = ['ranked', 'rating', 'dc1', 'dc2', 'event', 'casual']

export const pct = (value: number | null, digits = 1): string =>
  value === null ? '—' : `${(value * 100).toFixed(digits)}%`

// ───────── ファイルの保存 ─────────

interface ClaudeApi {
  use(name: string): Promise<unknown>
}
export const claudeApi = (): ClaudeApi | null => {
  const api = (globalThis as { claude?: ClaudeApi }).claude
  return typeof api?.use === 'function' ? api : null
}
export const isArtifact = (): boolean => claudeApi() !== null

/** ファイルを保存する。保存できたら true */
export async function saveFile(filename: string, data: string): Promise<boolean> {
  const api = claudeApi()
  if (api) {
    const downloads = (await api.use('downloads')) as {
      save(req: { filename: string; data: string }): Promise<unknown>
    } | null
    if (!downloads) return false
    try {
      await downloads.save({ filename, data })
      return true
    } catch {
      return false
    }
  }
  if (!__PWA__) return false
  const type = filename.endsWith('.csv') ? 'text/csv' : 'application/json'
  const blob = new Blob([data], { type })
  if (__PWA__ && typeof navigator.canShare === 'function' && typeof File === 'function') {
    const file = new File([blob], filename, { type })
    if (await shareExport(navigator, file)) return true
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}
