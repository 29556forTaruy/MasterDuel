import { useSignal } from '@preact/signals'
import { type AiClient, AiError } from '../../ai/client'
import { dateImported, type ImportedMatch, parseImported } from '../../ai/parseImported'
import { imagePrompt } from '../../ai/prompts'
import { dpWarnings, parseScore } from '../../domain/score'
import { seasonKey } from '../../domain/season'
import { MODE_LABEL, type Mode, SCORE_LABEL } from '../../domain/types'
import { activeDecks, deckTypes, MODES, notify, oppName, repo, small } from '../app'

const consentKey = 'mdn:ai-image-consent'
const outcome = { win: '勝ち', loss: '負け', draw: '引き分け' }
type Row = Omit<ImportedMatch, 'score'> & { key: number; score: string }

function MatchEditor({
  row,
  index,
  mode,
  invalid,
  change,
  remove,
}: {
  row: Row
  index: number
  mode: Mode
  invalid: boolean
  change: (changes: Partial<Row>) => void
  remove: () => void
}) {
  const label = SCORE_LABEL[mode]
  return (
    <details>
      <summary style={{ overflowWrap: 'anywhere' }}>
        {index + 1} 戦目　{outcome[row.result]}・{row.oppNote || oppName(row.opp)}
        {label && row.score.trim() && `・${label} ${row.score}`}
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
      {label && (
        <label class="field">
          <span class="field-label">対戦後の{label}（省略可）</span>
          <input
            class="input"
            inputMode={mode === 'dc2' ? 'numeric' : 'decimal'}
            aria-invalid={invalid}
            value={row.score}
            onInput={(e) => change({ score: e.currentTarget.value })}
          />
        </label>
      )}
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
  const invalidRow = useSignal<number | null>(null)
  const warning = useSignal<{ time: number; text: string } | null>(null)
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
      const parsed = parseImported(text, deckTypes.value, true)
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

  function resetReview() {
    invalidRow.value = null
    error.value = ''
    warning.value = null
  }

  function save(confirmed = false) {
    const selected = rows.value ?? []
    if (!selected.length) return
    // 途中の行でエラーになっても、先頭の対戦だけが残らないようにする。
    const checked: ImportedMatch[] = []
    for (const [i, { key, score, ...match }] of selected.entries()) {
      const parsed = parseScore(mode.value, SCORE_LABEL[mode.value] ? score : null)
      if (!parsed.ok) {
        invalidRow.value = key
        error.value = `${i + 1} 戦目を開いて修正してください。${parsed.error}`
        return
      }
      checked.push({ ...match, score: parsed.value })
    }
    const time = warning.value?.time ?? Date.now()
    const matches = dateImported(checked, time)
    const text = dpWarnings(
      repo.matches.value,
      matches.map((m) => ({ ...m, mode: mode.value, season: seasonKey(m.ts) })),
    ).join(' ')
    if (text && (!confirmed || warning.value?.text !== text)) {
      warning.value = { time, text }
      return
    }
    for (const match of matches) {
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
              resetReview()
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
              resetReview()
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
      {!SCORE_LABEL[mode.value] && rows.value.some((row) => row.score.trim()) && (
        <p class="hint">このモードではレートや DP は保存されません。記録する場合はモードを変更してください。</p>
      )}
      {rows.value.map((row, i) => (
        <MatchEditor
          key={row.key}
          row={row}
          index={i}
          mode={mode.value}
          invalid={invalidRow.value === row.key}
          change={(patch) => {
            resetReview()
            rows.value = (rows.value ?? []).map((m) => (m.key === row.key ? { ...m, ...patch } : m))
          }}
          remove={() => {
            resetReview()
            rows.value = (rows.value ?? []).filter((m) => m.key !== row.key)
          }}
        />
      ))}
      {error.value && (
        <p class="banner banner-warn" role="alert">
          {error.value}
        </p>
      )}
      {warning.value ? (
        <>
          <p class="banner banner-warn" role="alert">
            {warning.value.text}
          </p>
          <div class="row row-wrap">
            <button type="button" class="btn" onClick={resetReview}>
              入力に戻る
            </button>
            <button type="button" class="btn btn-primary" onClick={() => save(true)}>
              このまま記録
            </button>
          </div>
        </>
      ) : (
        <button type="button" class="btn btn-primary" disabled={!rows.value.length} onClick={() => save()}>
          記録する
        </button>
      )}
    </>
  )
}
