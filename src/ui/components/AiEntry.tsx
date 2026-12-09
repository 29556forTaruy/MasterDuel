import { useSignal } from '@preact/signals'
import { useCallback, useEffect } from 'preact/hooks'
import { aiClient } from '../../ai/claude'
import { type AiClient, AiError } from '../../ai/client'
import { reflectionPrompt, sessionText } from '../../ai/prompts'
import { currentSession } from '../../domain/session'
import { oppName, repo, tagDefs } from '../app'
import { Dialog } from './Dialog'
import { ImageImport } from './ImageImport'

function Reflection({ client }: { client: AiClient }) {
  const session = currentSession(repo.matches.value, Date.now())
  const draft = useSignal<string | null>(null)
  const response = useSignal<string | null>(null)
  const pending = useSignal(false)
  const error = useSignal('')
  const text =
    draft.value ??
    sessionText(
      session,
      (id) => {
        const name = oppName(id)
        return name === id ? '不明' : name
      },
      (id) => tagDefs.value[id]?.label ?? 'その他',
    )
  async function send() {
    if (pending.value || !text.trim()) return
    pending.value = true
    error.value = ''
    // このボタンを押した時点の確認済みの文面だけを渡す。
    try {
      const answer = await client.ask({ prompt: `${reflectionPrompt}\n\n${text}` })
      if (answer.trim()) response.value = answer
      else error.value = '振り返りの文章を受け取れませんでした。'
    } catch (e) {
      error.value = e instanceof AiError ? e.message : '振り返りを取得できませんでした。もう一度お試しください。'
    } finally {
      pending.value = false
    }
  }
  if (response.value !== null)
    return <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{response.value}</div>
  if (!session.length && draft.value === null) return <p>今のセッションには対戦がありません。</p>
  return (
    <>
      <p>
        次の内容を Claude に送ります。Claude
        の利用枠を使います。メモなどに名前や連絡先があれば、送信前に取り除いてください。
      </p>
      <label class="field">
        <span class="field-label">送信する対戦記録</span>
        <textarea
          class="input"
          rows={7}
          value={text}
          disabled={pending.value}
          onInput={(e) => {
            draft.value = e.currentTarget.value
          }}
        />
      </label>
      {error.value && <p role="alert">{error.value}</p>}
      <button type="button" class="btn" disabled={pending.value || !text.trim()} onClick={send}>
        {pending.value ? '振り返りを取得中…' : '同意して振り返りを作成'}
      </button>
    </>
  )
}

export function AiEntry({ kind, client = aiClient }: { kind: 'image' | 'reflection'; client?: AiClient }) {
  const available = useSignal(false)
  const open = useSignal(false)
  const close = useCallback(() => {
    open.value = false
  }, [open])
  useEffect(() => {
    let active = true
    available.value = false
    client.available(kind === 'image').then(
      (ok) => {
        if (active) available.value = ok
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [client, kind])
  if (!available.value) return null
  const title = kind === 'image' ? '画面写真から取り込む' : '今のセッションを振り返る'
  return (
    <section class="card">
      <button
        type="button"
        class="btn"
        onClick={() => {
          open.value = true
        }}
      >
        {title}
      </button>
      {open.value && (
        <Dialog title={title} onClose={close}>
          {kind === 'image' ? <ImageImport client={client} close={close} /> : <Reflection client={client} />}
          <button type="button" class="btn" onClick={close}>
            閉じる
          </button>
        </Dialog>
      )}
    </section>
  )
}
