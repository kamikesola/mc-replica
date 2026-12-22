/// <reference lib="webworker" />
/**
 * 地形 Worker 的入口（v14）：和主线程的 main.ts 一样两步启动。
 *
 *   1. 第一条消息是 mod 列表（pool.ts 建 Worker 时发），交给 mod/content.ts
 *   2. 再加载 Worker 的本体 worker.ts（它 import 的方块表、标签、地物在加载时建好，要先知道有哪些 mod）
 *
 * 加载期间到的请求先排队，加载完按顺序处理。
 */
import { setMods, type ModPackage } from '../../mod/content'
import type { RequestMessage, ResponseMessage } from './protocol'

let handle: ((e: MessageEvent<RequestMessage>) => Promise<void>) | null = null
const queue: MessageEvent<RequestMessage>[] = []

self.onmessage = (e: MessageEvent<RequestMessage | { mods: ModPackage[] }>) => {
  if ('mods' in e.data) {
    setMods(e.data.mods)
    void import('./worker').then(
      (m) => {
        handle = m.onRequest
        for (const q of queue.splice(0)) void handle(q)
      },
      // v15：Worker 的代码没加载起来（多半是某个 mod 的问题）：之后每个请求都回这个错误，主线程不会一直等
      (err: Error) => {
        const fail = async (q: MessageEvent<RequestMessage>) => {
          const reply: ResponseMessage = { id: q.data.id, ok: false, error: `地形 Worker 没能启动：${err.message}` }
          self.postMessage(reply)
        }
        handle = fail
        for (const q of queue.splice(0)) void fail(q)
      }
    )
    return
  }
  const req = e as MessageEvent<RequestMessage>
  if (handle) void handle(req)
  else queue.push(req)
}
