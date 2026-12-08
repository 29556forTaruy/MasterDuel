import type { TagDef } from '../domain/types'

/** 勝因・敗因タグの初期値 */
export const DEFAULT_TAGS: Record<string, TagDef> = {
  brick: { label: '事故', kind: 'loss' },
  handtrap: { label: '手札誘発を受けた', kind: 'loss' },
  'no-interaction': { label: '誘発を引けず', kind: 'loss' },
  boardbreak: { label: '盤面を越えられず', kind: 'loss' },
  misplay: { label: 'プレイミス', kind: 'loss' },
  'unknown-deck': { label: '知識不足', kind: 'loss' },
  timeout: { label: '時間切れ', kind: 'loss' },
  resource: { label: 'リソース負け', kind: 'loss' },
  'hit-handtrap': { label: '誘発が刺さった', kind: 'win' },
  'full-combo': { label: '展開が通った', kind: 'win' },
  'opp-brick': { label: '相手の事故', kind: 'win' },
  surrender: { label: '相手の即サレ', kind: 'win' },
  comeback: { label: '捲り成功', kind: 'win' },
}
