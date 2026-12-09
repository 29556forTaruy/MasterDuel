import { useSignal } from '@preact/signals'
import { useMemo } from 'preact/hooks'
import { addCards, MAX_DECK_ROWS, parseDeckLine, validDeckList } from '../../cards/deckList'
import { type CardIndex, searchCards, suggestCards } from '../../cards/search'
import type { DeckCard, MyDeck } from '../../domain/types'
import { notify, repo } from '../app'
import { Dialog } from './Dialog'

interface Unmatched {
  line: string
  name: string
  n: number
}

export function DeckListEditor({ deck, catalog, close }: { deck: MyDeck; catalog: CardIndex; close: () => void }) {
  const list = useSignal<DeckCard[]>(deck.list ?? [])
  const query = useSignal('')
  const text = useSignal('')
  const unmatched = useSignal<Unmatched[]>([])
  const message = useSignal('')
  const results = useMemo(() => searchCards(catalog, query.value), [catalog, query.value])
  const problem = unmatched.value[0]
  const suggestions = useMemo(() => (problem ? suggestCards(catalog, problem.name) : []), [catalog, problem])
  const add = (rows: DeckCard[]) => {
    const next = addCards(list.value, rows)
    if (!next) {
      message.value = 'カードごとに正の整数を指定してください。1 デッキ 100 行までです。'
      return false
    }
    list.value = next
    message.value = ''
    return true
  }
  const paste = () => {
    const found: DeckCard[] = []
    const missing: Unmatched[] = []
    for (const raw of text.value.split(/\r?\n/)) {
      const line = raw.trim()
      if (!line) continue
      const { name, n, found: known } = parseDeckLine(catalog, line)
      if (!Number.isSafeInteger(n) || n <= 0) {
        message.value = `枚数を正の整数に直してください（${line}）`
        return
      }
      if (known) found.push({ name, n })
      else missing.push({ line, name, n })
    }
    if (add(found)) {
      unmatched.value = [...unmatched.value, ...missing]
      text.value = ''
    }
  }
  return (
    <Dialog title={`${deck.name}のデッキリスト`} onClose={close}>
      <label class="field">
        <span class="field-label">カード名を貼り付け</span>
        <textarea
          class="input"
          rows={3}
          value={text.value}
          placeholder={'カード名 ×3\n3 カード名\nカード名'}
          onInput={(e) => {
            text.value = e.currentTarget.value
          }}
        />
      </label>
      <button type="button" class="btn btn-small" disabled={!text.value.trim()} onClick={paste}>
        貼り付けた行を追加
      </button>
      {problem && (
        <div class="details">
          <h3 class="panel-title">見つからない行</h3>
          <ul class="lessons">
            {unmatched.value.map((row, i) => (
              <li key={`${i}-${row.line}`}>{row.line}</li>
            ))}
          </ul>
          <p class="hint">
            「{problem.line}
            」はカード一覧にありません。候補を選ぶか、入力した名前のまま追加してください（新しいカードは一覧にないことがあります）。
          </p>
          <div class="chips">
            {suggestions.map(([name]) => (
              <button
                type="button"
                class="chip"
                key={name}
                onClick={() => {
                  if (add([{ name, n: problem.n }])) unmatched.value = unmatched.value.slice(1)
                }}
              >
                {name}
              </button>
            ))}
            <button
              type="button"
              class="btn btn-small"
              onClick={() => {
                if (add([{ name: problem.name, n: problem.n }])) unmatched.value = unmatched.value.slice(1)
              }}
            >
              この名前のまま追加
            </button>
            <button
              type="button"
              class="btn btn-small"
              onClick={() => {
                unmatched.value = unmatched.value.slice(1)
              }}
            >
              この行を外す
            </button>
          </div>
        </div>
      )}
      <label class="field">
        <span class="field-label">追加するカードを検索</span>
        <input
          class="input"
          type="search"
          value={query.value}
          onInput={(e) => {
            query.value = e.currentTarget.value
          }}
        />
      </label>
      {query.value.trim() && (
        <div class="chips">
          {results.map(([name]) => (
            <button
              key={name}
              type="button"
              class="chip"
              onClick={() => {
                if (add([{ name, n: 1 }])) query.value = ''
              }}
            >
              {name}
            </button>
          ))}
          {!results.length && (
            <>
              <p class="hint">該当するカードがありません。</p>
              <button
                type="button"
                class="btn btn-small"
                onClick={() => {
                  if (add([{ name: query.value.trim(), n: 1 }])) query.value = ''
                }}
              >
                「{query.value.trim()}」のまま追加
              </button>
            </>
          )}
        </div>
      )}
      <h3 class="panel-title">
        リスト（{list.value.length} / {MAX_DECK_ROWS} 行）
      </h3>
      {list.value.map((row) => (
        <div key={row.name} class="row row-wrap">
          <label class="field grow">
            <span class="field-label">{row.name}の枚数</span>
            <input
              class="input"
              type="number"
              min="1"
              step="1"
              value={Number.isFinite(row.n) ? row.n : ''}
              onInput={(e) => {
                const n = e.currentTarget.valueAsNumber
                list.value = list.value.map((r) => (r.name === row.name ? { ...r, n } : r))
              }}
            />
          </label>
          <button
            type="button"
            class="btn btn-small"
            aria-label={`${row.name}を削除`}
            onClick={() => {
              list.value = list.value.filter((r) => r.name !== row.name)
            }}
          >
            削除
          </button>
        </div>
      ))}
      {message.value && (
        <p role="status" class="hint">
          {message.value}
        </p>
      )}
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={close}>
          やめる
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!!problem || !!text.value.trim()}
          onClick={() => {
            if (!validDeckList(list.value)) {
              message.value = '各カードの枚数を正の整数で入力してください。'
              return
            }
            const current = repo.decks.value.find((d) => d.id === deck.id)
            if (current) {
              repo.saveDeck({ ...current, list: list.value })
              notify({ text: 'デッキリストを保存しました' })
            }
            close()
          }}
        >
          リストを保存
        </button>
      </div>
    </Dialog>
  )
}
