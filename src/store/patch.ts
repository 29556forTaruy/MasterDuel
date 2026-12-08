export type Json = Record<string, unknown>

export function isPlainObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * マージ更新。入れ子のオブジェクトは再帰的にマージし、それ以外（配列を含む）は丸ごと置き換える。
 * Claude 版データベースの update と同じ規則にそろえてある。元のオブジェクトは変更しない。
 */
export function mergeInto(target: Json | undefined, patch: Json): Json {
  const out: Json = { ...(target ?? {}) }
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key]
    out[key] = isPlainObject(value) && isPlainObject(current) ? mergeInto(current, value) : clone(value)
  }
  return out
}

/** JSON として安全な深いコピー */
export function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => clone(v)) as unknown as T
  if (isPlainObject(value)) {
    const out: Json = {}
    for (const [k, v] of Object.entries(value)) out[k] = clone(v)
    return out as T
  }
  return value
}

/** undefined を取り除く（データベースは undefined を保存できない） */
export function stripUndefined<T extends Json>(value: T): T {
  const out: Json = {}
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue
    out[k] = isPlainObject(v) ? stripUndefined(v) : v
  }
  return out as T
}
