import { useSignal } from '@preact/signals'
import { type AiClient, AiError } from '../../ai/client'
import { dateImported, type ImportedMatch, parseImported } from '../../ai/parseImported'
import { imagePrompt } from '../../ai/prompts'
import { MODE_LABEL, type Mode } from '../../domain/types'
import { activeDecks, deckTypes, MODES, notify, oppName, repo, small } from '../app'

const consentKey = 'mdn:ai-image-consent'
const outcome = { win: '勝ち', loss: '負け', draw: '引き分け' }
type Row = ImportedMatch & { key: number }

function MatchEditor({
  row,
  index,
  change,
  remove,
}: {
  row: Row
  index: number
  change: (changes: Partial<ImportedMatch>) => void
  remove: () => void
}) {
  return (
    <details>
      <summary>
        {index + 1} 戦目　{outcome[row.result]}・{row.oppNote || oppName(row.opp)}
      </summary>
      <div class="row row-wrap">
        <label class="field grow">
          <span class="field-label">結果</span>
          <select
            class="input"
            value={row.result}
            onChange={(e) => change({ result: e.currentTarget.value as Row['result'] })}
          >
            <option value="win">勝ち</option>
            <option value="loss">負け</option>
            <option value="draw">引き分け</option>
          </select>
        </label>
        <label class="field grow">
          <span class="field-label">順番</span>
          <select
            class="input"
            value={row.turn ?? ''}
            onChange={(e) => change({ turn: (e.currentTarget.value || null) as Row['turn'] })}
          >
            <option value="">不明</option>
            <option value="first">先攻</option>
            <option value="second">後攻</option>
          </select>
        </label>
        <label class="field grow">
          <span class="field-label">コイントス</span>
          <select
            class="input"
            value={row.coin ?? ''}
            onChange={(e) => change({ coin: (e.currentTarget.value || null) as Row['coin'] })}
          >
            <option value="">不明</option>
            <option value="heads">表</option>
            <option value="tails">裏</option>
          </select>
        </label>
      </div>
      <label class="field">
        <span class="field-label">相手デッキ</span>
        <select
          class="input"
          value={row.opp ?? ''}
          onChange={(e) => change({ opp: e.currentTarget.value || null, oppNote: null })}
        >
          <option value="">不明</option>
          {deckTypes.value.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        <span class="field-label">相手デッキの補足</span>
        <input
          class="input"
          value={row.oppNote ?? ''}
          onInput={(e) => change({ oppNote: e.currentTarget.value || null })}
        />
      </label>
      <label class="field">
        <span class="field-label">レート・DP</span>
        <input
          class="input"
          type="number"
          step="any"
          value={row.score ?? ''}
          onInput={(e) => {
            const score = e.currentTarget.valueAsNumber
            change({ score: Number.isFinite(score) ? score : null })
          }}
        />
      </label>
      <button type="button" class="btn" onClick={remove}>
        この対戦を外す
      </button>
    </details>
  )
}

export function ImageImport({ client, close }: { client: AiClient; close: () => void }) {
  const consent = useSignal(small.get(consentKey) === '1')
  const files = useSignal<File[]>([])
  const rows = useSignal<Row[] | null>(null)
  const mode = useSignal<Mode>(repo.profile.value.mode)
  const deck = useSignal<string | null>(repo.profile.value.activeDeck)
  const pending = useSignal(false)
  const error = useSignal('')
  if (!consent.value)
    return (
      <>
        <p>
          画像を Claude に送って読み取ります。Claude の利用枠を使います。名前や利用者 ID
          が写っている場合は隠してください。
        </p>
        <button
          type="button"
          class="btn"
          onClick={() => {
            small.set(consentKey, '1')
            consent.value = true
          }}
        >
          同意して画像を選ぶ
        </button>
      </>
    )

  async function read() {
    if (!consent.value || pending.value || !files.value.length) return
    error.value = ''
    pending.value = true
    try {
      const text = await client.ask({ prompt: imagePrompt, images: files.value })
      const parsed = parseImported(text, deckTypes.value)
      if (parsed.length) {
        rows.value = parsed.map((m, key) => ({ ...m, key }))
        files.value = []
      } else error.value = '読み取れた対戦がありません。別の画像をお試しください。'
    } catch (e) {
      error.value = e instanceof AiError ? e.message : '画像を読み取れませんでした。もう一度お試しください。'
    } finally {
      pending.value = false
    }
  }

  if (!rows.value)
    return (
      <>
        <label class="field">
          <span class="field-label">対戦履歴の画像（複数可、1 枚 5 MB まで）</span>
          <input
            class="input"
            type="file"
            accept="image/*"
            multiple
            disabled={pending.value}
            onChange={(e) => {
              const selected = Array.from(e.currentTarget.files ?? [])
              if (selected.some((file) => !file.type.startsWith('image/') || file.size > 5 * 1024 * 1024)) {
                error.value = '1 枚 5 MB 以下の画像だけを選んでください。'
                e.currentTarget.value = ''
                files.value = []
              } else {
                error.value = ''
                files.value = selected
              }
            }}
          />
        </label>
        {error.value && <p role="alert">{error.value}</p>}
        <button type="button" class="btn" disabled={!files.value.length || pending.value} onClick={read}>
          {pending.value ? '読み取り中…' : '選んだ画像を読み取る'}
        </button>
      </>
    )

  function save() {
    const selected = rows.value ?? []
    if (!selected.length) return
    for (const { key: _key, ...match } of dateImported(selected, Date.now())) {
      repo.addMatch({ ...match, deck: deck.value, mode: mode.value })
    }
    rows.value = []
    notify({ text: `${selected.length} 件の対戦を記録しました。` })
    close()
  }
  return (
    <>
      <p>
        読み取った {rows.value.length} 件を確認してください。各行を開くと修正・除外できます。時刻は古い順に、現在まで 1
        秒間隔で記録します。
      </p>
      <div class="row row-wrap">
        <label class="field grow">
          <span class="field-label">記録するモード</span>
          <select
            class="input"
            value={mode.value}
            onChange={(e) => {
              mode.value = e.currentTarget.value as Mode
            }}
          >
            {MODES.map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label class="field grow">
          <span class="field-label">使用デッキ</span>
          <select
            class="input"
            value={deck.value ?? ''}
            onChange={(e) => {
              deck.value = e.currentTarget.value || null
            }}
          >
            <option value="">未設定</option>
            {activeDecks.value.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows.value.map((row, i) => (
        <MatchEditor
          key={row.key}
          row={row}
          index={i}
          change={(patch) => {
            rows.value = (rows.value ?? []).map((m) => (m.key === row.key ? { ...m, ...patch } : m))
          }}
          remove={() => {
            rows.value = (rows.value ?? []).filter((m) => m.key !== row.key)
          }}
        />
      ))}
      <button type="button" class="btn btn-primary" disabled={!rows.value.length} onClick={save}>
        記録する
      </button>
    </>
  )
}
