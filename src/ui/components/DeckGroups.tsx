import { useSignal } from '@preact/signals'
import { useCardCatalog } from '../../cards/db'
import { countDeckGroups } from '../../cards/deckList'
import { repo } from '../app'
import { Dialog } from './Dialog'

/** リストの各カードを 1 群だけに割り当て、未指定の枚数は群外として残す。 */
export function DeckGroups({
  groups,
  apply,
}: {
  groups: { id: number; name: string }[]
  apply: (total: number, copies: Map<number, number>) => void
}) {
  const deck = repo.decks.value.find((d) => d.id === repo.profile.value.activeDeck)
  const list = deck?.list
  const catalog = useCardCatalog(!!list?.length)
  const open = useSignal(false)
  const assignments = useSignal(new Map<string, number>())
  if (!catalog || !list?.length || !deck) return null
  return (
    <div>
      <button
        type="button"
        class="btn btn-small"
        onClick={() => {
          open.value = true
        }}
      >
        デッキから読み込む
      </button>
      {open.value && (
        <Dialog
          title={`${deck.name}のカードを群に割り当て`}
          onClose={() => {
            open.value = false
          }}
        >
          <p class="hint">各カードの割り当て先を選ぶと、デッキ枚数と各群の枚数をリストから集計します。</p>
          {list.map(({ name, n }) => (
            <label key={name} class="field">
              <span class="field-label">
                {name}（{n} 枚）
              </span>
              <select
                class="input"
                value={assignments.value.get(name) ?? ''}
                onChange={(e) => {
                  const target = e.currentTarget.value
                  const next = new Map(assignments.value)
                  if (target) next.set(name, Number(target))
                  else next.delete(name)
                  assignments.value = next
                }}
              >
                <option value="">群外</option>
                {groups.map((g) => (
                  <option value={g.id} key={g.id}>
                    {g.name.trim() || `カード群 ${g.id}`}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div class="dialog-actions">
            <button
              type="button"
              class="btn"
              onClick={() => {
                open.value = false
              }}
            >
              やめる
            </button>
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => {
                const { total, copies } = countDeckGroups(list, assignments.value)
                apply(total, copies)
                open.value = false
              }}
            >
              枚数を反映
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
