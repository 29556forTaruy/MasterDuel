/** 対戦モード */
export type Mode = 'ranked' | 'rating' | 'dc1' | 'dc2' | 'event' | 'casual'
/** コイントス。heads = 表（順番の選択権あり）、tails = 裏 */
export type Coin = 'heads' | 'tails'
export type Turn = 'first' | 'second'
export type Result = 'win' | 'loss' | 'draw'

export type RankName = 'rookie' | 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'master'

/** ランク戦の現在位置。ゲーム画面の「あと N 勝で昇格」に対応する */
export interface RankState {
  rank: RankName
  /** Tier。5 が最下位、1 が最上位（ルーキーは 2 と 1） */
  tier: number
  /** あと何勝で昇格するか */
  left: number
  /** 「あと最大」の状態で続いている負けの数 */
  lossRun: number
}

/** 1 回の対戦 */
export interface Match {
  id: string
  /** 記録時刻（エポックミリ秒） */
  ts: number
  /** シーズン（YYYY-MM） */
  season: string
  /** 保存先の日付（YYYY-MM-DD、日本時間） */
  day: string
  mode: Mode
  /** 自分のデッキ id */
  deck: string | null
  coin: Coin | null
  turn: Turn | null
  /** 相手デッキ種別 id。null は不明 */
  opp: string | null
  /** 相手デッキの補足（型や混ぜ物） */
  oppNote?: string | null
  result: Result
  tags?: string[] | null
  note?: string | null
  /** 反省。同じ対面になった時に表示する */
  lesson?: string | null
  /** 対戦後のレートまたは DP */
  score?: number | null
  /** 対戦前のランク状態（ランク戦のみ） */
  rank?: RankState | null
  /** 更新時刻 */
  u: number
  /** 削除印 */
  x?: boolean
}

export interface DeckCard {
  name: string
  n: number
}

export interface MyDeck {
  list?: DeckCard[] | null
  id: string
  name: string
  /** 対応する相手デッキ種別 id（任意） */
  type?: string | null
  note?: string | null
  archived?: boolean
  createdAt: number
  u: number
}

/** 相手デッキ種別（初期一覧の 1 件） */
export interface DeckType {
  id: string
  name: string
  /** 読み（ひらがな） */
  kana: string
  aliases?: string[]
  en?: string
}

/** 相手デッキ種別に対する利用者の調整。custom が true なら利用者が追加した種別 */
export interface DeckTypeOverride {
  name?: string | null
  kana?: string | null
  aliases?: string[] | null
  hidden?: boolean
  pinned?: boolean
  custom?: boolean
  u: number
}

export type TagKind = 'loss' | 'win' | 'both'
export interface TagDef {
  label: string
  kind: TagKind
  hidden?: boolean
}

export interface RankRule {
  rank: RankName
  label: string
  tiers: number
  /** 昇格に必要な勝ち越し数 */
  wins: number
  /** 負けると「あと N 勝」が 1 増えるか */
  lossAddsBack: boolean
  /** Tier の降格があるか */
  demote: boolean
}

export interface RankRules {
  /** いつ時点の情報か */
  asOf: string
  /** 「あと最大」の状態で何連敗すると降格するか */
  demoteAfterLosses: number
  ranks: RankRule[]
}

export interface Profile {
  schema: 1
  activeDeck: string | null
  mode: Mode
  /** コインが表の時に選ぶ順番 */
  headsTurn: Turn
  /** 手動で設定したランク状態と、その時刻。これより新しいランク戦の記録があれば、そちらから求める */
  rank: RankState | null
  rankAt?: number | null
  rankRules?: RankRules | null
  tags?: Record<string, TagDef> | null
  /** 記録があるシーズン */
  seasons?: Record<string, boolean> | null
  u: number
}

/** 対面メモ（第 2 段階） */
export interface MatchupNote {
  stop?: string | null
  first?: string | null
  second?: string | null
  caution?: string | null
  free?: string | null
  u: number
}

export const MODE_LABEL: Record<Mode, string> = {
  ranked: 'ランク戦',
  rating: 'レート戦',
  dc1: 'DC 1st',
  dc2: 'DC 2nd',
  event: 'イベント',
  casual: 'フリー',
}

/** レートや DP を記録するモード */
export const SCORE_MODES: readonly Mode[] = ['rating', 'dc2']
export const SCORE_LABEL: Partial<Record<Mode, string>> = { rating: 'レート', dc2: 'DP' }
