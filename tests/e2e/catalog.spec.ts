import { expect, type Page, test } from '@playwright/test'

const site = 'http://127.0.0.1:4174/MasterDuel/'
const cards = [
  ['試験の光', 'しけんのひかり', 'm'],
  ['試験の盾', 'しけんのたて', 's'],
  ['試験の煙', 'しけんのけむり', 't'],
]

// テストごとの配信内容を確実に使い、自動検査で外部のカードデータを必要としない。
test.use({ serviceWorkers: 'block' })

async function openNote(page: Page) {
  await page.getByRole('navigation').getByRole('button', { name: '対面', exact: true }).click()
  await page.getByLabel('相手デッキを検索').fill('天盃龍')
  await page.getByRole('button', { name: /^天盃龍/ }).click()
  return page.getByRole('textbox', { name: '警戒するカード' })
}

test('デッキリストを保存し、カードの枚数を初手確率に反映して対面メモを補完できる', async ({ page }) => {
  await page.route(`${site}data/cards.json`, (route) => route.fulfill({ json: { v: 1, cards } }))
  await page.goto(`${site}#prefs`)
  await expect(page.getByText('保存済み', { exact: true })).toBeVisible()
  await page.getByLabel('新しいデッキの名前').fill('検証用デッキ')
  await page.getByLabel('新しいデッキの名前').press('Enter')
  await page.getByRole('button', { name: 'デッキリスト', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '検証用デッキのデッキリスト' })
  await editor.getByLabel('カード名を貼り付け').fill('試験の光 ×２\n3 試験の盾\n試験のけむ')
  await editor.getByRole('button', { name: '貼り付けた行を追加' }).click()
  await expect(editor.getByRole('heading', { name: '見つからない行' })).toBeVisible()
  await editor.getByRole('button', { name: '試験の煙', exact: true }).click()
  await expect(editor.getByLabel('試験の煙の枚数')).toHaveValue('1')
  await editor.getByLabel('追加するカードを検索').fill('しけんのひ')
  await editor.getByRole('button', { name: '試験の光', exact: true }).click()
  await expect(editor.getByLabel('試験の光の枚数')).toHaveValue('3')
  await editor.getByRole('button', { name: 'リストを保存' }).click()
  await expect(page.getByText('デッキリストを保存しました')).toBeVisible()
  await expect(page.getByText('保存済み', { exact: true })).toBeVisible()
  await page.reload()

  await page.getByRole('navigation').getByRole('button', { name: 'ツール' }).click()
  await page.getByRole('button', { name: 'デッキから読み込む' }).click()
  const assign = page.getByRole('dialog')
  await assign.getByRole('combobox', { name: '試験の光（3 枚）' }).selectOption({ label: '初動札' })
  await assign.getByRole('button', { name: '枚数を反映' }).click()
  await expect(page.getByLabel('デッキ枚数', { exact: true })).toHaveValue('7')
  await expect(page.getByLabel('初動札の枚数', { exact: true })).toHaveValue('3')
  await expect(page.getByText('100.00%', { exact: true }).first()).toBeVisible()

  const caution = await openNote(page)
  await caution.fill('注意：しけんのた')
  const suggestions = page.getByRole('group', { name: '警戒するカードの候補' })
  await suggestions.getByRole('button', { name: '試験の盾', exact: true }).click()
  await expect(caution).toHaveValue('注意：試験の盾')
  await caution.press('Tab')
  await page.getByRole('navigation').getByRole('button', { name: '記録' }).click()
  await expect(await openNote(page)).toHaveValue('注意：試験の盾')
})

test('カードデータを取得できない時は保存済みリストがあっても入口を隠し、手入力を使える', async ({ page }) => {
  await page.route(`${site}data/cards.json`, (route) => route.fulfill({ status: 404 }))
  await page.goto(`${site}#prefs`)
  await expect(page.getByText(/カード機能は使えません/)).toBeVisible()
  await expect(page.getByText('保存済み', { exact: true })).toBeVisible()
  const sample = {
    app: 'md-senseki-note',
    schema: 1,
    profile: { schema: 1, activeDeck: 'demo', mode: 'ranked', headsTurn: 'first', u: Date.now() },
    decks: [{ id: 'demo', name: '保存済みデッキ', u: 1, createdAt: 1, list: [{ name: '試験の盾', n: 3 }] }],
  }
  await page.locator('input[type=file]').setInputFiles({
    name: '試験.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sample)),
  })
  await page.getByRole('dialog').getByRole('button', { name: '読み込む', exact: true }).click()
  await expect(page.locator('li').filter({ hasText: '保存済みデッキ' })).toContainText('使用中')
  await expect(page.getByRole('button', { name: 'デッキリスト' })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'ツール' }).click()
  await expect(page.getByRole('heading', { name: '初手確率' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'デッキから読み込む' })).toHaveCount(0)
  const caution = await openNote(page)
  await caution.fill('候補なしでも入力できる')
  await expect(caution).toHaveValue('候補なしでも入力できる')
  await expect(page.getByRole('group', { name: '警戒するカードの候補' })).toHaveCount(0)
})

test('カード一覧にない名前も、そのままデッキリストに追加できる', async ({ page }) => {
  await page.route(`${site}data/cards.json`, (route) => route.fulfill({ json: { v: 1, cards } }))
  await page.goto(`${site}#prefs`)
  await expect(page.getByText('保存済み', { exact: true })).toBeVisible()
  await page.getByLabel('新しいデッキの名前').fill('新弾デッキ')
  await page.getByLabel('新しいデッキの名前').press('Enter')
  await page.getByRole('button', { name: 'デッキリスト', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '新弾デッキのデッキリスト' })
  await editor.getByLabel('カード名を貼り付け').fill('一覧にない新カード x3')
  await editor.getByRole('button', { name: '貼り付けた行を追加' }).click()
  await editor.getByRole('button', { name: 'この名前のまま追加' }).click()
  await expect(editor.getByLabel('一覧にない新カードの枚数')).toHaveValue('3')
  await editor.getByLabel('追加するカードを検索').fill('もう一枚の新カード')
  await editor.getByRole('button', { name: '「もう一枚の新カード」のまま追加' }).click()
  await expect(editor.getByLabel('もう一枚の新カードの枚数')).toHaveValue('1')
  await editor.getByRole('button', { name: 'リストを保存' }).click()
  await expect(page.getByText('デッキリストを保存しました')).toBeVisible()
})
