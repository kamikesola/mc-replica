import { existsSync, mkdirSync } from 'node:fs'
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { deserialize, serialize } from 'node:v8'
import type { ChunkEdits, SaveStore, WorldMeta } from '../save/store'

/**
 * 存在文件夹里的存档（v43，node 用）：和浏览器里的 IdbStore 存的是一样的东西。
 *
 *   <文件夹>/<世界>/world.json        世界信息、背包（能用记事本看）
 *   <文件夹>/<世界>/chunks/<区块>     改过的区块，一个一个文件
 *   <文件夹>/<世界>/files/...         导入的原版区域文件
 *
 * 先写到旁边的临时文件再改名：写到一半断电，旧的还在
 */
export class FolderStore implements SaveStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
  }

  /** 世界、区块的名字里可能有 : | 这样文件名不让用的字 */
  private at(world: string, ...rest: string[]): string {
    return join(this.dir, encodeURIComponent(world), ...rest)
  }
  private async put(path: string, data: string | Uint8Array): Promise<void> {
    mkdirSync(dirname(path), { recursive: true })
    await writeFile(path + '.tmp', data)
    await rename(path + '.tmp', path)
  }

  async listWorlds(): Promise<WorldMeta[]> {
    const all = await Promise.all((await readdir(this.dir)).map((n) => this.getWorld(decodeURIComponent(n))))
    return all.filter((w) => w !== undefined)
  }
  async getWorld(id: string): Promise<WorldMeta | undefined> {
    const path = this.at(id, 'world.json')
    return existsSync(path) ? (JSON.parse(await readFile(path, 'utf8')) as WorldMeta) : undefined
  }
  putWorld(w: WorldMeta): Promise<void> {
    return this.put(this.at(w.id, 'world.json'), JSON.stringify(w, null, 1))
  }
  deleteWorld(id: string): Promise<void> {
    return rm(this.at(id), { recursive: true, force: true })
  }

  async getChunks(world: string): Promise<Map<string, ChunkEdits>> {
    const dir = this.at(world, 'chunks')
    if (!existsSync(dir)) return new Map()
    const names = (await readdir(dir)).filter((n) => !n.endsWith('.tmp'))
    return new Map(await Promise.all(names.map(async (n) => [decodeURIComponent(n), deserialize(await readFile(join(dir, n))) as ChunkEdits] as const)))
  }
  async putChunks(world: string, chunks: Map<string, ChunkEdits>): Promise<void> {
    await Promise.all([...chunks].map(([k, v]) => this.put(this.at(world, 'chunks', encodeURIComponent(k)), serialize(v))))
  }

  async getFile(world: string, path: string): Promise<ArrayBuffer | undefined> {
    const p = this.at(world, 'files', path)
    if (!existsSync(p)) return undefined
    const b = await readFile(p)
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  }
  putFile(world: string, path: string, data: ArrayBuffer): Promise<void> {
    return this.put(this.at(world, 'files', path), new Uint8Array(data))
  }
  async listFiles(world: string): Promise<string[]> {
    const dir = this.at(world, 'files')
    if (!existsSync(dir)) return []
    const all = await readdir(dir, { recursive: true, withFileTypes: true })
    return all.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)).split('\\').join('/'))
  }
}
