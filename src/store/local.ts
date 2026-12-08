/** 文字列の小さな保存先。送信待ちと入力途中の内容に使う */
export interface SmallStore {
  get(key: string): string | null
  /** 保存できたら true */
  set(key: string, value: string): boolean
  remove(key: string): void
}

/** localStorage は環境によって使えず例外を投げるので、必ずこの関数を通す */
export function browserSmallStore(): SmallStore {
  const mem = new Map<string, string>()
  const ls = (): Storage | null => {
    try {
      return globalThis.localStorage ?? null
    } catch {
      return null
    }
  }
  return {
    get(key) {
      try {
        return ls()?.getItem(key) ?? mem.get(key) ?? null
      } catch {
        return mem.get(key) ?? null
      }
    },
    set(key, value) {
      mem.set(key, value)
      try {
        const store = ls()
        if (!store) return false
        store.setItem(key, value)
        return true
      } catch {
        return false
      }
    },
    remove(key) {
      mem.delete(key)
      try {
        ls()?.removeItem(key)
      } catch {
        // 何もしない
      }
    },
  }
}

export function memorySmallStore(): SmallStore {
  const mem = new Map<string, string>()
  return {
    get: (key) => mem.get(key) ?? null,
    set: (key, value) => {
      mem.set(key, value)
      return true
    },
    remove: (key) => {
      mem.delete(key)
    },
  }
}

export function readJson<T>(store: SmallStore, key: string): T | null {
  const raw = store.get(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}
