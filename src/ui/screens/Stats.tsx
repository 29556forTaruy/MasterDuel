import { useSignal } from '@preact/signals'
import { useEffect } from 'preact/hooks'
import { formatTime, seasonKey, shiftSeason } from '../../domain/season'
import { MODE_LABEL, SCORE_LABEL, SCORE_MODES } from '../../domain/types'
import { applyFilter, DEFAULT_FILTER, type Filter, PERIOD_LABEL, type Period } from '../../stats/filter'
import { type MatchupRow, matchupTable } from '../../stats/matchup'
import { environment } from '../../stats/meta'
import { coinDeltaTable, type ScorePoint, scoreSeries, scoreStats } from '../../stats/rating'
import { summarize } from '../../stats/summary'
import { trend } from '../../stats/trend'
import { turnStats } from '../../stats/turn'
import { decisive, gamesForHalfWidth, winRate } from '../../stats/winrate'
import { activeDecks, MODES, oppName, pct, repo } from '../app'
import { LineChart } from '../charts/LineChart'
import { AiEntry } from '../components/AiEntry'
import { RateBar, range, record } from '../components/RateBar'
import { ConditionCard, DeckComparison } from './DeepStats'

const signed = (v: number | null, digits = 0): string =>
  v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}`

function Tile(props: { label: string; value: string; sub?: string; dim?: boolean }) {
  return (
    <div class={props.dim ? 'tile tile-dim' : 'tile'}>
      <span class="tile-label">{props.label}</span>
      <span class="tile-value">{props.value}</span>
      {props.sub && <span class="tile-sub">{props.sub}</span>}
    </div>
  )
}

type SortKey = 'n' | 'loss' | 'wr'

function MatchupTable(props: { rows: MatchupRow[] }) {
  const sort = useSignal<SortKey>('n')
  const rows = [...props.rows].sort((a, b) => {
    if (sort.value === 'loss') return (b.lossShare ?? 0) - (a.lossShare ?? 0)
    if (sort.value === 'wr') return (a.shrunk ?? 1) - (b.shrunk ?? 1)
    return b.n - a.n
  })
  const maxLoss = Math.max(...rows.map((r) => r.lossShare ?? 0), 0.0001)
  return (
    <>
      <div class="row row-wrap">
        <label class="field">
          <span class="field-label">並び順</span>
          <select
            class="input"
            value={sort.value}
            onChange={(e) => {
              sort.value = e.currentTarget.value as SortKey
            }}
          >
            <option value="n">よく当たる順</option>
            <option value="loss">負けを生んでいる順</option>
            <option value="wr">苦手な順（補正後）</option>
          </select>
        </label>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">相手デッキ</th>
              <th scope="col" class="num">
                数
              </th>
              <th scope="col" class="num">
                遭遇率
              </th>
              <th scope="col">勝率（95% 区間）</th>
              <th scope="col" class="num">
                先攻
              </th>
              <th scope="col" class="num">
                後攻
              </th>
              <th scope="col">損失寄与</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.opp ?? '?'} class={r.n < 10 ? 'row-thin' : ''}>
                <th scope="row">{oppName(r.opp)}</th>
                <td class="num">{r.n}</td>
                <td class="num">{pct(r.share, 0)}</td>
                <td title={`${record(r.all)}　95% 区間 ${range(r.ci)}`}>
                  <RateBar rate={r.wr} ci={r.ci} n={decisive(r.all)} />
                </td>
                <td class="num" title={record(r.first)}>
                  {pct(winRate(r.first), 0)}
                </td>
                <td class="num" title={record(r.second)}>
                  {pct(winRate(r.second), 0)}
                </td>
                <td title="遭遇率 ×（1 − 補正後の勝率）">
                  <span class="lossbar">
                    <span class="lossbar-fill" style={{ width: `${((r.lossShare ?? 0) / maxLoss) * 100}%` }} />
                    <span class="lossbar-text">{pct(r.lossShare, 1)}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="hint">
        薄い行は 10
        戦未満で、勝率はまだ当てになりません。損失寄与は「その対面が全体の負けをどれだけ生んでいるか」で、大きい対面から対策すると勝率が上がりやすくなります。
      </p>
    </>
  )
}

function EnvironmentView(props: { matches: Parameters<typeof environment>[0]; now: number }) {
  const env = environment(props.matches, props.now)
  const top = env.rows.slice(0, 8)
  const restN = env.rows.slice(8).reduce((sum, r) => sum + r.n, 0)
  const max = Math.max(...top.map((r) => r.share), restN / Math.max(env.n, 1), 0.0001)
  const hasTrend = top.some((r) => r.diff !== null)
  return (
    <>
      <ul class="bars">
        {top.map((r) => (
          <li key={r.opp ?? '?'} title={`${r.n} 戦　95% 区間 ${range(r.ci)}`}>
            <span class="bars-name">{oppName(r.opp)}</span>
            <span class="bars-track">
              <span class="bars-fill" style={{ width: `${(r.share / max) * 100}%` }} />
            </span>
            <span class="bars-value">{pct(r.share, 0)}</span>
            {hasTrend && (
              <span class="bars-diff">
                {r.diff === null ? '' : `${r.diff > 0.005 ? '▲' : r.diff < -0.005 ? '▼' : ''}${signed(r.diff * 100)}pt`}
              </span>
            )}
          </li>
        ))}
        {restN > 0 && (
          <li>
            <span class="bars-name">その他</span>
            <span class="bars-track">
              <span class="bars-fill bars-fill-other" style={{ width: `${(restN / env.n / max) * 100}%` }} />
            </span>
            <span class="bars-value">{pct(restN / env.n, 0)}</span>
            {hasTrend && <span class="bars-diff" />}
          </li>
        )}
      </ul>
      <p class="hint">
        {hasTrend
          ? `右端は直近 7 日（${env.recentN} 戦）とそれ以前（${env.beforeN} 戦）の比率の差です。`
          : '直近 7 日とそれ以前の両方が 10 戦以上になると、増減を表示します。'}
      </p>
    </>
  )
}

function ScoreView({ points, mode }: { points: readonly ScorePoint[]; mode: 'rating' | 'dc2' }) {
  const label = SCORE_LABEL[mode] ?? ''
  if (points.length === 0) return null
  const stats = scoreStats(points)
  const cells = coinDeltaTable(points)
  const digits = mode === 'rating' ? 2 : 0
  return (
    <section class="card">
      <h2 class="card-title">
        {MODE_LABEL[mode]}の{label}
      </h2>
      <div class="tiles">
        <Tile
          label="現在"
          value={stats.current?.toFixed(digits) ?? '—'}
          sub={`最高 ${stats.peak?.toFixed(digits) ?? '—'}`}
        />
        <Tile label="勝ちの平均増分" value={signed(stats.gainAvg, digits)} sub={`${stats.gainN} 戦`} />
        <Tile
          label="負けの平均減分"
          value={stats.lossAvg === null ? '—' : `−${stats.lossAvg.toFixed(digits)}`}
          sub={`${stats.lossN} 戦`}
        />
        <Tile
          label="損益分岐の勝率"
          value={pct(stats.breakEven)}
          sub={stats.expected === null ? undefined : `1 戦あたり ${signed(stats.expected, digits)}`}
        />
      </div>
      {stats.breakEven !== null && stats.wr !== null && (
        <p class="hint">
          勝率がこの値を上回っていれば、続けるほど{label}は増える見込みです（現在の勝率 {pct(stats.wr)}）。
        </p>
      )}
      <LineChart
        title={label}
        series={2}
        points={points.map((p, i) => ({ y: p.score, label: `${i + 1} 戦目　${formatTime(p.ts)}` }))}
        format={(v) => v.toFixed(0)}
        reference={mode === 'rating' ? 1500 : undefined}
      />
      {mode === 'dc2' && cells.some((c) => c.n > 0) && (
        <div class="table-wrap">
          <table class="table">
            <caption>コイントスと勝敗ごとの平均 DP 増減</caption>
            <thead>
              <tr>
                <th scope="col">コイン</th>
                <th scope="col" class="num">
                  勝ち
                </th>
                <th scope="col" class="num">
                  負け
                </th>
              </tr>
            </thead>
            <tbody>
              {(['heads', 'tails'] as const).map((coin) => (
                <tr key={coin}>
                  <th scope="row">{coin === 'heads' ? '表' : '裏'}</th>
                  {(['win', 'loss'] as const).map((result) => {
                    const cell = cells.find((c) => c.coin === coin && c.result === result)
                    return (
                      <td class="num" key={result}>
                        {signed(cell?.avg ?? null)}（{cell?.n ?? 0} 戦）
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function StatsScreen() {
  const filter = useSignal<Filter>(DEFAULT_FILTER)
  const f = filter.value
  const now = Date.now()

  useEffect(() => {
    if (f.period === 'all' || f.period === 'last100' || f.period === 'last50') void repo.loadAllSeasons()
    if (f.period === 'prevSeason') void repo.loadSeason(shiftSeason(seasonKey(Date.now()), -1))
  }, [f.period, repo.sync.value.state])

  const history = repo.matches.value
  const matches = applyFilter(history, f, now)
  const selectedIds = new Set(matches.map((m) => m.id))
  const s = summarize(matches)
  const comparisonMatches = f.deck === 'all' ? matches : applyFilter(repo.matches.value, { ...f, deck: 'all' }, now)
  const turn = turnStats(s)
  const table = matchupTable(matches)
  const points = trend(matches)
  const rolling = points.filter((p) => p.rolling !== null)
  const need = s.wr === null ? null : gamesForHalfWidth(s.wr, 0.05)
  const coinN = s.heads + s.tails
  const set = (changes: Partial<Filter>) => {
    filter.value = { ...f, ...changes }
  }

  return (
    <div class="screen">
      <section class="card">
        <div class="row row-wrap">
          <label class="field grow">
            <span class="field-label">期間</span>
            <select class="input" value={f.period} onChange={(e) => set({ period: e.currentTarget.value as Period })}>
              {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
                <option key={p} value={p}>
                  {PERIOD_LABEL[p]}
                </option>
              ))}
            </select>
          </label>
          <label class="field grow">
            <span class="field-label">モード</span>
            <select
              class="input"
              value={f.mode}
              onChange={(e) => set({ mode: e.currentTarget.value as Filter['mode'] })}
            >
              <option value="all">すべて</option>
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label class="field grow">
            <span class="field-label">使用デッキ</span>
            <select class="input" value={f.deck} onChange={(e) => set({ deck: e.currentTarget.value })}>
              <option value="all">すべて</option>
              {activeDecks.value.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {s.n === 0 ? (
        <section class="card">
          <p class="hint">この条件に当てはまる対戦はまだありません。</p>
        </section>
      ) : (
        <>
          <section class="card">
            <div class="tiles">
              <Tile
                label="勝率"
                value={pct(s.wr)}
                sub={`${record(s.total)}　95% 区間 ${range(s.ci)}`}
                dim={decisive(s.total) < 10}
              />
              <Tile
                label="先攻の勝率"
                value={pct(winRate(s.first))}
                sub={record(s.first)}
                dim={decisive(s.first) < 10}
              />
              <Tile
                label="後攻の勝率"
                value={pct(winRate(s.second))}
                sub={record(s.second)}
                dim={decisive(s.second) < 10}
              />
              <Tile
                label="先後標準化勝率"
                value={pct(turn.standardized)}
                sub={`先攻 ${decisive(s.first)} 戦・後攻 ${decisive(s.second)} 戦　${turn.contribution === null ? '先攻・後攻それぞれの勝敗が必要です' : `コイン運の影響 ${signed(turn.contribution * 100, 1)} ポイント`}`}
                dim={decisive(s.first) < 10 || decisive(s.second) < 10}
              />
              <Tile
                label="コインが表の割合"
                value={coinN ? pct(s.heads / coinN) : '—'}
                sub={coinN ? `表 ${s.heads}・裏 ${s.tails}（${coinN} 戦）` : undefined}
                dim={coinN < 10}
              />
              <Tile
                label="先攻になった割合"
                value={s.turnKnown ? pct(s.firstCount / s.turnKnown) : '—'}
                sub={s.turnKnown ? `${s.firstCount} / ${s.turnKnown} 戦` : undefined}
              />
              <Tile
                label="連勝・連敗"
                value={s.streak.kind ? `${s.streak.n} ${s.streak.kind === 'win' ? '連勝中' : '連敗中'}` : '—'}
                sub={`最長 ${s.bestWinStreak} 連勝・${s.worstLossStreak} 連敗`}
              />
            </div>
            {turn.coinP !== null && (
              <p class="hint">
                コインの表裏の偏りは
                {turn.coinP >= 0.05
                  ? '偶然の範囲です。'
                  : `大きめです（${turn.coinP < 0.001 ? 'p < 0.001' : `p = ${turn.coinP.toFixed(3)}`}）。`}
              </p>
            )}
            {need !== null && (
              <p class="hint">
                勝率の区間は対戦数が増えるほど狭くなります。±5 ポイントの精度で知るには約 {need} 戦が必要です（現在{' '}
                {decisive(s.total)} 戦）。
              </p>
            )}
          </section>

          <section class="card">
            <h2 class="card-title">相手デッキ別の成績</h2>
            <MatchupTable rows={table.rows} />
          </section>

          <section class="card">
            <h2 class="card-title">環境分布（当たった相手の割合）</h2>
            <EnvironmentView matches={matches} now={now} />
          </section>

          <section class="card">
            <h2 class="card-title">推移</h2>
            <LineChart
              title="勝ち越し数（勝ち − 負け）"
              points={points.map((p) => ({ y: p.net, label: `${p.i} 戦目　${formatTime(p.ts)}` }))}
              format={(v) => signed(v)}
              reference={0}
            />
            {rolling.length >= 2 ? (
              <LineChart
                title="直近 20 戦の勝率"
                points={rolling.map((p) => ({ y: p.rolling ?? 0, label: `${p.i} 戦目　${formatTime(p.ts)}` }))}
                format={(v) => `${Math.round(v * 100)}%`}
                reference={0.5}
                domain={[0, 1]}
              />
            ) : (
              <p class="hint">直近 20 戦の勝率は、勝敗のついた対戦が 21 戦を超えると表示します。</p>
            )}
          </section>

          {SCORE_MODES.map(
            (mode) =>
              (f.mode === 'all' || f.mode === mode) && (
                <ScoreView
                  key={mode}
                  points={scoreSeries(history, mode, selectedIds)}
                  mode={mode as 'rating' | 'dc2'}
                />
              ),
          )}
        </>
      )}
      <ConditionCard matches={matches} />
      <AiEntry kind="reflection" />
      <DeckComparison matches={comparisonMatches} />
    </div>
  )
}
