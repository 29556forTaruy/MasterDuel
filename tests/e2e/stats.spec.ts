import { expect, test } from '@playwright/test'
import { makeMatch } from '../unit/helpers'

test('過去の記録を読み込み、デッキを絞っても同じ環境で比較できる', async ({ page }) => {
  const now = Date.now()
  const matches = Array.from({ length: 30 }, (_, i) => {
    const ts = now - (30 - i) * 60_000
    return makeMatch({
      id: `試験-${i}`,
      ts,
      deck: i < 15 ? 'a' : 'b',
      turn: i % 2 === 0 ? 'first' : 'second',
      result: i % 3 === 0 ? 'loss' : 'win',
    })
  })
  const file = {
    app: 'md-senseki-note',
    schema: 1,
    decks: ['a', 'b'].map((id) => ({ id, name: `試験デッキ${id}`, createdAt: 1, u: 1 })),
    matches,
  }
  await page.goto('/#prefs')
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({
    name: '試験.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  })
  await page.getByRole('dialog').getByRole('button', { name: '読み込む' }).click()
  await page.getByRole('navigation').getByRole('button', { name: '分析' }).click()
  await page.getByLabel('期間').selectOption('all')
  await expect(page.getByText('先後標準化勝率', { exact: true })).toBeVisible()
  const tilt = page.locator('section').filter({ has: page.getByRole('heading', { name: '調子', exact: true }) })
  await expect(tilt.getByRole('table')).toHaveCount(3)
  await page.getByRole('combobox', { name: '使用デッキ', exact: true }).selectOption('a')
  await expect(tilt).toContainText('30 戦')
  await expect(tilt.getByRole('table')).toHaveCount(0)
  const comparison = page.locator('section').filter({ has: page.getByRole('heading', { name: 'デッキ比較' }) })
  await expect(comparison.getByRole('table')).toContainText('試験デッキa')
  await expect(comparison.getByRole('table')).toContainText('試験デッキb')
})

test('DC 2nd の使用デッキを絞っても直前の対戦との差で DP を集計する', async ({ page }) => {
  const now = Date.now()
  const matches = [
    makeMatch({ mode: 'dc2', ts: now - 180_000, deck: 'b', score: 1000 }),
    makeMatch({ mode: 'dc2', ts: now - 120_000, deck: 'a', score: 2500 }),
    makeMatch({ mode: 'dc2', ts: now - 60_000, deck: 'b', score: 3600 }),
    makeMatch({ mode: 'dc2', ts: now, deck: 'a', score: 2700, result: 'loss' }),
  ]
  const file = {
    app: 'md-senseki-note',
    schema: 1,
    decks: ['a', 'b'].map((id) => ({ id, name: `試験デッキ${id}`, createdAt: 1, u: 1 })),
    matches,
  }
  await page.goto('/#prefs')
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({
    name: '試験.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  })
  await page.getByRole('dialog').getByRole('button', { name: '読み込む' }).click()
  await page.getByRole('navigation').getByRole('button', { name: '分析' }).click()
  await page.getByLabel('期間').selectOption('all')
  await page.getByLabel('モード').selectOption('dc2')
  await page.getByRole('combobox', { name: '使用デッキ', exact: true }).selectOption('a')
  const table = page.getByRole('table', { name: 'コイントスと勝敗ごとの平均 DP 増減' })
  await expect(table.getByRole('cell', { name: '+1500（1 戦）', exact: true })).toBeVisible()
  await expect(table.getByRole('cell', { name: '−900（1 戦）', exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '使用デッキ', exact: true }).selectOption('b')
  await expect(table.getByRole('cell', { name: '+1100（1 戦）', exact: true })).toBeVisible()
  await expect(table.getByRole('cell', { name: '—（0 戦）', exact: true })).toHaveCount(3)
})
