import type { ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'

/** 画面内に出すダイアログ。ブラウザの confirm や alert は使えないため自前で用意する */
export function Dialog(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [props.onClose])
  return (
    <div
      class="dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div class="dialog" role="dialog" aria-modal="true" aria-label={props.title} tabIndex={-1} ref={ref}>
        <h2 class="dialog-title">{props.title}</h2>
        {props.children}
      </div>
    </div>
  )
}

/** 取り消せない操作の前に確認する */
export function Confirm(props: {
  title: string
  body: string
  okLabel: string
  onOk: () => void
  onClose: () => void
}) {
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <p>{props.body}</p>
      <div class="dialog-actions">
        <span class="spacer" />
        <button type="button" class="btn" onClick={props.onClose}>
          やめる
        </button>
        <button
          type="button"
          class="btn btn-danger"
          onClick={() => {
            props.onOk()
            props.onClose()
          }}
        >
          {props.okLabel}
        </button>
      </div>
    </Dialog>
  )
}
