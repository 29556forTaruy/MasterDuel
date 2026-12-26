import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

function gitCommit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'dev'
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * JS と CSS を index.html に内包する。
 * Claude のアーティファクトと独立版（GitHub Pages）で同じ 1 ファイルを使うため、
 * 外部スクリプトの読み込みに依存しない形にする。
 */
function inlineAssets(): Plugin {
  return {
    name: 'mdn-inline-assets',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const html = bundle['index.html']
      if (!html || html.type !== 'asset') return
      let source = String(html.source)
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk') {
          const tag = new RegExp(`<script[^>]*src="[^"]*${escapeRe(file.fileName)}"[^>]*></script>`)
          if (!tag.test(source)) continue
          const code = file.code.replace(/<\/script/gi, '<\\/script')
          source = source.replace(tag, () => `<script type="module">${code}</script>`)
          delete bundle[name]
        } else if (name.endsWith('.css')) {
          const tag = new RegExp(`<link[^>]*href="[^"]*${escapeRe(file.fileName)}"[^>]*>`)
          if (!tag.test(source)) continue
          const css = String(file.source).replace(/<\/style/gi, '<\\/style')
          source = source.replace(tag, () => `<style>${css}</style>`)
          delete bundle[name]
        }
      }
      html.source = source
    },
  }
}

function pagesAssets(): Plugin {
  return {
    name: 'mdn-pages-assets',
    apply: 'build',
    transformIndexHtml() {
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' } },
        { tag: 'link', attrs: { rel: 'icon', type: 'image/svg+xml', href: './icons/icon.svg' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: './icons/apple-touch-icon.png' } },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' } },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: 'MDnote' } },
      ]
    },
    writeBundle({ dir }) {
      if (!dir) throw new Error('独立版の出力先を確認できません')
      const file = join(dir, 'sw.js')
      const hash = createHash('sha256')
        .update(readFileSync(join(dir, 'index.html')))
        .digest('hex')
        .slice(0, 16)
      writeFileSync(file, readFileSync(file, 'utf8').replace('__MDN_BUILD__', hash))
    },
  }
}

export default defineConfig(({ mode }) => ({
  publicDir: mode === 'pages' ? 'public' : false,
  base: './',
  plugins: [inlineAssets(), mode === 'pages' && pagesAssets()],
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  define: {
    __PWA__: JSON.stringify(mode === 'pages'),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(gitCommit()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  build: {
    outDir: mode === 'pages' ? 'dist-pages' : 'dist',
    target: 'es2022',
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 200_000,
    sourcemap: false,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
}))
