import { claudeApi } from '../ui/app'
import { type AiClient, AiError } from './client'

interface Sample {
  (input: string, options?: { images?: Blob[]; cache?: boolean }): Promise<{ text: string; truncated: boolean }>
  limits(): Promise<{ images?: { maxCount: number } }>
}

/** Claude のアーティファクトの中でだけ使える。独立版では null */
async function sample(): Promise<Sample | null> {
  const api = claudeApi()
  if (!api) return null
  try {
    return (await api.use('sample')) as Sample | null
  } catch {
    return null
  }
}

/** 失敗の種類ごとの説明。ここにない種類は一時的な失敗として扱う */
const MESSAGES: Record<string, string> = {
  not_granted: 'Claude の利用が許可されていません。',
  sampling_disabled: 'このアカウントでは Claude を利用できません。',
  not_declared: 'この画面では Claude を利用できません。',
  capability_disabled: 'この画面では Claude を利用できません。',
  capability_removed: 'この画面では Claude を利用できません。',
  images_unavailable: 'この画面では画像を送れません。',
  image_rejected: '画像を受け付けられませんでした。JPEG か PNG の画像を、枚数を減らしてお試しください。',
  rate_limited: '利用が集中しているか、利用枠の上限に達しています。時間をおいてお試しください。',
  session_expired: 'Claude にもう一度サインインしてからお試しください。',
  refused: 'この内容には Claude が答えられませんでした。内容を変えてお試しください。',
  empty_completion: '返答を受け取れませんでした。内容を減らしてお試しください。',
  prompt_too_large: '送る内容が長すぎます。内容を減らしてお試しください。',
}

export const aiClient: AiClient = {
  async available(images = false) {
    const ask = await sample()
    if (!ask) return false
    if (!images) return true
    try {
      return !!(await ask.limits()).images
    } catch {
      return false
    }
  },
  async ask({ prompt, images }) {
    const ask = await sample()
    if (!ask) throw new AiError('この環境では Claude を利用できません。')
    try {
      // 毎回、押した時点の内容で問い合わせる（以前の返答を使い回さない）。
      const { text } = await ask(prompt, images?.length ? { images, cache: false } : { cache: false })
      return text
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code
      throw new AiError(
        (typeof code === 'string' && MESSAGES[code]) ||
          'Claude から返答を受け取れませんでした。もう一度お試しください。',
      )
    }
  },
}
