import { useSignal } from '@preact/signals'
import { useRef } from 'preact/hooks'
import { useCardCatalog } from '../../cards/db'
import { searchCards } from '../../cards/search'

export function CautionField({
  value,
  change,
  save,
}: {
  value: string
  change: (s: string) => void
  save: () => void
}) {
  const catalog = useCardCatalog()
  const textarea = useRef<HTMLTextAreaElement>(null)
  const cursor = useSignal<number | null>(null)
  const prefix = cursor.value === null ? '' : value.slice(0, cursor.value)
  const fragment = /[^\s、。・「」『』（）()，,：:]+$/u.exec(prefix)?.[0] ?? ''
  const matches = catalog ? searchCards(catalog, fragment) : []
  const complete = (name: string) => {
    const at = cursor.value
    const input = textarea.current
    if (at === null || !input) return
    const start = at - fragment.length
    const next = value.slice(0, start) + name + value.slice(at)
    change(next)
    input.focus()
    requestAnimationFrame(() => input.setSelectionRange(start + name.length, start + name.length))
    cursor.value = null
  }
  return (
    <div
      class="details"
      onFocusOut={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cursor.value = null
      }}
    >
      <label class="field">
        <span class="field-label">警戒するカード</span>
        <textarea
          ref={textarea}
          class="input"
          rows={2}
          value={value}
          onInput={(e) => {
            change(e.currentTarget.value)
            cursor.value = e.currentTarget.selectionStart
          }}
          onSelect={(e) => {
            cursor.value = e.currentTarget.selectionStart
          }}
          onBlur={save}
        />
      </label>
      {matches.length > 0 && (
        <div class="chips" role="group" aria-label="警戒するカードの候補">
          {matches.map(([name]) => (
            <button
              key={name}
              class="chip"
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => complete(name)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
