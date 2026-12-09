import { expect, type Page, test } from '@playwright/test'

// アーティファクト版（単一 HTML）に、Claude の枠が渡す窓口の代役を入れて確かめる。
const cards = [
  ['試験の光', 'しけんのひかり', 'm'],
  ['試験の盾', 'しけんのたて', 's'],
]

interface Options {
  images?: boolean
  fail?: string
}

async function open(page: Page, hash: string, { images = true, fail = '' }: Options = {}) {
  await page.addInitScript(
    ({ images, fail }) => {
      const calls: { input: string; images: number }[] = []
      const sample = Object.assign(
        async (input: string, options?: { images?: Blob[] }) => {
          calls.push({ input, images: options?.images?.length ?? 0 })
          if (fail) throw { code: fail, message: 'developer message' }
          return {
            text: options?.images?.length
              ? '読み取り結果：\n[{"result":"win","turn":"first","coin":"heads","opp":"天盃龍","score":null}]'
              : '先攻の展開が安定していました。',
            truncated: false,
          }
        },
        { limits: async () => (images ? { images: { maxCount: 5 } } : {}) },
      )
      Object.assign(window, {
        __calls: calls,
        claude: { use: async (name: string) => (name === 'sample' ? sample : null) },
      })
    },
    { images, fail },
  )
  await page.route('**/data/cards.json', (route) => route.fulfill({ json: { v: 1, cards } }))
  await page.goto(`/${hash}`)
}

const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __calls: { input: string; images: number }[] }).__calls)

test('アーティファクト版で画面写真を取り込み、振り返りを受け取れる', async ({ page }) => {
  await open(page, '#prefs')
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: '画面写真から取り込む' }).click()
  await dialog.getByRole('button', { name: '同意して画像を選ぶ' }).click()
  await dialog
    .getByLabel('対戦履歴の画像', { exact: false })
    .setInputFiles({ name: '見本.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) })
  expect(await calls(page)).toHaveLength(0)
  await dialog.getByRole('button', { name: '選んだ画像を読み取る' }).click()
  await expect(dialog.getByText(/読み取った 1 件/)).toBeVisible()
  expect(await calls(page)).toMatchObject([{ images: 1 }])
  await dialog.getByRole('button', { name: '記録する', exact: true }).click()

  const nav = page.getByRole('navigation')
  await nav.getByRole('button', { name: '記録' }).click()
  await expect(page.locator('.recent li')).toContainText('天盃龍')
  await nav.getByRole('button', { name: '分析' }).click()
  await page.getByRole('button', { name: '今のセッションを振り返る' }).click()
  await dialog.getByRole('button', { name: '同意して振り返りを作成' }).click()
  await expect(dialog.getByText('先攻の展開が安定していました。')).toBeVisible()
  const sent = await calls(page)
  expect(sent).toHaveLength(2)
  expect(sent[1]).toMatchObject({ images: 0 })
  expect(sent[1]?.input).toContain('天盃龍、先攻、勝ち')
})

test('画像を送れない時は取り込みの入口だけを隠す', async ({ page }) => {
  await open(page, '#prefs', { images: false })
  await expect(page.getByRole('heading', { name: '接続診断' })).toBeVisible()
  await expect(page.getByRole('button', { name: '画面写真から取り込む' })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: '分析' }).click()
  await expect(page.getByRole('button', { name: '今のセッションを振り返る' })).toBeVisible()
})

test('利用枠の上限などの失敗は、理由を日本語で伝える', async ({ page }) => {
  await open(page, '#prefs', { fail: 'rate_limited' })
  await page.getByRole('button', { name: '画面写真から取り込む' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '同意して画像を選ぶ' }).click()
  await dialog
    .getByLabel('対戦履歴の画像', { exact: false })
    .setInputFiles({ name: '見本.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) })
  await dialog.getByRole('button', { name: '選んだ画像を読み取る' }).click()
  await expect(dialog.getByRole('alert')).toContainText('時間をおいてお試しください')
  await expect(dialog.getByRole('alert')).not.toContainText('developer')
})

test('アーティファクト版でも、一緒に公開したカードデータでデッキリストを作れる', async ({ page }) => {
  await open(page, '#prefs')
  await page.getByLabel('新しいデッキの名前').fill('検証用デッキ')
  await page.getByLabel('新しいデッキの名前').press('Enter')
  await page.getByRole('button', { name: 'デッキリスト', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '検証用デッキのデッキリスト' })
  await editor.getByLabel('追加するカードを検索').fill('しけんのた')
  await editor.getByRole('button', { name: '試験の盾', exact: true }).click()
  await expect(editor.getByLabel('試験の盾の枚数')).toHaveValue('1')
})
