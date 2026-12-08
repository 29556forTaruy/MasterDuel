import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** 中国語圏向けのフォント名。日本語の表示に使うと字形が変わるため、どこにも書かない */
const FORBIDDEN = [
  /pingfang/i,
  /heiti/i,
  /songti/i,
  /stheiti/i,
  /microsoft\s*yahei/i,
  /microsoft\s*jhenghei/i,
  /simsun/i,
  /simhei/i,
  /nsimsun/i,
  /mingliu/i,
  /dengxian/i,
  /fangsong/i,
  /kaiti/i,
  /noto\s*sans\s*(sc|tc|hk|cjk\s*(sc|tc|hk))/i,
  /noto\s*serif\s*(sc|tc|hk)/i,
  /source\s*han\s*sans\s*(sc|tc|cn|hk)/i,
  /wenquanyi/i,
  /droid\s*sans\s*fallback/i,
]

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

describe('日本語フォントの規則', () => {
  const files = [...walk('src'), 'index.html']

  it('中国語圏向けのフォント名がどこにも書かれていない', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const pattern of FORBIDDEN) expect(pattern.test(text), `${file} に ${pattern} があります`).toBe(false)
    }
  })

  it('html に lang="ja" が付いている', () => {
    expect(readFileSync('index.html', 'utf8')).toMatch(/<html[^>]*\slang="ja"/)
  })

  it('フォント指定は日本語フォントを含み、system-ui を使わない', () => {
    const css = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(f, 'utf8'))
    const declared = css.flatMap((text) =>
      [...text.matchAll(/(?:--font-ja|font-family)\s*:\s*([^;]+);/g)].map((m) => m[1] ?? ''),
    )
    expect(declared.length).toBeGreaterThan(0)
    for (const value of declared) {
      expect(value).not.toMatch(/system-ui|-apple-system|BlinkMacSystemFont/i)
      if (!value.includes('var(')) {
        expect(value).toMatch(/Hiragino Sans/)
        expect(value).toMatch(/Yu Gothic/)
        expect(value.trim()).toMatch(/sans-serif$/)
      }
    }
  })
})
