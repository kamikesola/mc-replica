/// <reference lib="webworker" />
/**
 * 浏览器里的地形 Worker（入口 generate.ts 先收 mod 列表，再加载这个文件）：
 * 启动时读一次数据包、建一个 Worldgen；之后每条消息都在它上面算（handlers.ts）。
 */
import { Worldgen } from '../worldgen'
import { loadPacks } from './datapacks'
import { answer } from './handlers'
import type { RequestMessage } from './protocol'

const ready = loadPacks().then((packs) => new Worldgen(packs))

export async function onRequest(e: MessageEvent<RequestMessage>): Promise<void> {
  const [reply, transfer] = await answer(ready, e.data)
  self.postMessage(reply, { transfer })
}
