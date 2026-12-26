import { expect, test } from '@playwright/test'

const site = 'http://127.0.0.1:4174/MasterDuel/'

test('独立版を下位パスで開き、ホーム画面用の画像を読み込める', async ({ page, request }) => {
  await page.goto(site)
  const manifestURL = await page.locator('link[rel~="manifest"]').evaluate((el: HTMLLinkElement) => el.href)
  expect(new URL(manifestURL).pathname).toBe('/MasterDuel/manifest.webmanifest')
  const response = await request.get(manifestURL)
  expect(response.status()).toBe(200)
  const manifest = await response.json()
  expect(manifest).toMatchObject({ lang: 'ja', name: 'MDnote', short_name: 'MDnote', display: 'standalone' })
  expect(new URL(manifest.start_url, manifestURL).href).toBe(site)
  expect(new URL(manifest.scope, manifestURL).href).toBe(site)

  const icons: { src: string; sizes: string; purpose?: string }[] = manifest.icons
  expect(icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: '192x192' }),
      expect.objectContaining({ sizes: '512x512' }),
      expect.objectContaining({ sizes: '512x512', purpose: expect.stringContaining('maskable') }),
    ]),
  )
  const appleIcon = await page.locator('link[rel~="apple-touch-icon"]').evaluate((el: HTMLLinkElement) => el.href)
  const iconUrls = [appleIcon, ...icons.map((icon) => new URL(icon.src, manifestURL).href)]
  for (const url of new Set(iconUrls)) {
    expect(url.startsWith(site)).toBe(true)
    const image = await request.get(url)
    expect(image.status()).toBe(200)
    expect(image.headers()['content-type']).toMatch(/^image\//)
  }
})

test('独立版でオフライン中に対戦を追加し、再読み込みしても両方の対戦が残る', async ({ page, context }) => {
  await page.goto(site)
  await expect(page.getByText('保存済み', { exact: true })).toBeVisible()
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  expect(scope).toBe(site)
  await page.reload()
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toBe(new URL('sw.js', site).href)
  await page.getByRole('button', { name: '天盃龍', exact: true }).click()
  await page.getByRole('button', { name: '勝ち', exact: true }).click()
  const matches = page.locator('.recent li')
  await expect(matches).toHaveCount(1)
  await expect(page.getByText('保存済み', { exact: true })).toBeVisible()

  await context.setOffline(true)
  const result = await page.reload()
  expect(result?.fromServiceWorker()).toBe(true)
  await expect(matches).toHaveCount(1)
  await expect(matches.first()).toContainText('天盃龍')
  await page.getByRole('button', { name: '負け', exact: true }).click()
  await expect(matches).toHaveCount(2)
  await expect(page.getByText('保存済み', { exact: true })).toBeVisible()
  await page.reload()
  await expect(matches).toHaveCount(2)
  await expect(matches.first().getByRole('img', { name: '負け' })).toBeVisible()
  await expect(matches.last()).toContainText('天盃龍')
})
