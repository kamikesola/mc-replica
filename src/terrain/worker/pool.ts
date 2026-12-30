import type { ResponseMessage } from './protocol'
import GenerateWorker from './generate?worker'
import { mods } from '../../mod/content'
import { HandCrew } from './crew'

/**
 * 浏览器里的一组地形 Worker。原项目只有一个；这里开多个（CPU 核数 - 1，最多 4 个），区块可以并行生成
 */
export default class WorkerPool extends HandCrew {
  constructor(count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))) {
    super()
    for (let i = 0; i < count; i++) {
      const worker = new GenerateWorker()
      worker.onmessage = (e: MessageEvent<ResponseMessage>) => this.done(e.data)
      // v14：第一条消息是 mod 列表，Worker 收到以后才加载方块表（见 generate.ts）
      worker.postMessage({ mods: mods() })
      this.add({ post: (msg) => worker.postMessage(msg) })
    }
  }
}
