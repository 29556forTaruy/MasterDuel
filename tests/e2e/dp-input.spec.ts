import { expect, type Page, test } from '@playwright/test'
import { makeMatch } from '../unit/helpers'

const dp = (page: Page) => page.getByRole('textbox', { name: /対戦後のDP/ })
const recent = (page: Page) => page.locator('.recent li')
const warning = (page: Page) => page.getByRole('dialog', { name: 'DPを確認してください' })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.getByLabel('モード').selectOption('dc2')
})

test('不正な DP では下書きを残し、全角で入力した桁区切りのある DP は整数で保存する', async ({ page }) => {
  const score = dp(page)
  await expect(score).toHaveAttribute('inputmode', 'numeric')
  await page.getByRole('button', { name: '表', exact: true }).click()
  for (const value of ['-200', '12.5', '1e5', '0x10', '2,00', '2OOO']) {
    await score.fill(value)
    await page.getByRole('button', { name: '勝ち', exact: true }).click()
    await expect(score).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(score).toHaveValue(value)
    await expect(recent(page)).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: '表', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await score.fill('　２，０００　')
  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  await expect(score).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.reload()
  await expect(recent(page)).toContainText('2000')
})

test('入力中・変換中は記録せず、W と L でも DP を検証し、正常な記録は Z で取り消せる', async ({ page }) => {
  const score = dp(page)
  await score.pressSequentially('wl')
  await expect(score).toHaveValue('wl')
  await score.fill('100')
  await score.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await score.blur()
  await page.locator('body').dispatchEvent('keydown', { key: 'w', isComposing: true })
  await expect(recent(page)).toHaveCount(0)
  for (const key of ['w', 'l']) {
    await score.fill(key === 'w' ? '1e5' : '-200')
    await score.blur()
    await page.keyboard.press(key)
    await expect(score).toHaveAttribute('aria-invalid', 'true')
    await expect(recent(page)).toHaveCount(0)
  }
  await score.fill('２２００')
  await score.blur()
  await page.keyboard.press('w')
  await expect(recent(page)).toContainText('2200')
  await page.keyboard.press('z')
  await expect(recent(page)).toHaveCount(0)
  await page.keyboard.press('l')
  await expect(recent(page)).toContainText('×')
  await expect(recent(page).locator('.recent-sub')).toHaveText(/DC 2nd$/)
})

test('勝って DP が減った場合と負けて増えた場合は、入力に戻るかそのまま記録するかを選べる', async ({ page }) => {
  const score = dp(page)
  await score.fill('2,000')
  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  await score.fill('1500')
  await score.blur()
  await page.keyboard.press('w')
  const dialog = warning(page)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('l')
  await expect(recent(page)).toHaveCount(1)
  await page.keyboard.press('z')
  await expect(recent(page)).toContainText('2000')
  await dialog.getByRole('button', { name: '入力に戻る' }).click()
  await expect(score).toHaveValue('1500')
  await score.fill('2500')
  await page.getByRole('button', { name: '負け', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(recent(page)).toHaveCount(1)
  await dialog.getByRole('button', { name: 'このまま記録' }).click()
  await expect(recent(page)).toHaveCount(2)
  await expect(recent(page).first()).toContainText('2500')
  await expect(recent(page).first()).toContainText('×')
})

test('編集では対戦当時のモードと直前の DP を使い、不正な値は既存の記録に上書きしない', async ({ page }) => {
  for (const [value, result] of [
    ['2000', '勝ち'],
    ['3000', '勝ち'],
    ['1000', '負け'],
  ] as const) {
    await dp(page).fill(value)
    await page.getByRole('button', { name: result, exact: true }).click()
  }
  await page.getByLabel('モード').selectOption('rating')
  const row = recent(page).nth(1)
  await row.getByRole('button').click()
  const edit = page.getByRole('dialog', { name: /の対戦/ })
  const save = edit.getByRole('button', { name: '保存', exact: true })
  await dp(page).dispatchEvent('keydown', { key: 'Escape', isComposing: true })
  await expect(edit).toBeVisible()
  await dp(page).fill('12.5')
  await save.click()
  await expect(edit.getByRole('alert')).toBeVisible()
  await expect(dp(page)).toHaveValue('12.5')
  await expect(row).toContainText('3000')
  // 2 戦目の勝利後に 1500 なら、最新値 1000 からは増加だが、直前値 2000 からは減少する。
  await dp(page).fill('１，５００')
  await save.click()
  await expect(warning(page)).toBeVisible()
  await expect(row).toContainText('3000')
  await page.keyboard.press('Escape')
  await expect(edit).toBeVisible()
  await expect(dp(page)).toHaveValue('１，５００')
  await save.click()
  await warning(page).getByRole('button', { name: 'このまま保存' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(row).toContainText('1500')
  await expect(recent(page)).toHaveCount(3)
})

test('モード切替で DP とレートを混ぜず、小数のレートは新規記録も編集もできる', async ({ page }) => {
  const mode = page.getByLabel('モード')
  await dp(page).fill('2400')
  await mode.selectOption('rating')
  const rate = page.getByRole('textbox', { name: /対戦後のレート/ })
  await expect(rate).toHaveValue('')
  await expect(rate).toHaveAttribute('inputmode', 'decimal')
  await rate.fill('1500.75')
  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  await expect(recent(page)).toContainText('1500.75')
  await rate.fill('1555')
  await mode.selectOption('dc2')
  await expect(dp(page)).not.toHaveValue('1555')
  await recent(page).getByRole('button').click()
  await rate.fill('1499.25')
  await page.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click()
  await expect(recent(page)).toContainText('1499.25')
})

test('旧版の送信待ちに負の DP があってもメモだけ更新でき、後で DP を訂正できる', async ({ page }) => {
  // 新しい入力規則を経由せず、旧版を閉じた時点の送信待ちを再現する。
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.evaluate(
    (m) => {
      const path = `log/${m.season}/${m.day}~legacy`
      const patch = { day: m.day, season: m.season, m: { [m.id]: m } }
      localStorage.setItem('mdn:outbox', JSON.stringify([{ path, patch }]))
    },
    makeMatch({ ts: Date.now(), mode: 'dc2', score: -200 }),
  )
  await page.reload()
  await expect(recent(page)).toContainText('-200')
  const edit = page.getByRole('dialog', { name: /の対戦/ })
  const memo = edit.getByLabel('メモ', { exact: true })
  const save = edit.getByRole('button', { name: '保存', exact: true })
  await recent(page).getByRole('button').click()
  await memo.fill('DP は後で確認します')
  await save.click()
  await expect(edit).toHaveCount(0)
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.reload()
  await expect(recent(page)).toContainText('-200')
  await recent(page).getByRole('button').click()
  await expect(memo).toHaveValue('DP は後で確認します')
  await edit.getByRole('textbox', { name: /対戦後のDP/ }).fill('２，２００')
  await save.click()
  await expect(recent(page)).toContainText('2200')
})

test('独立版でオフライン時の誤入力を残し、未記録をまたいで警告せず、0 DP も保持する', async ({ page, context }) => {
  await page.goto('http://127.0.0.1:4174/MasterDuel/')
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.getByLabel('モード').selectOption('dc2')
  const win = page.getByRole('button', { name: '勝ち', exact: true })
  await dp(page).fill('２０００')
  await win.click()
  await win.click()
  await expect(dp(page)).toHaveAttribute('placeholder', '')
  await dp(page).fill('1,00')
  await win.click()
  const alert = page.getByRole('alert')
  await expect(alert).toBeVisible()
  await expect(dp(page)).toBeFocused()
  expect(
    await alert.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.bottom - 4))
    }),
  ).toBe(true)
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.reload()
  await expect(dp(page)).toHaveValue('1,00')
  await expect(recent(page)).toHaveCount(2)
  await dp(page).fill('０')
  await win.click()
  await expect(warning(page)).toHaveCount(0)
  await expect(recent(page)).toHaveCount(3)
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.reload()
  await expect(dp(page)).toHaveAttribute('placeholder', '前回 0')
  await expect(recent(page).first().locator('.recent-sub')).toHaveText(/DC 2nd・0$/)
})
