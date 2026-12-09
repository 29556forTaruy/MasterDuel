import { expect, test } from '@playwright/test'

test('キーで順番と相手を選んで記録し、表示中の記録だけを取り消せる', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.keyboard.press('h')
  await expect(page.getByRole('button', { name: '先攻', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('t')
  await expect(page.getByRole('button', { name: '裏', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('f')
  await expect(page.getByRole('button', { name: '先攻', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('s')
  const choice = page.locator('[data-opponent-key="2"]')
  await page.keyboard.press('2')
  await page.keyboard.press('2')
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('w')
  await expect(page.locator('.recent li')).toHaveCount(1)
  await expect(page.locator('.recent li')).toContainText('後攻')
  await page.keyboard.press('z')
  await expect(page.locator('.recent li')).toHaveCount(0)
  await page.clock.install()
  await page.keyboard.press('l')
  await expect(page.locator('.recent li')).toContainText('×')
  await page.clock.fastForward(6100)
  await expect(page.getByRole('button', { name: '取り消す' })).toHaveCount(0)
  await page.keyboard.press('z')
  await expect(page.locator('.recent li')).toHaveCount(1)
})

test('入力・変換・修飾キー・ダイアログ・ほかの画面では記録しない', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.keyboard.press('/')
  const search = page.getByRole('searchbox')
  await expect(search).toBeFocused()
  await page.keyboard.type('whl')
  await expect(search).toHaveValue('whl')
  await search.blur()
  for (const key of ['Control+w', 'Meta+l', 'Alt+w']) {
    // ブラウザ自身の予約操作を起こさず、修飾キーを含むイベントを送る。
    const [modifier, letter] = key.split('+')
    await page.locator('body').dispatchEvent('keydown', {
      key: letter,
      ctrlKey: modifier === 'Control',
      metaKey: modifier === 'Meta',
      altKey: modifier === 'Alt',
    })
  }
  await page.locator('body').dispatchEvent('keydown', { key: 'w', isComposing: true })
  await page.locator('body').dispatchEvent('keydown', { key: 'w', repeat: true })
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'キーボード操作' })).toBeVisible()
  await page.keyboard.press('w')
  await page.keyboard.press('Escape')
  await expect(page.locator('.recent li')).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: '分析' }).click()
  await page.keyboard.press('w')
  await page.getByRole('navigation').getByRole('button', { name: '記録' }).click()
  await expect(page.locator('.recent li')).toHaveCount(0)
})

test('小窓では先頭 6 件と直近 3 戦が表示され、隠れた候補は数字で選べない', async ({ page }) => {
  await page.setViewportSize({ width: 300, height: 400 })
  await page.goto('/')
  await expect(page.getByText('保存済み')).toBeVisible()
  await expect(page.locator('.opponent-option:visible')).toHaveCount(6)
  await page.keyboard.press('7')
  await expect(page.locator('.opponent-option[aria-pressed="true"]')).toHaveCount(0)
  await page.keyboard.press('6')
  await expect(page.locator('[data-opponent-key="6"]')).toHaveAttribute('aria-pressed', 'true')
  for (let i = 0; i < 4; i++) await page.keyboard.press('w')
  await expect(page.locator('.recent li:visible')).toHaveCount(3)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const header = await page.locator('.top').boundingBox()
  const tabs = await page.getByRole('navigation').boundingBox()
  expect(header && tabs && tabs.y >= header.y && tabs.y + tabs.height <= header.y + header.height + 1).toBe(true)
  await page.keyboard.press('?')
  const help = page.getByRole('dialog', { name: 'キーボード操作' })
  await expect(help).toBeVisible()
  // 直前の記録通知が残っていても、一覧を最後まで読んで閉じられる。
  const toastCenter = await page.locator('.toast').evaluate((toast) => {
    const rect = toast.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })
  expect(
    await help.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), toastCenter),
  ).toBe(true)
  await help.getByRole('button', { name: '閉じる' }).click()
  await expect(help).toHaveCount(0)
  await page.setViewportSize({ width: 600, height: 420 })
  await expect(page.locator('.opponent-option:visible')).toHaveCount(6)
  await page.setViewportSize({ width: 340, height: 800 })
  await expect(page.locator('.opponent-option:visible')).toHaveCount(6)
  await page.setViewportSize({ width: 1200, height: 900 })
  await expect(page.locator('.opponent-option:visible')).toHaveCount(9)
  await expect(page.locator('.chip-key:visible')).toHaveCount(9)
  await expect(page.locator('.recent li:visible')).toHaveCount(4)
  await page.setViewportSize({ width: 375, height: 800 })
  await expect(page.locator('.chip-key:visible')).toHaveCount(0)
})

test('小窓で検索して選んだ上位 6 件以外の相手も、選択中は表示して解除できる', async ({ page }) => {
  await page.setViewportSize({ width: 300, height: 400 })
  await page.goto('/')
  await expect(page.getByText('保存済み')).toBeVisible()
  const search = page.getByRole('searchbox')
  const choice = page.getByRole('button', { name: 'クシャトリラ', exact: true })
  await expect(choice).toHaveCount(0)
  await search.fill('くしゃ')
  await choice.click()
  await expect(search).toHaveValue('')
  await expect(choice).toBeVisible()
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  for (const key of ['7', '8', '9']) {
    await page.keyboard.press(key)
    await expect(choice).toHaveAttribute('aria-pressed', 'true')
  }
  await choice.click()
  await expect(choice).toHaveCount(0)
  for (const key of ['7', '8', '9']) await page.keyboard.press(key)
  await expect(page.getByRole('region', { name: '対面情報' })).toHaveCount(0)
  await expect(page.locator('.opponent-option:visible')).toHaveCount(6)
})
