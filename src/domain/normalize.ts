/** 検索用に文字をそろえる（カタカナ → ひらがな、小文字、記号と空白を除く） */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・\-ー_.@＠]/g, '')
}
