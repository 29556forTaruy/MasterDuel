import { expect, type Page, test } from '@playwright/test'

const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name })

async function noOverflow(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra).toBeLessThanOrEqual(0)
}

test('よく当たる相手は 3 タップで記録でき、分析に反映される', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/')
  await expect(page.getByText('保存済み')).toBeVisible()

  // コイン → 相手デッキ → 結果 の 3 タップ
  await page.getByRole('button', { name: '表', exact: true }).click()
  await expect(page.getByRole('button', { name: '先攻', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '天盃龍', exact: true }).click()
  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  await expect(page.getByText('勝ちを記録しました（対 天盃龍）')).toBeVisible()
  await expect(page.locator('.recent li')).toHaveCount(1)

  // 2 戦目: 結果だけ先に記録し、相手デッキを後から埋める
  await page.getByRole('button', { name: '負け', exact: true }).click()
  await expect(page.locator('.recent li')).toHaveCount(2)
  await page.getByText('相手デッキ未入力').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('相手デッキを検索').fill('らびゅ')
  await dialog.getByRole('button', { name: 'ラビュリンス', exact: true }).click()
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.locator('.recent li').first()).toContainText('ラビュリンス')
  await noOverflow(page)

  await tab(page, '分析').click()
  await expect(page.locator('.tile').first()).toContainText('50.0%')
  await expect(page.locator('.tile').first()).toContainText('1勝1敗')
  await expect(page.getByRole('rowheader', { name: '天盃龍' })).toBeVisible()
  await noOverflow(page)

  // 開き直しても記録が残る
  await page.reload()
  await tab(page, '記録').click()
  await expect(page.locator('.recent li')).toHaveCount(2)
  expect(errors).toEqual([])
})

test('取り消し・入力途中の保持・削除ができる', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '裏', exact: true }).click()
  await page.getByLabel('相手デッキを検索').fill('ゆべ')
  await page.getByRole('button', { name: 'ユベル', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: '裏', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '後攻', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'ユベル', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  await page.getByRole('button', { name: '取り消す' }).click()
  await expect(page.locator('.recent li')).toHaveCount(0)

  await page.getByRole('button', { name: '負け', exact: true }).click()
  await page.locator('.recent-row').first().click()
  await page.getByRole('dialog').getByRole('button', { name: '削除' }).click()
  await expect(page.locator('.recent li')).toHaveCount(0)
  await page.getByRole('button', { name: '元に戻す' }).click()
  await expect(page.locator('.recent li')).toHaveCount(1)
})

test('デッキとランクを設定でき、ランク戦の記録で進む', async ({ page }) => {
  await page.goto('/#prefs')
  await page.getByLabel('新しいデッキの名前').fill('試験デッキ')
  await page.getByRole('button', { name: '追加' }).first().click()
  await expect(page.getByText('使用中')).toBeVisible()
  await page.locator('label.field', { hasText: '未設定' }).locator('select').selectOption('gold')
  await noOverflow(page)
  await tab(page, '記録').click()
  await expect(page.getByText('ゴールド 5・あと 4 勝で昇格')).toBeVisible()
  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  await expect(page.getByText('ゴールド 5・あと 3 勝で昇格')).toBeVisible()
})

test('日本語は日本語フォントで描画される', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  const session = await page.context().newCDPSession(page)
  await session.send('DOM.enable')
  await session.send('CSS.enable')
  const { root } = await session.send('DOM.getDocument')
  const used = new Set<string>()
  for (const selector of ['.brand', '.btn-win', '.chip', '.field-label', '.input']) {
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId })
    for (const font of fonts) used.add(font.familyName)
  }
  expect(used.size).toBeGreaterThan(0)
  for (const name of used) {
    expect(name, `使われたフォント: ${[...used].join(', ')}`).not.toMatch(
      /wenquanyi|pingfang|yahei|simsun|simhei|noto sans (sc|tc|cjk sc|cjk tc)|heiti|songti|droid sans fallback/i,
    )
  }
})

test('対面メモを保存し、記録中は選んだ順番の方針を表示する', async ({ page }) => {
  await page.goto('/#matchups')
  await expect(page.getByText('保存済み')).toBeVisible()
  await page.getByLabel('相手デッキを検索').fill('てんぱい')
  await page.getByRole('button', { name: /天盃龍/ }).click()
  await page.getByLabel('止めどころ').fill('展開の起点を確認')
  await page.getByLabel('先攻時の方針').fill('妨害を残す')
  await page.getByLabel('後攻時の方針').fill('伏せ札を確認')
  await tab(page, '記録').click()
  await page.getByRole('button', { name: '天盃龍', exact: true }).click()
  const panel = page.getByRole('region', { name: '対面情報' })
  await expect(panel).toContainText('展開の起点を確認')
  await page.getByRole('button', { name: '先攻', exact: true }).click()
  await expect(panel).toContainText('妨害を残す')
  await expect(panel).not.toContainText('伏せ札を確認')
  await page.getByRole('button', { name: '後攻', exact: true }).click()
  await page.reload()
  await expect(panel).toContainText('伏せ札を確認')
  await expect(panel).not.toContainText('妨害を残す')
})

test('5 画面と数理ツールが画面幅に収まり、既定の初手確率が出る', async ({ page }) => {
  await page.goto('/')
  const tabs = page.getByRole('navigation').getByRole('button')
  await expect(tabs).toHaveText(['記録', '分析', '対面', 'ツール', '設定'])
  for (const name of ['記録', '分析', '対面', 'ツール', '設定']) {
    await tab(page, name).click()
    await noOverflow(page)
    if (name === 'ツール') {
      await expect(page.locator('.tile-value').filter({ hasText: '33.76%' })).toBeVisible()
      await page.getByRole('button', { name: '到達見通し', exact: true }).click()
      await expect(page.getByRole('heading', { name: '到達見通し', exact: true })).toBeVisible()
      await noOverflow(page)
    }
  }
})

test('到達見通しは目標と残り試合数の変更を反映する', async ({ page }) => {
  await page.goto('/#tools')
  await page.getByRole('button', { name: '到達見通し', exact: true }).click()
  await page.getByRole('combobox', { name: '目標のランク', exact: true }).selectOption('gold')
  await page.getByRole('combobox', { name: '目標の Tier', exact: true }).selectOption('4')
  await page.getByLabel('想定勝率（%）').fill('100')
  const result = page.locator('section').filter({ has: page.getByRole('heading', { name: '到達見通し' }) })
  await expect(result.locator('.tile-value')).toHaveText(['100.0%', '4.0 戦'])
  await page.getByLabel('1 日の試合数').fill('0')
  await expect(result.locator('.tile-value')).toHaveText(['0.0%', '4.0 戦'])
  await tab(page, '記録').click()
  await expect(page.getByText('ゴールド 5・あと 4 勝で昇格')).toHaveCount(0)
})
