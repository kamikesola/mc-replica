/**
 * node 里的一个地形线程（v43）：和浏览器里的 Worker（terrain/worker/generate.ts）一样两步启动，
 * 先收 mod 列表，再加载方块表和生成的代码。加载期间到的请求在 port 里排着。
 */
import { parentPort, workerData } from 'node:worker_threads'
import { setMods, type ModPackage } from '../mod/content'
import { packsOnDisk } from './files'
import type { RequestMessage } from '../terrain/worker/protocol'

const { mods, plain } = workerData as { mods: ModPackage[]; plain: boolean }
setMods(mods)
const [{ Worldgen }, { answer }] = await Promise.all([import('../terrain/worldgen'), import('../terrain/worker/handlers')])
const ready = Promise.resolve(new Worldgen(packsOnDisk(mods, plain)))

parentPort!.on('message', async (msg: RequestMessage) => {
  const [reply, transfer] = await answer(ready, msg)
  parentPort!.postMessage(reply, transfer as ArrayBuffer[])
})
