import { signal } from '@preact/signals'
import { validDeckList } from '../cards/deckList'
import { newId } from '../domain/ids'
import { applyResult, DEFAULT_RANK_RULES } from '../domain/rank'
import { dayKey, seasonKey } from '../domain/season'
import type { DeckTypeOverride, Match, MatchupNote, Mode, MyDeck, Profile, RankRules, RankState } from '../domain/types'
import { errorCode, isPermanent } from './claudeDb'
import type { DocStore, StoreKind, Unsubscribe } from './docstore'
import { readJson, type SmallStore } from './local'
import { clone, isPlainObject, type Json, mergeInto, stripUndefined } from './patch'

const OUTBOX_KEY = 'mdn:outbox'
const LOADING_LIMIT_MS = 10_000
const WATCHED_DOCS = ['profile', 'decks', 'decktypes', 'notes'] as const

interface Op {
  path: string
  patch: Json
  /** 変更のたびに増える番号 */
  ver: number
  /** 送信が成功した時点の番号 */
  sentVer: number
  sending: boolean
  tries: number
  /** やり直しても保存できない場合の理由 */
  dead?: string
}

export type SyncState = 'connecting' | 'loading' | 'ok' | 'slow' | 'nostore' | 'error'

export interface SyncInfo {
  kind: StoreKind | 'none'
  state: SyncState
  /** まだ保存先に反映されていない変更の数 */
  pending: number
  /** 保存できなかった変更の数 */
  dead: number
  deadReason: string | null
  /** 送信待ちを端末に控えられているか */
  persisted: boolean
  message: string | null
}

export const DEFAULT_PROFILE: Profile = {
  schema: 1,
  activeDeck: null,
  mode: 'ranked',
  headsTurn: 'first',
  rank: null,
  u: 0,
}

export interface NewMatch {
  mode: Mode
  deck: string | null
  coin: Match['coin']
  turn: Match['turn']
  opp: string | null
  result: Match['result']
  oppNote?: string | null
  tags?: string[] | null
  note?: string | null
  lesson?: string | null
  score?: number | null
  ts?: number
}

export interface ExportFile {
  app: 'md-senseki-note'
  schema: 1
  exportedAt: number
  profile: Profile
  decks: MyDeck[]
  deckTypes: Record<string, DeckTypeOverride>
  notes: Record<string, MatchupNote>
  matches: Match[]
}

/**
 * サーバーの内容が変更をすでに含んでいるか。
 * 更新時刻 u を持つレコードは、サーバー側の u が同じか新しければ「含んでいる」とみなす
 * （他の端末がより新しい内容を書いた場合に、古い変更を送り直さないため）。
 */
export function satisfied(server: unknown, patch: unknown): boolean {
  if (!isPlainObject(patch)) return JSON.stringify(server ?? null) === JSON.stringify(patch ?? null)
  if (!isPlainObject(server)) return false
  if (typeof patch.u === 'number' && typeof server.u === 'number' && server.u >= patch.u) return true
  for (const [key, value] of Object.entries(patch)) {
    if (!satisfied(server[key], value)) return false
  }
  return true
}

/** 別端末の欄編集で u が変わっても、送った各欄が反映されていれば確定できる。 */
function noteChangesPresent(server: Json | undefined, patch: Json): boolean {
  const items = server?.items
  if (!isPlainObject(items) || !isPlainObject(patch.items)) return false
  return Object.entries(patch.items).every(([id, changes]) => {
    const stored = items[id]
    return (
      isPlainObject(stored) &&
      isPlainObject(changes) &&
      NOTE_FIELDS.every((field) => !(field in changes) || stored[field] === changes[field])
    )
  })
}

function matchRecord(m: Match): Json {
  return stripUndefined({
    id: m.id,
    ts: m.ts,
    season: m.season,
    day: m.day,
    mode: m.mode,
    deck: m.deck ?? null,
    coin: m.coin ?? null,
    turn: m.turn ?? null,
    opp: m.opp ?? null,
    oppNote: m.oppNote ?? null,
    result: m.result,
    tags: m.tags ?? null,
    note: m.note ?? null,
    lesson: m.lesson ?? null,
    score: m.score ?? null,
    rank: m.rank ?? null,
    u: m.u,
    x: m.x === true,
  })
}

const NOTE_FIELDS = ['stop', 'first', 'second', 'caution', 'free'] as const

function isMatchupNote(value: unknown): value is MatchupNote {
  return (
    isPlainObject(value) &&
    typeof value.u === 'number' &&
    Number.isSafeInteger(value.u) &&
    NOTE_FIELDS.every((field) => value[field] == null || typeof value[field] === 'string')
  )
}

/** 空欄も明示して書き、マージ更新した時に古い文章が残らないようにする。 */
function noteRecord(note: Omit<MatchupNote, 'u'>, u: number) {
  return {
    stop: note.stop || null,
    first: note.first || null,
    second: note.second || null,
    caution: note.caution || null,
    free: note.free || null,
    u,
  }
}

function isMatch(value: unknown): value is Match {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    typeof value.ts === 'number' &&
    typeof value.u === 'number' &&
    typeof value.season === 'string' &&
    typeof value.day === 'string' &&
    (value.result === 'win' || value.result === 'loss' || value.result === 'draw')
  )
}

/** 現在のランク状態。手動設定より新しいランク戦の記録があれば、そこから 1 戦進めた状態 */
export function currentRank(profile: Profile, matches: Match[], rules: RankRules): RankState | null {
  let latest: Match | null = null
  for (const m of matches) {
    if (m.mode !== 'ranked' || !m.rank) continue
    if (!latest || m.ts > latest.ts) latest = m
  }
  if (latest?.rank && latest.ts > (profile.rankAt ?? 0)) {
    return applyResult(latest.rank, latest.result, rules).next
  }
  return profile.rank ?? null
}

export class Repo {
  readonly profile = signal<Profile>(DEFAULT_PROFILE)
  readonly decks = signal<MyDeck[]>([])
  readonly deckTypes = signal<Record<string, DeckTypeOverride>>({})
  readonly notes = signal<Record<string, MatchupNote>>({})
  /** 読み込み済みシーズンの対戦（古い順、削除済みを除く） */
  readonly matches = signal<Match[]>([])
  readonly rank = signal<RankState | null>(null)
  readonly sync = signal<SyncInfo>({
    kind: 'none',
    state: 'connecting',
    pending: 0,
    dead: 0,
    deadReason: null,
    persisted: true,
    message: null,
  })
  readonly loadedSeasons = signal<string[]>([])

  /** この画面を開いている間だけ使う書き込み元の印。対戦の保存先を端末・画面ごとに分ける */
  readonly writer = newId('').slice(-6)

  private store: DocStore | null = null
  private storeState: SyncState = 'connecting'
  private storeMessage: string | null = null
  private readonly docs = new Map<string, Json | undefined>()
  private readonly cols = new Map<string, Map<string, Json>>()
  private readonly confirmed = new Set<string>()
  private readonly watching = new Map<string, Unsubscribe>()
  private readonly outbox = new Map<string, Op>()
  private persisted = true
  private lastStamp = 0
  private slow = false
  private loadingTimer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly small: SmallStore,
    private readonly now: () => number = Date.now,
  ) {
    const saved = readJson<{ path: string; patch: Json }[]>(small, OUTBOX_KEY)
    if (Array.isArray(saved)) {
      for (const item of saved) {
        if (typeof item?.path !== 'string' || !isPlainObject(item.patch)) continue
        this.outbox.set(item.path, { ...item, ver: 1, sentVer: 0, sending: false, tries: 0 })
      }
    }
    this.recompute()
  }

  // ───────── 接続 ─────────

  /** 保存先が使えるようになった時に呼ぶ */
  attach(store: DocStore): void {
    this.store = store
    this.storeState = 'loading'
    this.storeMessage = null
    for (const path of WATCHED_DOCS) this.watchDoc(path)
    this.watchSeason(seasonKey(this.now()))
    this.loadingTimer = setTimeout(() => {
      this.slow = true
      this.recompute()
    }, LOADING_LIMIT_MS)
    this.recompute()
    this.flush()
  }

  /** 保存先が使えないと分かった時に呼ぶ。変更は送信待ちに置いたままにする */
  setUnavailable(message: string): void {
    if (this.store) return
    this.storeState = 'nostore'
    this.storeMessage = message
    this.recompute()
  }

  dispose(): void {
    for (const stop of this.watching.values()) stop()
    this.watching.clear()
    if (this.loadingTimer) clearTimeout(this.loadingTimer)
    if (this.retryTimer) clearTimeout(this.retryTimer)
  }

  private fail(e: unknown): void {
    this.storeState = 'error'
    this.storeMessage = `データベースとの接続が切れました（${errorCode(e)}）。ページを開き直してください`
    this.recompute()
  }

  private watchDoc(path: string): void {
    if (!this.store || this.watching.has(path)) return
    const stop = this.store.watchDoc(
      path,
      (snap) => {
        this.docs.set(path, snap.data)
        if (!snap.fromCache) {
          this.confirmed.add(path)
          this.settle(path, snap.data)
        }
        this.recompute()
      },
      (e) => this.fail(e),
    )
    this.watching.set(path, stop)
  }

  private watchSeason(season: string): void {
    const col = `log/${season}`
    if (!this.store || this.watching.has(col)) return
    const stop = this.store.watchCollection(
      col,
      (snap) => {
        const map = new Map<string, Json>()
        for (const doc of snap.docs) map.set(doc.id, doc.data)
        this.cols.set(col, map)
        if (!snap.fromCache) {
          this.confirmed.add(col)
          for (const doc of snap.docs) this.settle(`${col}/${doc.id}`, doc.data)
        }
        this.recompute()
      },
      (e) => this.fail(e),
    )
    this.watching.set(col, stop)
  }

  /** 過去シーズンを 1 回だけ読む */
  async loadSeason(season: string): Promise<void> {
    const col = `log/${season}`
    if (!this.store || this.cols.has(col) || this.watching.has(col)) return
    const snap = await this.store.getCollection(col)
    const map = new Map<string, Json>()
    for (const doc of snap.docs) map.set(doc.id, doc.data)
    this.cols.set(col, map)
    this.recompute()
  }

  /** 記録があるすべてのシーズンを読む */
  async loadAllSeasons(): Promise<void> {
    const seasons = Object.keys(this.profile.value.seasons ?? {})
    for (const season of seasons) await this.loadSeason(season)
  }

  // ───────── 送信待ち ─────────

  private stamp(after = 0): number {
    this.lastStamp = Math.max(this.now(), this.lastStamp + 1, after + 1)
    return this.lastStamp
  }

  private isWatched(path: string): boolean {
    if (this.watching.has(path)) return true
    return this.watching.has(path.slice(0, path.lastIndexOf('/')))
  }

  private enqueue(path: string, patch: Json): void {
    const op = this.outbox.get(path)
    if (op) {
      op.patch = mergeInto(op.patch, patch)
      op.ver += 1
      delete op.dead
    } else {
      this.outbox.set(path, { path, patch: clone(patch), ver: 1, sentVer: 0, sending: false, tries: 0 })
    }
    this.persist()
    this.recompute()
    this.flush()
  }

  private persist(): void {
    const items = [...this.outbox.values()].map((op) => ({ path: op.path, patch: op.patch }))
    this.persisted = items.length
      ? this.small.set(OUTBOX_KEY, JSON.stringify(items))
      : (this.small.remove(OUTBOX_KEY), true)
  }

  /** サーバーが確定した内容に変更が含まれていたら、送信待ちから外す */
  private settle(path: string, data: Json | undefined): void {
    const op = this.outbox.get(path)
    if (!op || op.sending) return
    const present =
      path === 'notes'
        ? noteChangesPresent(data, op.patch) || (op.sentVer === op.ver && satisfied(data, op.patch))
        : satisfied(data, op.patch)
    if (present) {
      this.outbox.delete(path)
      this.persist()
    }
  }

  /** 送信待ちを保存先へ送る */
  flush(): void {
    const store = this.store
    if (!store || this.storeState === 'error') return
    for (const op of this.outbox.values()) {
      if (op.sending || op.dead || op.sentVer === op.ver) continue
      op.sending = true
      const ver = op.ver
      store.merge(op.path, clone(op.patch)).then(
        () => {
          op.sending = false
          op.sentVer = ver
          op.tries = 0
          if (this.outbox.get(op.path) !== op) return
          if (op.ver !== ver) {
            this.flush()
            return
          }
          if (this.isWatched(op.path)) {
            // 監視中の文書は、確定した読み取りに反映が見えた時点で外す
            const col = op.path.slice(0, op.path.lastIndexOf('/'))
            const data = this.confirmed.has(op.path)
              ? this.docs.get(op.path)
              : this.confirmed.has(col)
                ? this.cols.get(col)?.get(op.path.slice(col.length + 1))
                : undefined
            this.settle(op.path, data)
          } else {
            this.applyLocal(op.path, op.patch)
            this.outbox.delete(op.path)
            this.persist()
          }
          this.recompute()
        },
        (e: unknown) => {
          op.sending = false
          const code = errorCode(e)
          if (isPermanent(code)) {
            op.dead = code === 'quota_exceeded' ? '保存容量の上限に達しました' : `保存を拒否されました（${code}）`
          } else {
            op.tries += 1
            this.scheduleRetry(Math.min(60_000, 2000 * 2 ** op.tries))
          }
          this.recompute()
        },
      )
    }
    this.recompute()
  }

  /** 保存できなかった変更をもう一度送る */
  retryDead(): void {
    for (const op of this.outbox.values()) delete op.dead
    this.flush()
  }

  private scheduleRetry(ms: number): void {
    if (this.retryTimer) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.flush()
    }, ms)
  }

  private applyLocal(path: string, patch: Json): void {
    const slash = path.lastIndexOf('/')
    const col = path.slice(0, slash)
    const map = this.cols.get(col)
    if (path.startsWith('log/') && map) {
      const id = path.slice(slash + 1)
      map.set(id, mergeInto(map.get(id), patch))
    } else if (!path.startsWith('log/')) {
      this.docs.set(path, mergeInto(this.docs.get(path), patch))
    }
  }

  // ───────── 状態の組み立て ─────────

  private merged(path: string): Json {
    const base = this.docs.get(path) ?? {}
    const op = this.outbox.get(path)
    return op ? mergeInto(base, op.patch) : base
  }

  private recompute(): void {
    const profile = { ...DEFAULT_PROFILE, ...(this.merged('profile') as Partial<Profile>) }
    this.profile.value = profile

    const deckItems = this.merged('decks').items
    this.decks.value = (isPlainObject(deckItems) ? (Object.values(deckItems) as MyDeck[]) : [])
      .filter((d) => typeof d?.id === 'string')
      .sort((a, b) => a.createdAt - b.createdAt)

    const typeItems = this.merged('decktypes').items
    this.deckTypes.value = isPlainObject(typeItems) ? (typeItems as Record<string, DeckTypeOverride>) : {}

    const noteItems = this.merged('notes').items
    const notes: Record<string, MatchupNote> = {}
    if (isPlainObject(noteItems)) {
      for (const [id, note] of Object.entries(noteItems)) {
        if (id !== '__proto__' && isMatchupNote(note)) notes[id] = noteRecord(note, note.u)
      }
    }
    this.notes.value = notes

    const byId = new Map<string, Match>()
    const take = (doc: Json | undefined) => {
      if (!isPlainObject(doc?.m)) return
      for (const rec of Object.values(doc.m)) {
        if (!isMatch(rec)) continue
        const current = byId.get(rec.id)
        if (!current || rec.u > current.u) byId.set(rec.id, rec)
      }
    }
    for (const map of this.cols.values()) for (const doc of map.values()) take(doc)
    for (const op of this.outbox.values()) if (op.path.startsWith('log/')) take(op.patch)
    const matches = [...byId.values()].filter((m) => !m.x).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1))
    this.matches.value = matches
    this.rank.value = currentRank(profile, matches, profile.rankRules ?? DEFAULT_RANK_RULES)
    this.loadedSeasons.value = [...this.cols.keys()].map((c) => c.slice(4)).sort()

    let state = this.storeState
    if (state === 'loading') {
      const need = [...WATCHED_DOCS, ...[...this.watching.keys()].filter((k) => k.startsWith('log/'))]
      if (need.every((k) => this.confirmed.has(k))) {
        state = 'ok'
        if (this.loadingTimer) clearTimeout(this.loadingTimer)
        this.slow = false
      } else if (this.slow) state = 'slow'
    }
    const dead = [...this.outbox.values()].filter((op) => op.dead)
    this.sync.value = {
      kind: this.store?.kind ?? 'none',
      state,
      pending: this.outbox.size,
      dead: dead.length,
      deadReason: dead[0]?.dead ?? null,
      persisted: this.persisted,
      message: this.storeMessage,
    }
  }

  // ───────── 変更 ─────────

  private writeMatch(match: Match): void {
    const path = `log/${match.season}/${match.day}~${this.writer}`
    this.enqueue(path, { day: match.day, season: match.season, m: { [match.id]: matchRecord(match) } })
    if (!this.profile.value.seasons?.[match.season]) {
      this.enqueue('profile', { schema: 1, seasons: { [match.season]: true }, u: this.stamp() })
    }
    this.watchSeason(match.season)
  }

  addMatch(input: NewMatch): Match {
    const ts = input.ts ?? this.now()
    const match: Match = {
      id: newId('m', ts),
      ts,
      season: seasonKey(ts),
      day: dayKey(ts),
      mode: input.mode,
      deck: input.deck,
      coin: input.coin,
      turn: input.turn,
      opp: input.opp,
      oppNote: input.oppNote ?? null,
      result: input.result,
      tags: input.tags ?? null,
      note: input.note ?? null,
      lesson: input.lesson ?? null,
      score: input.score ?? null,
      rank: input.mode === 'ranked' ? this.rank.value : null,
      u: this.stamp(),
    }
    this.writeMatch(match)
    return match
  }

  findMatch(id: string): Match | undefined {
    return this.matches.value.find((m) => m.id === id)
  }

  /** 対戦を書き換える。保存先（シーズンと日付）は変えない */
  updateMatch(id: string, changes: Partial<Omit<Match, 'id' | 'season' | 'day' | 'u'>>): void {
    const current = this.findMatch(id)
    if (!current) return
    this.writeMatch({ ...current, ...changes, u: this.stamp() })
  }

  deleteMatch(id: string): Match | undefined {
    const current = this.findMatch(id)
    if (!current) return undefined
    this.writeMatch({ ...current, x: true, u: this.stamp() })
    return current
  }

  /** 削除の取り消し */
  restoreMatch(match: Match): void {
    this.writeMatch({ ...match, x: false, u: this.stamp() })
  }

  patchProfile(changes: Partial<Omit<Profile, 'schema' | 'u'>>): void {
    this.enqueue('profile', stripUndefined({ schema: 1, ...changes, u: this.stamp() }))
  }

  /** ランク状態を手で設定する */
  setRank(rank: RankState | null): void {
    this.patchProfile({ rank, rankAt: this.now() })
  }

  saveDeck(deck: Omit<MyDeck, 'u'>): void {
    if (deck.list != null && !validDeckList(deck.list)) throw new Error('デッキリストの枚数か行数が不正です')
    const record = stripUndefined({
      ...deck,
      type: deck.type ?? null,
      note: deck.note ?? null,
      archived: deck.archived === true,
      u: this.stamp(),
    })
    this.enqueue('decks', { items: { [deck.id]: record } })
  }

  saveDeckType(id: string, override: Omit<DeckTypeOverride, 'u'>): void {
    const current = this.deckTypes.value[id]
    const record = stripUndefined({
      name: null,
      kana: null,
      aliases: null,
      hidden: false,
      pinned: false,
      custom: false,
      ...current,
      ...override,
      u: this.stamp(),
    })
    this.enqueue('decktypes', { items: { [id]: record } })
  }

  /** 編集された欄だけを送る。未読の欄や別の端末の同時編集を上書きしない。 */
  saveNote(deckTypeId: string, changes: Omit<MatchupNote, 'u'>): void {
    const current = this.notes.value[deckTypeId]
    const patch: Omit<MatchupNote, 'u'> = {}
    for (const field of NOTE_FIELDS) {
      const value = changes[field]
      if (value !== undefined && (value || null) !== (current?.[field] || null)) patch[field] = value || null
    }
    if (Object.keys(patch).length === 0) return
    this.enqueue('notes', { items: { [deckTypeId]: { ...patch, u: this.stamp(current?.u) } } })
  }

  // ───────── 書き出しと読み込み ─────────

  async exportData(): Promise<ExportFile> {
    await this.loadAllSeasons()
    return {
      app: 'md-senseki-note',
      schema: 1,
      exportedAt: this.now(),
      profile: this.profile.value,
      decks: this.decks.value,
      deckTypes: this.deckTypes.value,
      notes: this.notes.value,
      matches: this.matches.value,
    }
  }

  /** 書き出しファイルを取り込む。id で突き合わせ、更新時刻が新しい方を残す。取り込んだ件数を返す */
  async importData(raw: unknown): Promise<{ matches: number; decks: number; deckTypes: number; notes: number }> {
    if (!isPlainObject(raw) || raw.app !== 'md-senseki-note' || raw.schema !== 1) {
      throw new Error('このアプリの書き出しファイルではありません')
    }
    if (Array.isArray(raw.decks) && raw.decks.some((d) => d?.list != null && !validDeckList(d.list))) {
      throw new Error('デッキリストを確認してください。枚数は正の整数で、1 デッキ 100 行までです')
    }
    const incoming = (Array.isArray(raw.matches) ? raw.matches : []).filter(isMatch)
    const seasons = new Set(incoming.map((m) => m.season))
    for (const season of seasons) await this.loadSeason(season)

    // 設定は、まだ何も設定していない場合か、ファイルの方が新しい場合に取り込む
    if (isPlainObject(raw.profile) && Number(raw.profile.u ?? 0) > this.profile.value.u) {
      const { seasons: _seasons, ...rest } = raw.profile
      this.enqueue('profile', stripUndefined({ ...rest, schema: 1 }))
    }
    const count = { matches: 0, decks: 0, deckTypes: 0, notes: 0 }
    const existing = new Map(this.matches.value.map((m) => [m.id, m]))
    for (const m of incoming) {
      const current = existing.get(m.id)
      if (m.x || (current && current.u >= m.u)) continue
      this.writeMatch(m)
      count.matches += 1
    }
    const decks = new Map(this.decks.value.map((d) => [d.id, d]))
    for (const d of Array.isArray(raw.decks) ? (raw.decks as MyDeck[]) : []) {
      if (typeof d?.id !== 'string' || typeof d.name !== 'string') continue
      const current = decks.get(d.id)
      if (current && current.u >= (d.u ?? 0)) continue
      this.enqueue('decks', { items: { [d.id]: stripUndefined({ ...d }) } })
      count.decks += 1
    }
    if (isPlainObject(raw.deckTypes)) {
      for (const [id, value] of Object.entries(raw.deckTypes)) {
        if (!isPlainObject(value)) continue
        const current = this.deckTypes.value[id]
        if (current && current.u >= Number(value.u ?? 0)) continue
        this.enqueue('decktypes', { items: { [id]: stripUndefined({ ...value }) } })
        count.deckTypes += 1
      }
    }
    if (isPlainObject(raw.notes)) {
      const items: Json = {}
      for (const [id, note] of Object.entries(raw.notes)) {
        if (id === '__proto__' || !isMatchupNote(note)) continue
        const current = this.notes.value[id]
        if (current && current.u >= note.u) continue
        items[id] = noteRecord(note, note.u)
        count.notes += 1
      }
      if (count.notes > 0) this.enqueue('notes', { items })
    }
    return count
  }

  // ───────── 接続診断 ─────────

  /** 書いて読み直す往復テスト。利用者の操作でだけ実行する */
  async roundTrip(): Promise<{ ok: boolean; detail: string }> {
    const store = this.store
    if (!store) return { ok: false, detail: '保存先に接続していません' }
    const value = this.stamp()
    try {
      await store.merge('diag', { t: value, by: this.writer })
      const snap = await store.getDoc('diag')
      const ok = snap.data?.t === value
      return {
        ok,
        detail: ok
          ? `書き込みと読み直しに成功しました${snap.fromCache ? '（サーバー未確定）' : ''}`
          : '読み直した値が一致しません',
      }
    } catch (e) {
      return { ok: false, detail: `失敗しました（${errorCode(e)}）` }
    }
  }
}
