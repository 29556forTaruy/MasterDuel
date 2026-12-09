import { describe, expect, it, vi } from 'vitest'
import { backupReminder, isIosSafariTab, shareExport } from '../../src/ui/backup'

describe('ホーム画面への案内', () => {
  const safari = {
    userAgent: 'Mozilla/5.0 (iPhone) Version/18.2 Mobile Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
  }
  it('iPhone の Safari タブに表示し、ホーム画面から開いた時は出さない', () => {
    expect(isIosSafariTab(safari)).toBe(true)
    expect(isIosSafariTab({ ...safari, standalone: true })).toBe(false)
  })
  it('PC 表示の iPad と Mac を区別する', () => {
    const mac = {
      userAgent: 'Mozilla/5.0 (Macintosh) Version/18.2 Safari/605.1',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    }
    expect(isIosSafariTab(mac)).toBe(false)
    expect(isIosSafariTab({ ...mac, maxTouchPoints: 5 })).toBe(true)
  })
  it('ほかのブラウザやアプリ内の表示では出さない', () => {
    expect(isIosSafariTab({ ...safari, userAgent: 'Mozilla/5.0 (iPhone) CriOS/140 Mobile Safari/604.1' })).toBe(false)
    expect(isIosSafariTab({ ...safari, userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1 Mobile/15' })).toBe(false)
  })
})

describe('書き出し', () => {
  it('前回より 100 戦以上増えた時に実際の増加数を知らせる', () => {
    const previous = { at: 1, count: 31 }
    expect(backupReminder(130, previous)).toBeNull()
    expect(backupReminder(131, previous)).toContain('100 戦')
    expect(backupReminder(140, previous)).toContain('109 戦')
    expect(backupReminder(0, previous)).toBeNull()
    expect(backupReminder(99, null)).toBeNull()
    expect(backupReminder(100, null)).toContain('まだ書き出していません')
  })
  it('同じファイルを検査してから共有し、非対応のファイルは共有しない', async () => {
    const file = new File(['{}'], '戦績.json', { type: 'application/json' })
    const browser = { canShare: vi.fn().mockReturnValue(false), share: vi.fn().mockResolvedValue(undefined) }
    expect(await shareExport(browser, file)).toBe(false)
    expect(browser.share).not.toHaveBeenCalled()
    browser.canShare.mockReturnValue(true)
    expect(await shareExport(browser, file)).toBe(true)
    expect(browser.canShare).toHaveBeenCalledWith({ files: [file] })
    expect(browser.share).toHaveBeenCalledWith({ files: [file] })
  })
  it('共有を取り消した場合は完了として扱わない', async () => {
    const abort = new DOMException('中断', 'AbortError')
    const browser = { canShare: () => true, share: vi.fn().mockRejectedValue(abort) }
    await expect(shareExport(browser, new File([''], '戦績.csv'))).rejects.toBe(abort)
  })
})
