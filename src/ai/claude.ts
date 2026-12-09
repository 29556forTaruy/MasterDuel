import type { AiClient } from './client'

// 本物の接続は別途行う
export const aiClient: AiClient = {
  async available() {
    return false
  },
  async ask() {
    throw new Error('この環境では Claude を利用できません。')
  },
}
