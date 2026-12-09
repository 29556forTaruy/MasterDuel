export interface AiClient {
  /** この画面で利用できるか */
  available(): Promise<boolean>
  /** 指示文と選んだ画像を渡し、返答のテキストを受け取る */
  ask(input: { prompt: string; images?: Blob[] }): Promise<string>
}
