import type { ModPackage } from './content'

/**
 * 在游戏里装的 mod 存在哪（v15）：浏览器的 IndexedDB（库 mc-replica-mods，和存档分开），每个 mod 一条，
 * 存的是已经解析好的 ModPackage（JSON 和 base64 的纹理），下次启动直接用，不用再解压。
 *
 * 哪些 mod 关掉了（自带的、装的都算）记在 localStorage 里，只是一串 id。
 * 这个文件也不 import 游戏模块：main.ts 启动时要先读它。
 */
export interface InstalledMod {
  id: string
  /** 装的时候的文件名（显示用） */
  file: string
  installedAt: number
  pkg: ModPackage
}

const DB = 'mc-replica-mods'
const STORE = 'mods'
const DISABLED_KEY = 'mc-replica:disabled-mods'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = f(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export const installedMods = (): Promise<InstalledMod[]> => run('readonly', (s) => s.getAll() as IDBRequest<InstalledMod[]>)
export const installMod = (m: InstalledMod): Promise<IDBValidKey> => run('readwrite', (s) => s.put(m))
export const uninstallMod = (id: string): Promise<undefined> => run('readwrite', (s) => s.delete(id))

/** 关掉的 mod */
export function disabledMods(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISABLED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function setModEnabled(id: string, enabled: boolean): void {
  const s = disabledMods()
  if (enabled) s.delete(id)
  else s.add(id)
  localStorage.setItem(DISABLED_KEY, JSON.stringify([...s]))
}

/** 出问题时：把这些 mod 全关掉 */
export function disableAll(ids: string[]): void {
  const s = disabledMods()
  for (const id of ids) s.add(id)
  localStorage.setItem(DISABLED_KEY, JSON.stringify([...s]))
}
