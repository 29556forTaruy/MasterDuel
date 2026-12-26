import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'

const site = 'http://127.0.0.1:4174/MasterDuel/'
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name })
const saved = (page: Page) => expect(page.getByText('保存済み', { exact: true })).toBeVisible()

async function downloadBackup(page: Page, format: 'JSON' | 'CSV' = 'JSON') {
  await tab(page, '設定').click()
  await saved(page)
  const pending = page.waitForEvent('download')
  const name = format === 'JSON' ? 'すべて書き出す（JSON）' : '対戦を表計算用に書き出す（CSV）'
  await page.getByRole('button', { name }).click()
  const download = await pending
  return readFile(await download.path())
}

async function importJson(page: Page, buffer: Buffer) {
  await saved(page)
  const file = { name: '移行.json', mimeType: 'application/json', buffer }
  await page.getByLabel('ファイルから読み込む').setInputFiles(file)
  await page.getByRole('dialog').getByRole('button', { name: '読み込む' }).click()
  await expect(page.locator('.toast')).toContainText('読み込みました')
  await saved(page)
}

test('別端末に削除情報を移すと、古い JSON を読み込んでも対戦が戻らない', async ({ page, browser }, info) => {
  await page.goto(site)
  await saved(page)
  await page.getByLabel('モード').selectOption('dc2')
  await page.getByLabel('対戦後のDP').fill('12500')
  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  await expect(page.locator('.recent li')).toContainText('12500')
  const before = JSON.parse((await downloadBackup(page)).toString())
  delete before.deletedMatches
  const legacy = Buffer.from(JSON.stringify(before))

  await tab(page, '記録').click()
  await page.locator('.recent-row').click()
  await page.getByRole('dialog').getByRole('button', { name: '削除' }).click()
  await expect(page.locator('.recent li')).toHaveCount(0)
  const after = await downloadBackup(page)
  const { deletedMatches } = JSON.parse(after.toString())
  expect(deletedMatches).toMatchObject([{ id: before.matches[0].id, x: true }])
  const csv = (await downloadBackup(page, 'CSV')).toString().trim()
  expect(csv).toContain('日時')
  expect(csv.split('\n')).toHaveLength(1)

  // 独立した保存先を使い、PC からは空のスマホへ、スマホからは削除前の記録がある PC へ移す。
  const fromPhone = info.project.name === 'phone'
  const viewport = fromPhone ? { width: 1200, height: 900 } : { width: 375, height: 800 }
  const peer = await browser.newPage({ viewport })
  try {
    await peer.goto(`${site}#prefs`)
    if (fromPhone) {
      await importJson(peer, legacy)
      await tab(peer, '記録').click()
      await expect(peer.locator('.recent li')).toContainText('12500')
      await tab(peer, '設定').click()
      await peer.reload()
    }
    await importJson(peer, after)
    await expect(peer.locator('.toast')).toContainText('削除情報 1 件')
    await peer.reload()
    await importJson(peer, legacy)
    await expect(peer.locator('.toast')).toContainText('対戦 0 件、削除情報 0 件')
    await tab(peer, '記録').click()
    await expect(peer.getByText('まだ記録がありません。')).toBeVisible()
    const roundTrip = await downloadBackup(peer)
    expect(JSON.parse(roundTrip.toString())).toMatchObject({ schema: 1, matches: [], deletedMatches })
  } finally {
    await peer.close()
  }
})
