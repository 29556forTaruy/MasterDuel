import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { convertCards } from '../src/cards/convert.ts'

const source = 'https://raw.githubusercontent.com/DawnbrandBots/yaml-yugi/aggregate/cards.json'
const directory = fileURLToPath(new URL('../public/data/', import.meta.url))
const output = join(directory, 'cards.json')
const staging = await mkdtemp(join(tmpdir(), 'md-cards-'))
const pending = join(directory, `cards-${process.pid}.json`)
try {
  const raw = join(staging, 'source.json')
  execFileSync('curl', [
    '--fail',
    '--silent',
    '--show-error',
    '--location',
    '--proto',
    '=https',
    '--connect-timeout',
    '15',
    '--max-time',
    '180',
    '--retry',
    '2',
    '--output',
    raw,
    source,
  ])
  const cards = convertCards(JSON.parse(await readFile(raw, 'utf8')))
  if (!cards.length) throw new Error('日本語名のある収録カードを抽出できませんでした')
  const data = JSON.stringify({ v: 1, source, builtAt: new Date().toISOString(), cards })
  await mkdir(directory, { recursive: true })
  await writeFile(pending, data)
  await rename(pending, output)
  console.log(`カード名 ${cards.length} 件（${Buffer.byteLength(data)} バイト）を出力しました。`)
} catch (error) {
  await rm(output, { force: true })
  console.warn(`カード名の準備に失敗しました。カード機能を省いて配信します。${error.message}`)
} finally {
  await rm(pending, { force: true })
  await rm(staging, { recursive: true, force: true })
}
