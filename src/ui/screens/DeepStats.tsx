import { useSignal } from '@preact/signals'
import type { Match } from '../../domain/types'
import { strongerProbability } from '../../stats/compare'
import { deckEstimates } from '../../stats/expected'
import { type TiltRow, tiltStats } from '../../stats/tilt'
import { decisive, emptyTally, gamesToCompare, wilsonOf, winRate } from '../../stats/winrate'
import { activeDecks, deckName, pct } from '../app'
import { RateBar, record } from '../components/RateBar'

function ConditionTable(props: { title: string; rows: TiltRow[] }) {
  return (
    <div class="table-wrap">
      <table class="table">
        <caption>{props.title}</caption>
        <thead>
          <tr>
            <th scope="col">区分</th>
            <th scope="col">戦績</th>
            <th scope="col">勝率（95% 区間）</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map(({ label, tally, ci }) => (
            <tr key={label} class={decisive(tally) < 10 ? 'row-thin' : ''}>
              <th scope="row">{label}</th>
              <td>{record(tally)}</td>
              <td>
                <RateBar rate={winRate(tally)} ci={ci} n={decisive(tally)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ConditionCard({ matches }: { matches: readonly Match[] }) {
  const groups = matches.length >= 30 ? tiltStats(matches) : null
  return (
    <section class="card">
      <h2 class="card-title">調子</h2>
      {groups ? (
        <>
          <ConditionTable title="直前の連敗数別" rows={groups.losses} />
          <ConditionTable title="セッション内の試合番号別" rows={groups.position} />
          <ConditionTable title="時間帯別（日本時間）" rows={groups.hours} />
        </>
      ) : (
        <p class="hint">30 戦を超えると表示します。</p>
      )}
    </section>
  )
}

export function DeckComparison({ matches }: { matches: readonly Match[] }) {
  const selection = useSignal<[string, string]>(['', ''])
  const estimates = new Map(deckEstimates(matches).map((row) => [row.deck, row]))
  const ids = [...new Set([...estimates.keys(), ...activeDecks.value.map((d) => d.id)])]
  if (ids.length < 2) return null
  const rows = ids.map((deck) => estimates.get(deck) ?? { deck, tally: emptyTally(), expected: null })
  const a = rows.find((row) => row.deck === selection.value[0]) ?? rows[0]
  const b =
    rows.find((row) => row.deck !== a?.deck && row.deck === selection.value[1]) ??
    rows.find((row) => row.deck !== a?.deck)
  if (!a || !b) return null
  const rateA = winRate(a.tally)
  const rateB = winRate(b.tally)
  const needed = rateA === null || rateB === null ? null : gamesToCompare(rateA, rateB)
  return (
    <section class="card">
      <h2 class="card-title">デッキ比較</h2>
      <p class="hint">選んだ期間とモードで、すべての使用デッキを比較します。</p>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">デッキ</th>
              <th scope="col">戦績</th>
              <th scope="col">勝率（95% 区間）</th>
              <th scope="col">今の環境での期待勝率</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.deck} class={decisive(row.tally) < 10 ? 'row-thin' : ''}>
                <th scope="row">{deckName(row.deck)}</th>
                <td>{record(row.tally)}</td>
                <td>
                  <RateBar rate={winRate(row.tally)} ci={wilsonOf(row.tally)} n={decisive(row.tally)} />
                </td>
                <td class="num">{pct(row.expected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="row row-wrap">
        {[a, b].map((row, i) => (
          <label key={i === 0 ? 'a' : 'b'} class="field grow">
            <span class="field-label">{i === 0 ? '比較するデッキ A' : '比較するデッキ B'}</span>
            <select
              class="input"
              value={row.deck}
              onChange={(e) => {
                const chosen = e.currentTarget.value
                selection.value =
                  i === 0
                    ? [chosen, chosen === b.deck ? a.deck : b.deck]
                    : [chosen === a.deck ? b.deck : a.deck, chosen]
              }}
            >
              {rows.map((r) => (
                <option key={r.deck} value={r.deck}>
                  {deckName(r.deck)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {needed === null ? (
        <p class="hint">両方のデッキで勝敗を記録すると比較できます。</p>
      ) : (
        <div class="panel" aria-live="polite">
          <p class={Math.min(decisive(a.tally), decisive(b.tally)) < 10 ? 'dim' : ''}>
            {deckName(a.deck)} の方が強い確率　<strong>{pct(strongerProbability(a.tally, b.tally))}</strong>
          </p>
          <p class="hint">
            勝敗のついた対戦は A が {decisive(a.tally)} 戦、B が {decisive(b.tally)} 戦です。
          </p>
          <p class="hint">
            {Number.isFinite(needed) && needed > 0
              ? `この差を見分けるには各約 ${needed.toLocaleString('ja-JP')} 戦が必要です。`
              : needed === 0
                ? '全勝と全敗の比較では、必要な試合数を見積もれません。'
                : '勝率が同じため、見分けるのに必要な試合数は求められません。'}
          </p>
        </div>
      )}
    </section>
  )
}
