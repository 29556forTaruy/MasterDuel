import { type KvBackend, LocalDocStore } from './docstore'
import { type Json, mergeInto } from './patch'

// 改名前の値。変えると端末に保存済みの戦績が見えなくなる。
const DB_NAME = 'md-senseki-note'
const STORE = 'docs'

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function openDb(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('IndexedDB を開けません（他のタブが使用中）'))
  })
}

export class IdbBackend implements KvBackend {
  constructor(private readonly db: IDBDatabase) {}

  get(path: string): Promise<Json | undefined> {
    return request(this.db.transaction(STORE, 'readonly').objectStore(STORE).get(path))
  }

  async list(prefix: string): Promise<{ path: string; data: Json }[]> {
    const store = this.db.transaction(STORE, 'readonly').objectStore(STORE)
    const range = IDBKeyRange.bound(prefix, `${prefix}￿`)
    const [keys, values] = await Promise.all([request(store.getAllKeys(range)), request(store.getAll(range))])
    return keys.map((key, i) => ({ path: String(key), data: values[i] as Json }))
  }

  put(path: string, data: Json): Promise<void> {
    return this.write((store) => store.put(data, path))
  }

  merge(path: string, patch: Json): Promise<void> {
    // タブごとのキューの外でも直列化されるよう、読み取った文書を同じトランザクションで更新する。
    return this.write((store) => {
      const read = store.get(path)
      read.onsuccess = () => store.put(mergeInto(read.result, patch), path)
    })
  }

  private write(apply: (store: IDBObjectStore) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE, 'readwrite')
      apply(tx.objectStore(STORE))
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  }
}

/**
 * IndexedDB の文書ストアを開く。別のタブでの変更は BroadcastChannel で受け取り、
 * 監視中の文書を読み直す。IndexedDB が使えない環境では null を返す。
 */
export async function openIdbStore(
  factory: IDBFactory | undefined = globalThis.indexedDB,
  name: string = DB_NAME,
): Promise<LocalDocStore | null> {
  if (!factory) return null
  try {
    const db = await openDb(factory, name)
    const store = new LocalDocStore('idb', new IdbBackend(db))
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(`${name}:docs`)
      const originalMerge = store.merge.bind(store)
      store.merge = async (path, patch) => {
        await originalMerge(path, patch)
        channel.postMessage(path)
      }
      channel.onmessage = (event) => {
        if (typeof event.data === 'string') void store.notify(event.data)
      }
    }
    return store
  } catch {
    return null
  }
}

/** 端末のブラウザに「消さないでほしい」と伝える。結果は保証されない */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}
