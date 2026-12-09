import { signal } from '@preact/signals'
import { useEffect } from 'preact/hooks'
import { claudeApi } from '../ui/app'
import type { Card } from './convert'
import { type CardIndex, indexCards } from './search'

const catalog = signal<CardIndex | null>(null)
export const cardDataMissing = signal(false)
let loading: Promise<void> | undefined

function isCard(value: unknown): value is Card {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    typeof value[0] === 'string' &&
    !!value[0] &&
    typeof value[1] === 'string' &&
    ['m', 's', 't'].includes(value[2])
  )
}

async function load() {
  try {
    // アーティファクト版では、ページと一緒に公開したファイルを相対パスで読む。
    const response = await fetch(
      './data/cards.json',
      claudeApi() ? undefined : { mode: 'same-origin', redirect: 'error' },
    )
    if (!response.ok) throw new Error('カードデータを取得できません')
    const data = await response.json()
    if (data?.v !== 1 || !Array.isArray(data.cards) || !data.cards.length || !data.cards.every(isCard)) {
      throw new Error('カードデータの形式を確認してください')
    }
    catalog.value = indexCards(data.cards)
  } catch {
    cardDataMissing.value = true
  }
}

/**
 * カードを使う画面が初めて開かれた時だけ読み込む。
 * 独立版は配信元から、アーティファクト版は一緒に公開したファイルから読む。
 */
export function useCardCatalog(needed = true) {
  useEffect(() => {
    if (needed && (__PWA__ || claudeApi() !== null) && !loading) loading = load()
  }, [needed])
  return catalog.value
}
