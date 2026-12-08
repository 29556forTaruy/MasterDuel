const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

function randomPart(len: number): string {
  const bytes = new Uint8Array(len)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % 36]
  return out
}

/** 時刻順に並ぶ一意な id。データベースのパスに使える文字だけで作る */
export function newId(prefix: string, now: number = Date.now()): string {
  return `${prefix}${now.toString(36).padStart(9, '0')}${randomPart(6)}`
}
