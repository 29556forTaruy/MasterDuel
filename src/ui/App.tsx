import { go, ROUTE_LABEL, ROUTES, repo, route, toast } from './app'
import { LogScreen } from './screens/Log'
import { MatchupsScreen } from './screens/Matchups'
import { PrefsScreen } from './screens/Prefs'
import { StatsScreen } from './screens/Stats'
import { ToolsScreen } from './screens/Tools'

function Banner() {
  const sync = repo.sync.value
  const lines: { tone: 'warn' | 'bad' | 'info'; text: string }[] = []
  if (sync.state === 'nostore') {
    lines.push({
      tone: 'warn',
      text: `保存先に接続できません。記録はこの端末に仮置きしています（${sync.pending} 件）。接続できる表示で開き直すと送信されます。`,
    })
  } else if (sync.state === 'error') {
    lines.push({ tone: 'bad', text: sync.message ?? '接続が切れました。ページを開き直してください。' })
  } else if (sync.state === 'slow') {
    lines.push({
      tone: 'warn',
      text: 'データベースの応答を待っています。表示は古い可能性があります。記録は続けられます。',
    })
  } else if (sync.kind === 'memory') {
    lines.push({ tone: 'bad', text: 'この端末では保存機能が使えません。ページを閉じると記録が消えます。' })
  }
  if (sync.dead > 0) {
    lines.push({
      tone: 'bad',
      text: `保存できない変更が ${sync.dead} 件あります（${sync.deadReason}）。設定の接続診断を確認してください。`,
    })
  }
  if (!sync.persisted && sync.pending > 0) {
    lines.push({ tone: 'bad', text: '未送信の記録を端末に控えられません。送信が済むまでページを閉じないでください。' })
  }
  if (lines.length === 0) return null
  return (
    <div class="banners" role="status">
      {lines.map((line) => (
        <p key={line.text} class={`banner banner-${line.tone}`}>
          {line.text}
        </p>
      ))}
    </div>
  )
}

export function App() {
  const current = route.value
  const sync = repo.sync.value
  const t = toast.value
  return (
    <div class={current === 'log' ? 'app app-log' : 'app'}>
      <header class="top">
        <h1 class="brand">MD戦績ノート</h1>
        <nav class="tabs" aria-label="画面の切り替え">
          {ROUTES.map((r) => (
            <button
              type="button"
              key={r}
              class="tab"
              aria-current={current === r ? 'page' : undefined}
              onClick={() => go(r)}
            >
              {ROUTE_LABEL[r]}
            </button>
          ))}
        </nav>
        <span class="sync" role="status">
          {sync.state === 'connecting' || sync.state === 'loading'
            ? '読み込み中'
            : sync.pending > 0
              ? `送信待ち ${sync.pending}`
              : sync.state === 'ok'
                ? '保存済み'
                : ''}
        </span>
      </header>
      <Banner />
      <main>
        {current === 'log' && <LogScreen />}
        {current === 'stats' && <StatsScreen />}
        {current === 'matchups' && <MatchupsScreen />}
        {current === 'tools' && <ToolsScreen />}
        {current === 'prefs' && <PrefsScreen />}
      </main>
      {t && (
        <div class="toast" role="status">
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              class="toast-action"
              onClick={() => {
                t.action?.run()
                toast.value = null
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
