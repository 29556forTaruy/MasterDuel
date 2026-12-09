import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const directory = new URL('../public/icons/', import.meta.url)
const svg = await readFile(new URL('icon.svg', directory), 'utf8')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  for (const [file, size, drawing] of [
    ['icon-192.png', 192, 192],
    ['icon-512.png', 512, 512],
    ['maskable-512.png', 512, 430],
    ['apple-touch-icon.png', 180, 180],
  ]) {
    await page.setViewportSize({ width: size, height: size })
    // マスク用は、端が切り抜かれても図柄が残るよう中央に余白を取る。
    await page.setContent(`<style>body{margin:0;background:#1b64be;display:grid;place-items:center;height:100vh}
      svg{width:${drawing}px;height:${drawing}px}</style>${svg}`)
    await page.screenshot({ path: fileURLToPath(new URL(file, directory)) })
  }
} finally {
  await browser.close()
}
