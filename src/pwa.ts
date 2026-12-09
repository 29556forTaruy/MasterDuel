import { claudeApi, notify } from './ui/app'

export async function registerPwa(): Promise<void> {
  if (!__PWA__ || claudeApi() !== null || !('serviceWorker' in navigator)) return
  const workers = navigator.serviceWorker
  const registration = await workers.register('./sw.js', { scope: './' })
  let requested = false
  workers.addEventListener('controllerchange', () => {
    // 他のタブで更新した時や初回登録時は、入力中の画面を開いたままにする。
    if (requested) {
      requested = false
      location.reload()
    }
  })

  const offerUpdate = () => {
    const waiting = registration.waiting
    if (!waiting || !registration.active) return
    notify(
      {
        text: '新しい版があります',
        action: {
          label: '更新する',
          run: () => {
            if (registration.waiting !== waiting) return
            requested = true
            waiting.postMessage('SKIP_WAITING')
          },
        },
      },
      60_000,
    )
  }
  const observeInstall = () => registration.installing?.addEventListener('statechange', offerUpdate)
  registration.addEventListener('updatefound', observeInstall)
  observeInstall()
  offerUpdate()

  let lastCheck = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    offerUpdate()
    const now = Date.now()
    if (now - lastCheck >= 3600_000) {
      lastCheck = now
      // オフラインでも現在の版で記録を続けられる。
      void registration.update().catch(() => {})
    }
  })
}
