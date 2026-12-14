import { expect, type Page, test } from '@playwright/test'
import { makeMatch } from '../unit/helpers'

const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name })
const backup = (...matches: unknown[]) => JSON.stringify({ app: 'md-senseki-note', schema: 1, matches })
const run = (page: Page) =>
  page.getByRole('dialog', { name: '読み込みの確認' }).getByRole('button', { name: '読み込む' }).click()

test.beforeEach(async ({ page }) => {
  await page.goto('/#prefs')
  await expect(page.getByText('保存済み')).toBeVisible()
})

test('ファイル途中の不正なDPを検出し、中止なら全件未保存、訂正後は一度だけ保存する', async ({ page }) => {
  const now = Date.now()
  const file = {
    name: '対戦.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      backup(
        { ...makeMatch({ ts: now - 3000, mode: 'dc2' }), score: '２，０００' },
        makeMatch({ ts: now - 2000, mode: 'dc2', score: -200 }),
        makeMatch({ ts: now - 1000, mode: 'rating', score: 1500.75 }),
      ),
    ),
  }
  const upload = async () => {
    await page.locator('input[type=file]').setInputFiles(file)
    await run(page)
  }
  await upload()
  const correction = page.getByRole('dialog', { name: '読み込むスコアの修正' })
  await expect(correction.getByRole('alert')).toContainText('2 件目')
  await correction.getByRole('button', { name: 'やめる' }).click()
  await tab(page, '記録').click()
  const rows = page.locator('.recent li')
  await expect(rows).toHaveCount(0)
  await tab(page, '設定').click()
  await upload()
  const dp = correction.getByLabel('対戦後のDP')
  await expect(dp).toHaveValue('-200')
  await dp.clear()
  await dp.pressSequentially('2,500')
  await expect(dp).toHaveValue('2,500')
  await correction.getByRole('button', { name: '修正して読み込む' }).click()
  await expect(page.getByText(/読み込みました（対戦 3 件/)).toBeVisible()
  await upload()
  await expect(page.getByText(/読み込みました（対戦 0 件/)).toBeVisible()
  await tab(page, '記録').click()
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('1500.75')
  await expect(rows.nth(1)).toContainText('2500')
  await expect(rows.last()).toContainText('2000')
})

test('貼り付けた指数表記を訂正し、勝敗と矛盾するときは確認後に取り込める', async ({ page }) => {
  const now = Date.now()
  const text = backup(
    makeMatch({ ts: now - 2000, mode: 'dc2', score: 1000 }),
    makeMatch({ ts: now - 1000, mode: 'dc2', result: 'loss', score: 123 }),
  ).replace('"score":123', '"score":1e5')
  await page.getByRole('button', { name: '貼り付けて読み込む' }).click()
  const paste = page.getByRole('dialog', { name: '貼り付けて読み込む' })
  await paste.getByLabel('書き出しファイルの中身').fill(text)
  await paste.getByRole('button', { name: '読み込む' }).click()
  await run(page)
  const dp = page.getByLabel('対戦後のDP')
  await expect(dp).toHaveValue('1e5')
  await dp.fill('２，２００')
  await page.getByRole('button', { name: '修正して読み込む' }).click()
  const review = page.getByRole('dialog', { name: 'DPを確認してください' })
  await expect(review).toContainText('1000 → 2200')
  await review.getByRole('button', { name: 'このまま読み込む' }).click()
  await expect(page.getByText(/読み込みました（対戦 2 件/)).toBeVisible()
  await tab(page, '記録').click()
  await expect(page.locator('.recent li')).toHaveCount(2)
  await expect(page.locator('.recent li').first()).toContainText('2200')
})
