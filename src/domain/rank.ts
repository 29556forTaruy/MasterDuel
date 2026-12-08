import type { RankName, RankRule, RankRules, RankState, Result } from './types'

/**
 * ランク戦のルール初期値。
 * 2026-12 時点の攻略サイト情報（検索結果の要約）に基づく。資料間で食い違いがあるため、
 * 設定画面から修正できるようにしてある。ゲーム内表示と違う場合はそちらが正しい。
 */
export const DEFAULT_RANK_RULES: RankRules = {
  asOf: '2026-12-08',
  demoteAfterLosses: 3,
  ranks: [
    { rank: 'rookie', label: 'ルーキー', tiers: 2, wins: 2, lossAddsBack: false, demote: false },
    { rank: 'bronze', label: 'ブロンズ', tiers: 5, wins: 3, lossAddsBack: false, demote: false },
    { rank: 'silver', label: 'シルバー', tiers: 5, wins: 3, lossAddsBack: true, demote: false },
    { rank: 'gold', label: 'ゴールド', tiers: 5, wins: 4, lossAddsBack: true, demote: false },
    { rank: 'platinum', label: 'プラチナ', tiers: 5, wins: 4, lossAddsBack: true, demote: true },
    { rank: 'diamond', label: 'ダイヤ', tiers: 5, wins: 4, lossAddsBack: true, demote: true },
    { rank: 'master', label: 'マスター', tiers: 5, wins: 5, lossAddsBack: true, demote: true },
  ],
}

export const RANK_ORDER: readonly RankName[] = ['rookie', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'master']

export function ruleOf(rules: RankRules, rank: RankName): RankRule {
  const rule = rules.ranks.find((r) => r.rank === rank)
  if (!rule) throw new Error(`ランクのルールがありません: ${rank}`)
  return rule
}

/** 最上位（マスター Tier1）か。到達後は降格せず、レート戦が解放される */
export function isTop(state: RankState): boolean {
  return state.rank === 'master' && state.tier === 1
}

export function rankLabel(state: RankState, rules: RankRules = DEFAULT_RANK_RULES): string {
  return `${ruleOf(rules, state.rank).label} ${state.tier}`
}

/** ランクとTier を 0 始まりの通し番号にする（大きいほど上位） */
export function ladderIndex(state: Pick<RankState, 'rank' | 'tier'>, rules: RankRules): number {
  let index = 0
  for (const rule of rules.ranks) {
    if (rule.rank === state.rank) return index + (rule.tiers - state.tier)
    index += rule.tiers
  }
  throw new Error(`ランクのルールがありません: ${state.rank}`)
}

export function initialState(rank: RankName, tier: number, rules: RankRules): RankState {
  return { rank, tier, left: ruleOf(rules, rank).wins, lossRun: 0 }
}

/** 値をルールの範囲に収める（利用者が手で直した値やルール変更後の値を整える） */
export function normalize(state: RankState, rules: RankRules): RankState {
  const rule = ruleOf(rules, state.rank)
  const tier = Math.min(Math.max(Math.round(state.tier), 1), rule.tiers)
  const left = Math.min(Math.max(Math.round(state.left), 1), rule.wins)
  const lossRun = Math.min(Math.max(Math.round(state.lossRun), 0), rules.demoteAfterLosses - 1)
  return { rank: state.rank, tier, left, lossRun: left === rule.wins ? lossRun : 0 }
}

export type RankEvent = 'none' | 'promote' | 'demote'

/** 1 戦の結果をランク状態に反映する */
export function applyResult(state: RankState, result: Result, rules: RankRules): { next: RankState; event: RankEvent } {
  if (result === 'draw' || isTop(state)) return { next: state, event: 'none' }
  const rule = ruleOf(rules, state.rank)

  if (result === 'win') {
    if (state.left > 1) {
      return { next: { ...state, left: state.left - 1, lossRun: 0 }, event: 'none' }
    }
    if (state.tier > 1) {
      return {
        next: { rank: state.rank, tier: state.tier - 1, left: rule.wins, lossRun: 0 },
        event: 'promote',
      }
    }
    const nextRank = RANK_ORDER[RANK_ORDER.indexOf(state.rank) + 1]
    if (!nextRank) return { next: state, event: 'none' }
    const nextRule = ruleOf(rules, nextRank)
    return {
      next: { rank: nextRank, tier: nextRule.tiers, left: nextRule.wins, lossRun: 0 },
      event: 'promote',
    }
  }

  // 負け
  if (!rule.lossAddsBack) return { next: { ...state, lossRun: 0 }, event: 'none' }
  if (state.left < rule.wins) {
    return { next: { ...state, left: state.left + 1, lossRun: 0 }, event: 'none' }
  }
  const run = state.lossRun + 1
  const canDemote = rule.demote && state.tier < rule.tiers
  if (canDemote && run >= rules.demoteAfterLosses) {
    return {
      next: { rank: state.rank, tier: state.tier + 1, left: rule.wins, lossRun: 0 },
      event: 'demote',
    }
  }
  return {
    next: { ...state, lossRun: Math.min(run, rules.demoteAfterLosses - 1) },
    event: 'none',
  }
}
