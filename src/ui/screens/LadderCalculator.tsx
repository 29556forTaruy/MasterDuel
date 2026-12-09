import { useSignal } from '@preact/signals'
import { useMemo } from 'preact/hooks'
import { buildLadder, forecastLadder } from '../../calc/ladder'
import { initialState, normalize, ruleOf } from '../../domain/rank'
import { seasonKey, seasonRange } from '../../domain/season'
import type { RankName, RankRules, RankState } from '../../domain/types'
import { decisive, tallyOf, wilsonOf, winRate } from '../../stats/winrate'
import { pct, rankRules, repo } from '../app'
import { LineChart } from '../charts/LineChart'

type RankTier = Pick<RankState, 'rank' | 'tier'>

function NumberSelect(props: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  return (
    <label class="field grow">
      <span class="field-label">{props.label}</span>
      <select class="input" value={props.value} onChange={(e) => props.onChange(Number(e.currentTarget.value))}>
        {Array.from({ length: props.max - props.min + 1 }, (_, i) => i + props.min).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

function RankPicker(props: { label: string; value: RankTier; rules: RankRules; onChange: (next: RankTier) => void }) {
  const { value, rules, label } = props
  return (
    <>
      <label class="field grow">
        <span class="field-label">{label}のランク</span>
        <select
          class="input"
          value={value.rank}
          onChange={(e) => {
            const rank = e.currentTarget.value as RankName
            props.onChange({ rank, tier: Math.min(value.tier, ruleOf(rules, rank).tiers) })
          }}
        >
          {rules.ranks.map((r) => (
            <option key={r.rank} value={r.rank}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <NumberSelect
        label={`${label}の Tier`}
        value={value.tier}
        min={1}
        max={ruleOf(rules, value.rank).tiers}
        onChange={(tier) => props.onChange({ ...value, tier })}
      />
    </>
  )
}

const rates = Array.from({ length: 9 }, (_, i) => (45 + i * 2.5) / 100)
const expectedLabel = (games: number | null) => (games === null ? '到達は難しい' : `${games.toFixed(1)} 戦`)

export function LadderCalculator() {
  const startOverride = useSignal<RankState | null>(null)
  const target = useSignal<RankTier>({ rank: 'master', tier: 1 })
  const rateInput = useSignal<string | null>(null)
  const dailyInput = useSignal('5')
  const rules = rankRules.value
  const recordedRank = repo.rank.value
  const start = normalize(startOverride.value ?? recordedRank ?? initialState('gold', 5, rules), rules)
  const rule = ruleOf(rules, start.rank)
  const goal = target.value
  const model = useMemo(
    () => buildLadder(start, goal, rules),
    [start.rank, start.tier, start.left, start.lossRun, goal.rank, goal.tier, rules],
  )

  const now = Date.now()
  const season = seasonKey(now)
  const days = Math.ceil((seasonRange(season).end - now) / 86_400_000)
  const matches = repo.matches.value
  const tally = useMemo(
    () => tallyOf(matches.filter((m) => m.season === season && m.mode === 'ranked')),
    [matches, season],
  )
  const observed = winRate(tally)
  const ci = wilsonOf(tally)
  const defaultP = observed ?? 0.5
  const p = rateInput.value === null ? defaultP : Number(rateInput.value) / 100
  const daily = Number(dailyInput.value)
  const games = days * daily
  const validRate = rateInput.value !== '' && Number.isFinite(p) && p >= 0 && p <= 1
  const validGames = dailyInput.value !== '' && Number.isSafeInteger(daily) && daily >= 0 && games <= 3000

  const table = useMemo(
    () => (validGames ? rates.map((rate) => forecastLadder(model, rate, games)) : []),
    [model, games, validGames],
  )
  const result = useMemo(() => {
    if (!validRate || !validGames) return null
    return table[rates.indexOf(p)] ?? forecastLadder(model, p, games)
  }, [model, table, p, games, validRate, validGames])
  const points = useMemo(() => result?.curve.map((y, i) => ({ y, label: `${i + 1} 戦以内` })) ?? [], [result])

  return (
    <section class="card">
      <h2 class="card-title">到達見通し</h2>
      {!recordedRank && !startOverride.value && <p class="hint">ランクが未設定のため、ゴールド 5 から試算します。</p>}
      <div class="row row-wrap">
        <RankPicker
          label="現在"
          value={start}
          rules={rules}
          onChange={(next) => {
            startOverride.value = initialState(next.rank, next.tier, rules)
          }}
        />
        <NumberSelect
          label="昇格まであと何勝"
          value={start.left}
          min={1}
          max={rule.wins}
          onChange={(left) => {
            startOverride.value = { ...start, left, lossRun: 0 }
          }}
        />
        {rule.demote && start.tier < rule.tiers && start.left === rule.wins && (
          <NumberSelect
            label="あと最大での連敗数"
            value={start.lossRun}
            min={0}
            max={rules.demoteAfterLosses - 1}
            onChange={(lossRun) => {
              startOverride.value = { ...start, lossRun }
            }}
          />
        )}
      </div>
      <div class="row row-wrap">
        <RankPicker
          label="目標"
          value={goal}
          rules={rules}
          onChange={(next) => {
            target.value = next
          }}
        />
      </div>
      <div class="row row-wrap">
        <label class="field grow">
          <span class="field-label">想定勝率（%）</span>
          <input
            class="input"
            type="number"
            min="0"
            max="100"
            step="any"
            value={rateInput.value ?? Number((defaultP * 100).toFixed(2))}
            onInput={(e) => {
              rateInput.value = e.currentTarget.value
            }}
          />
        </label>
        <label class="field grow">
          <span class="field-label">1 日の試合数</span>
          <input
            class="input"
            type="number"
            min="0"
            max={Math.floor(3000 / days)}
            step="1"
            value={dailyInput.value}
            onInput={(e) => {
              dailyInput.value = e.currentTarget.value
            }}
          />
        </label>
      </div>
      <p class={decisive(tally) < 10 ? 'hint dim' : 'hint'}>
        今シーズンのランク戦は {tally.w}勝{tally.l}敗。
        {ci
          ? `勝率は ${pct(observed)}（95% 区間 ${pct(ci.lo, 0)}〜${pct(ci.hi, 0)}）です。`
          : '勝敗の記録がないため、初期値は 50% です。'}
      </p>
      {!validRate && <p class="hint">想定勝率は 0〜100% で入力してください。</p>}
      {!validGames && (
        <p class="hint">1 日の試合数は 0 以上の整数で、残り {days} 日の合計が 3,000 戦以内になるようにしてください。</p>
      )}
      {result && (
        <>
          <div class="tiles">
            <div class="tile">
              <span class="tile-label">{games} 戦以内の到達確率</span>
              <span class="tile-value">{pct(result.probability)}</span>
              <span class="tile-sub">
                残り {days} 日 × 1 日 {daily} 戦
              </span>
            </div>
            <div class="tile">
              <span class="tile-label">到達までの期待試合数</span>
              <span class="tile-value">{expectedLabel(result.expectedGames)}</span>
              <span class="tile-sub">試合数に上限を置かない場合</span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="table">
              <caption>勝率を変えた場合の到達見通し</caption>
              <thead>
                <tr>
                  <th scope="col">想定勝率</th>
                  <th scope="col" class="num">
                    {games} 戦以内の到達確率
                  </th>
                  <th scope="col" class="num">
                    期待試合数
                  </th>
                </tr>
              </thead>
              <tbody>
                {table.map((r, i) => (
                  <tr key={rates[i]}>
                    <th scope="row">{pct(rates[i] ?? null)}</th>
                    <td class="num">{pct(r.probability)}</td>
                    <td class="num">{expectedLabel(r.expectedGames)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {points.length > 0 && (
            <LineChart title="試合数ごとの到達確率" points={points} format={(v) => pct(v, 0)} domain={[0, 1]} />
          )}
        </>
      )}
      <p class="hint">ランクの昇降格ルールは推定です。ゲームと異なる場合は設定画面で修正できます。</p>
    </section>
  )
}
