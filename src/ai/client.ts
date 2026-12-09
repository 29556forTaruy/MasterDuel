export interface AiClient {
  /** この画面で利用できるか。images が true なら、画像を送れるかも確かめる */
  available(images?: boolean): Promise<boolean>
  /** 指示文と選んだ画像を渡し、返答のテキストを受け取る */
  ask(input: { prompt: string; images?: Blob[] }): Promise<string>
}

/** 利用者にそのまま見せてよい説明を持つ失敗 */
export class AiError extends Error {}
