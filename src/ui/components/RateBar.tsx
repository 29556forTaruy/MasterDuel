import type { Interval, Tally } from '../../stats/winrate'
import { pct } from '../app'

export const record = (t: Tally): string => `${t.w}勝${t.l}敗${t.d ? `${t.d}分` : ''}`
export const range = (ci: Interval | null): string =>
  ci ? `${(ci.lo * 100).toFixed(0)}〜${(ci.hi * 100).toFixed(0)}%` : '—'

/** 勝率と 95% 区間を横棒で示す */
export function RateBar(props: { rate: number | null; ci: Interval | null; n: number }) {
  if (props.rate === null || !props.ci) return <span class="dim">—</span>
  return (
    <span title={`95% 区間 ${range(props.ci)}`} class={props.n < 10 ? 'ratebar dim' : 'ratebar'}>
      <span class="ratebar-track" aria-hidden="true">
        <span class="ratebar-mid" />
        <span
          class="ratebar-ci"
          style={{ left: `${props.ci.lo * 100}%`, width: `${(props.ci.hi - props.ci.lo) * 100}%` }}
        />
        <span class="ratebar-dot" style={{ left: `${props.rate * 100}%` }} />
      </span>
      <span class="ratebar-text">{pct(props.rate, 0)}</span>
      <span class="visually-hidden">95% 区間 {range(props.ci)}</span>
    </span>
  )
}
