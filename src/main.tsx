import { render } from 'preact'
import './styles/base.css'
import { registerPwa } from './pwa'
import { ClaudeDocStore, type DbLike } from './store/claudeDb'
import { memoryStore } from './store/docstore'
import { openIdbStore, requestPersistence } from './store/idb'
import { App } from './ui/App'
import { claudeApi, repo, storageProtection } from './ui/app'

async function connect(): Promise<void> {
  const api = claudeApi()
  if (api) {
    // Claude のアーティファクトとして開かれている。データベースの準備には時間がかかることがある
    const [db, user] = await Promise.all([api.use('db'), api.use('user')])
    const id = user ? await (user as { id(): Promise<string | null> }).id() : null
    if (db && id) repo.attach(new ClaudeDocStore(db as DbLike, `data/users/${id}`))
    else repo.setUnavailable('データベースに接続できません')
    return
  }
  const store = await openIdbStore()
  if (store) {
    repo.attach(store)
    storageProtection.value = await requestPersistence()
  } else {
    repo.attach(memoryStore())
  }
}

const root = document.getElementById('app')
if (root) render(<App />, root)
connect().catch(() => repo.setUnavailable('データベースに接続できません'))

// 画面に戻ってきた時に、送信待ちを送り直す
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') repo.flush()
})

if (__PWA__)
  void registerPwa().catch(() => {
    // 登録が使えない環境でも、通常のブラウザ版として動かす。
  })
