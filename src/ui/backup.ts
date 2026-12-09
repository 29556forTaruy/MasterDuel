interface BrowserInfo {
  userAgent: string
  platform: string
  maxTouchPoints: number
  standalone?: boolean
}

/** iPad が PC 用の表示を選んでいる場合も、Safari のタブなら案内する。 */
export function isIosSafariTab(browser: BrowserInfo): boolean {
  const ios =
    /iPhone|iPad|iPod/.test(browser.userAgent) || (browser.platform === 'MacIntel' && browser.maxTouchPoints > 1)
  return (
    ios &&
    browser.standalone !== true &&
    /Version\/[\d.]+.*Safari\//.test(browser.userAgent) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS/.test(browser.userAgent)
  )
}

export interface ExportCheckpoint {
  at: number
  count: number
}

export function backupReminder(count: number, previous: ExportCheckpoint | null): string | null {
  if (!previous) return count >= 100 ? `まだ書き出していません（${count} 戦）。` : null
  const added = count - previous.count
  return added >= 100 ? `前回の書き出しから ${added} 戦増えています。` : null
}

/** 共有先がこの形式のファイルを受け取れない時は、従来の保存方法を使う。 */
export async function shareExport(
  browser: Partial<Pick<Navigator, 'canShare' | 'share'>>,
  file: File,
): Promise<boolean> {
  const data = { files: [file] }
  if (!browser.share || !browser.canShare?.(data)) return false
  await browser.share(data)
  return true
}
