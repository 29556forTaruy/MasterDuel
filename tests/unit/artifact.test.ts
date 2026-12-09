import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('通常ビルドの単一 HTML は独立版の機能を読み込まない', () => {
  // 単体テストだけを実行した場合にも、以前のビルド結果を誤って検査しない。
  const dir = mkdtempSync(join(tmpdir(), 'md-artifact-'))
  try {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dir], { stdio: 'pipe' })
    const html = readFileSync(join(dir, 'index.html'), 'utf8')
    expect(html).toContain('<style>')
    expect(html).toMatch(/<script\b[^>]*type=["']module["'][^>]*>/i)
    expect(html).not.toMatch(/<script\b[^>]*\bsrc\s*=/i)
    expect(html).not.toMatch(/<link\b[^>]*\brel\s*=\s*["'][^"']*\b(?:manifest|icon|stylesheet)\b/i)
    expect(html).not.toContain('./data/cards.json')
    expect(html).not.toMatch(/\.download\s*=/)
    expect(html).not.toMatch(/serviceWorker\s*(?:\?\.|\.)\s*register\s*\(/)
    expect(html).not.toMatch(/["'][^"']*\bsw\.js["']/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
