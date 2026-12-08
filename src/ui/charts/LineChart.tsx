import { useSignal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'

export interface LinePoint {
  /** 値 */
  y: number
  /** ツールチップの見出し（例: 「12 戦目　12/9 21:30」） */
  label: string
}

function niceStep(span: number, target: number): number {
  const raw = span / target
  const pow = 10 ** Math.floor(Math.log10(raw))
  const unit = raw / pow
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * pow
}

/**
 * 1 系列の折れ線グラフ。横軸は対戦の順番。
 * ポインターを近づけると、最も近い点の値を表示する。
 */
export function LineChart(props: {
  title: string
  points: LinePoint[]
  format: (y: number) => string
  /** 基準線を引く値（例: 勝ち越し 0、勝率 50%） */
  reference?: number
  /** 縦軸の範囲を固定する場合 */
  domain?: [number, number]
  series?: 1 | 2
}) {
  const box = useRef<HTMLDivElement>(null)
  const width = useSignal(320)
  const hover = useSignal<number | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const update = () => {
      width.value = Math.max(240, el.clientWidth)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [width])

  const { points, format } = props
  const W = width.value
  const H = 180
  const pad = { l: 44, r: 12, t: 10, b: 22 }
  const ys = points.map((p) => p.y)
  let lo = props.domain?.[0] ?? Math.min(...ys, props.reference ?? Number.POSITIVE_INFINITY)
  let hi = props.domain?.[1] ?? Math.max(...ys, props.reference ?? Number.NEGATIVE_INFINITY)
  if (hi - lo < 1e-9) {
    lo -= 1
    hi += 1
  }
  const step = niceStep(hi - lo, 4)
  if (!props.domain) {
    lo = Math.floor(lo / step) * step
    hi = Math.ceil(hi / step) * step
  }
  const ticks: number[] = []
  for (let v = lo; v <= hi + step * 1e-6; v += step) ticks.push(v)

  const n = points.length
  const x = (i: number) => pad.l + (n <= 1 ? 0.5 : i / (n - 1)) * (W - pad.l - pad.r)
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b)
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join('')
  const color = `var(--series-${props.series ?? 1})`
  const active = hover.value !== null ? points[hover.value] : undefined
  const last = points[n - 1]

  const onMove = (e: PointerEvent) => {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect()
    const ratio = (e.clientX - rect.left - pad.l) / (rect.width - pad.l - pad.r)
    hover.value = Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1))))
  }

  return (
    <figure class="chart">
      <figcaption class="chart-title">
        {props.title}
        {last && <span class="chart-now">現在 {format(last.y)}</span>}
      </figcaption>
      <div class="chart-box" ref={box}>
        <svg
          width={W}
          height={H}
          role="img"
          aria-label={`${props.title}の推移。${n} 戦、現在 ${last ? format(last.y) : '—'}`}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => {
            hover.value = null
          }}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line class="grid" x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} />
              <text class="tick" x={pad.l - 6} y={y(v)} text-anchor="end" dominant-baseline="middle">
                {format(v)}
              </text>
            </g>
          ))}
          {props.reference !== undefined && (
            <line class="baseline" x1={pad.l} x2={W - pad.r} y1={y(props.reference)} y2={y(props.reference)} />
          )}
          <text class="tick" x={pad.l} y={H - 6}>
            1 戦目
          </text>
          <text class="tick" x={W - pad.r} y={H - 6} text-anchor="end">
            {n} 戦目
          </text>
          <path d={path} fill="none" stroke={color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          {n === 1 && last && <circle cx={x(0)} cy={y(last.y)} r="4" fill={color} />}
          {active && hover.value !== null && (
            <g>
              <line class="crosshair" x1={x(hover.value)} x2={x(hover.value)} y1={pad.t} y2={H - pad.b} />
              <circle
                cx={x(hover.value)}
                cy={y(active.y)}
                r="5"
                fill={color}
                stroke="var(--surface)"
                stroke-width="2"
              />
            </g>
          )}
        </svg>
        {active && hover.value !== null && (
          <div
            class="tooltip"
            style={{
              left: `${Math.min(Math.max(x(hover.value), 70), W - 70)}px`,
              top: `${Math.max(y(active.y) - 12, 30)}px`,
            }}
          >
            <span class="tooltip-head">{active.label}</span>
            <span class="tooltip-value">{format(active.y)}</span>
          </div>
        )}
      </div>
    </figure>
  )
}
