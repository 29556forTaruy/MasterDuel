import { useSignal } from '@preact/signals'
import { useRef } from 'preact/hooks'
import { handProbability } from '../../calc/hypergeo'
import { pct } from '../app'
import { DeckGroups } from '../components/DeckGroups'

interface CardGroup {
  id: number
  name: string
  copies: number
}
interface Bounds {
  min: number
  max: number | null
}
interface Pattern {
  id: number
  bounds: Record<number, Bounds>
}

const unrestricted: Bounds = { min: 0, max: null }
const groupName = (g: CardGroup) => g.name.trim() || `カード群 ${g.id}`
const pageSize = 15

function CountField(props: { label: string; value: number | null; change: (n: number) => void; placeholder?: string }) {
  return (
    <label class="field grow">
      <span class="field-label">{props.label}</span>
      <input
        class="input"
        type="number"
        min="0"
        step="1"
        inputMode="numeric"
        placeholder={props.placeholder}
        value={props.value !== null && Number.isFinite(props.value) ? props.value : ''}
        onInput={(e) => props.change(e.currentTarget.valueAsNumber)}
      />
    </label>
  )
}

export function HandCalculator() {
  const deck = useSignal(40)
  const draw = useSignal(5)
  const groups = useSignal<CardGroup[]>([{ id: 1, name: '初動札', copies: 3 }])
  const patterns = useSignal<Pattern[]>([{ id: 1, bounds: { 1: { min: 1, max: null } } }])
  const nextGroup = useRef(2)
  const nextPattern = useRef(2)
  const selected = useSignal(1)
  const firstRow = useSignal(0)

  const cards = groups.value
  const sizes = cards.map((g) => g.copies)
  const condition = {
    any: patterns.value.map((pattern) => ({
      all: cards.map((card, group) => {
        const { min, max } = pattern.bounds[card.id] ?? unrestricted
        return { group, min, max: max ?? Number.MAX_SAFE_INTEGER }
      }),
    })),
  }
  const result = handProbability(deck.value, draw.value, sizes, condition)
  const varied = cards.find((g) => g.id === selected.value) ?? cards[0]
  if (!varied) return null
  const end = varied.copies + 3
  const start = Math.max(0, Math.min(firstRow.value, Math.floor(end / pageSize) * pageSize))
  const updateGroup = (id: number, change: Partial<CardGroup>) => {
    groups.value = cards.map((g) => (g.id === id ? { ...g, ...change } : g))
  }
  const updateBounds = (pattern: Pattern, group: number, change: Partial<Bounds>) => {
    const bounds = { ...pattern.bounds, [group]: { ...(pattern.bounds[group] ?? unrestricted), ...change } }
    patterns.value = patterns.value.map((p) => (p.id === pattern.id ? { ...p, bounds } : p))
  }

  return (
    <section class="card">
      <h2 class="card-title">初手確率</h2>
      <DeckGroups
        groups={cards}
        apply={(total, copies) => {
          deck.value = total
          groups.value = cards.map((g) => ({ ...g, copies: copies.get(g.id) ?? 0 }))
        }}
      />
      <div class="row row-wrap">
        <CountField
          label="デッキ枚数"
          value={deck.value}
          change={(n) => {
            deck.value = n
          }}
        />
        <CountField
          label="引く枚数"
          value={draw.value}
          change={(n) => {
            draw.value = n
          }}
        />
        <div class="chips">
          {[5, 6].map((n) => (
            <button
              type="button"
              key={n}
              class="chip"
              aria-pressed={draw.value === n}
              onClick={() => {
                draw.value = n
              }}
            >
              {n} 枚
            </button>
          ))}
        </div>
      </div>
      <h3 class="panel-title">カード群</h3>
      <p class="hint">同じカードを複数の群に含めずに入力してください。</p>
      {cards.map((g, i) => (
        <div key={g.id} class="row row-wrap">
          <label class="field grow">
            <span class="field-label">群 {i + 1} の名前</span>
            <input class="input" value={g.name} onInput={(e) => updateGroup(g.id, { name: e.currentTarget.value })} />
          </label>
          <CountField
            label={`${groupName(g)}の枚数`}
            value={g.copies}
            change={(copies) => updateGroup(g.id, { copies })}
          />
          {cards.length > 1 && (
            <button
              type="button"
              class="btn btn-small"
              aria-label={`${groupName(g)}を削除`}
              onClick={() => {
                groups.value = cards.filter((c) => c.id !== g.id)
              }}
            >
              削除
            </button>
          )}
        </div>
      ))}
      <div>
        <button
          type="button"
          class="btn btn-small"
          disabled={cards.length >= 6}
          onClick={() => {
            const id = nextGroup.current++
            groups.value = [...cards, { id, name: `カード群 ${id}`, copies: 3 }]
          }}
        >
          カード群を追加
        </button>
      </div>

      <h3 class="panel-title">初手の条件</h3>
      <p class="hint">
        各パターンではすべての群の条件を満たす必要があります。いずれかのパターンに当てはまれば成功です。
      </p>
      {patterns.value.map((p, i) => (
        <div class="panel" key={p.id}>
          <div class="row row-wrap">
            <h4 class="panel-title">パターン {i + 1}</h4>
            {patterns.value.length > 1 && (
              <button
                type="button"
                class="btn btn-small"
                aria-label={`パターン ${i + 1} を削除`}
                onClick={() => {
                  patterns.value = patterns.value.filter((pattern) => pattern.id !== p.id)
                }}
              >
                削除
              </button>
            )}
          </div>
          {cards.map((g) => {
            const limit = p.bounds[g.id] ?? unrestricted
            return (
              <div class="row row-wrap" key={g.id}>
                <CountField
                  label={`${groupName(g)}の最小枚数`}
                  value={limit.min}
                  change={(min) => updateBounds(p, g.id, { min })}
                />
                <CountField
                  label={`${groupName(g)}の最大枚数`}
                  value={limit.max}
                  placeholder="上限なし"
                  change={(max) => updateBounds(p, g.id, { max: Number.isNaN(max) ? null : max })}
                />
              </div>
            )
          })}
        </div>
      ))}
      <div>
        <button
          type="button"
          class="btn btn-small"
          onClick={() => {
            patterns.value = [
              ...patterns.value,
              { id: nextPattern.current++, bounds: { [varied.id]: { min: 1, max: null } } },
            ]
          }}
        >
          パターンを追加
        </button>
      </div>

      {result.ok ? (
        <>
          <div class="tile" aria-live="polite" style={{ overflowWrap: 'anywhere' }}>
            <span class="tile-label">条件を満たす初手確率</span>
            <strong class="tile-value">{pct(result.probability, 2)}</strong>
            <span class="tile-sub">
              既約分数　{result.numerator.toString()} / {result.denominator.toString()}
            </span>
          </div>
          <h3 class="panel-title">採用枚数を変えた場合</h3>
          <label class="field">
            <span class="field-label">枚数を変える群</span>
            <select
              class="input"
              value={varied.id}
              onChange={(e) => {
                selected.value = Number(e.currentTarget.value)
                firstRow.value = 0
              }}
            >
              {cards.map((g) => (
                <option key={g.id} value={g.id}>
                  {groupName(g)}
                </option>
              ))}
            </select>
          </label>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th scope="col">採用枚数</th>
                  <th scope="col" class="num">
                    初手確率
                  </th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.min(pageSize, end - start + 1) }, (_, i) => {
                  const copies = start + i
                  const variant = handProbability(
                    deck.value,
                    draw.value,
                    cards.map((g) => (g.id === varied.id ? copies : g.copies)),
                    condition,
                  )
                  return (
                    <tr key={copies}>
                      <th scope="row">
                        {copies} 枚{copies === varied.copies ? '（現在）' : ''}
                      </th>
                      <td class="num">
                        {variant.ok ? pct(variant.probability, 2) : <span class="hint">{variant.error}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {end >= pageSize && (
            <div class="row">
              <button
                class="btn btn-small"
                type="button"
                disabled={start === 0}
                onClick={() => {
                  firstRow.value = start - pageSize
                }}
              >
                前の枚数
              </button>
              <button
                class="btn btn-small"
                type="button"
                disabled={start + pageSize > end}
                onClick={() => {
                  firstRow.value = start + pageSize
                }}
              >
                次の枚数
              </button>
            </div>
          )}
        </>
      ) : (
        <p class="hint" role="status">
          {result.error}
        </p>
      )}
    </section>
  )
}
