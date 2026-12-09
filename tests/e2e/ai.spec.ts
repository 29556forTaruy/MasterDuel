import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { build } from 'vite'

test('実際のアプリでは AI が使えず、取り込みと振り返りの入口を隠す', async ({ page }) => {
  await page.goto('/#prefs')
  await expect(page.getByText('保存済み')).toBeVisible()
  await expect(page.getByRole('button', { name: '画面写真から取り込む' })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: '分析' }).click()
  await expect(page.getByLabel('期間')).toBeVisible()
  await expect(page.getByRole('button', { name: '今のセッションを振り返る' })).toHaveCount(0)
})

test('偽物で画像を読み取り、確認画面で直した対戦だけを記録し、振り返りを表示できる', async ({ page }, testInfo) => {
  // 偽の受け口を組み込んだ検査専用の単一ファイルを使う。製品の設定には加えない。
  const outDir = testInfo.outputPath('ai-fixture')
  await build({
    logLevel: 'warn',
    publicDir: false,
    build: { outDir },
    resolve: { alias: [{ find: '../../ai/claude', replacement: resolve('src/ai/fake.ts') }] },
  })
  const html = await readFile(resolve(outDir, 'index.html'), 'utf8')
  await page.route('**/ai-fixture/', (route) => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('/ai-fixture/#prefs')
  const entry = page.getByRole('button', { name: '画面写真から取り込む' })
  const dialog = page.getByRole('dialog')
  const image = { name: '見本.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) }
  await entry.click()
  await expect(dialog.getByText(/Claude の利用枠を使います/)).toBeVisible()
  await expect(dialog.locator('input[type=file]')).toHaveCount(0)
  await dialog.getByRole('button', { name: '同意して画像を選ぶ' }).click()
  await dialog.getByLabel('対戦履歴の画像', { exact: false }).setInputFiles(image)
  await dialog.getByRole('button', { name: '選んだ画像を読み取る' }).click()
  await expect(dialog.getByText(/読み取った 2 件/)).toBeVisible()
  await dialog.getByRole('button', { name: '閉じる' }).click()
  const nav = page.getByRole('navigation')
  await nav.getByRole('button', { name: '記録' }).click()
  await expect(page.locator('.recent li')).toHaveCount(0)
  await nav.getByRole('button', { name: '設定' }).click()
  await entry.click()
  await dialog.getByLabel('対戦履歴の画像', { exact: false }).setInputFiles(image)
  await dialog.getByRole('button', { name: '選んだ画像を読み取る' }).click()
  await dialog.locator('summary').filter({ hasText: '見本のデッキ' }).click()
  await dialog.getByRole('button', { name: 'この対戦を外す' }).click()
  await dialog.locator('summary').filter({ hasText: '天盃龍' }).click()
  await dialog.getByRole('combobox', { name: '結果', exact: true }).selectOption('win')
  await dialog.getByRole('button', { name: '記録する', exact: true }).click()
  await nav.getByRole('button', { name: '記録' }).click()
  await expect(page.locator('.recent li')).toHaveCount(1)
  await expect(page.locator('.recent li').getByRole('img', { name: '勝ち' })).toBeVisible()
  await expect(page.locator('.recent li')).toContainText('天盃龍')
  await nav.getByRole('button', { name: '分析' }).click()
  await page.getByRole('button', { name: '今のセッションを振り返る' }).click()
  await expect(dialog.getByLabel('送信する対戦記録')).toHaveValue(/天盃龍、後攻、勝ち/)
  await dialog.getByRole('button', { name: '同意して振り返りを作成' }).click()
  await expect(dialog.getByText('次の対戦では、先攻と後攻の方針を確認しましょう。')).toBeVisible()
})
