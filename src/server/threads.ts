import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import { mods } from '../mod/content'
import { HandCrew } from '../terrain/worker/crew'
import type { ResponseMessage } from '../terrain/worker/protocol'

/** node 里的一组地形线程（v43），和浏览器里的 WorkerPool 干一样的活 */
export class ThreadCrew extends HandCrew {
  private readonly workers: Worker[] = []

  constructor(
    count = Math.max(1, Math.min(4, availableParallelism() - 1)),
    /** 不用 datapacks/ 里的（和 npm run build:public 打包的网页一样） */
    plain = false
  ) {
    super()
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL('./thread.ts', import.meta.url), { workerData: { mods: mods(), plain }, execArgv: ['--import', 'tsx'] })
      w.on('message', (msg: ResponseMessage) => this.done(msg))
      w.on('error', (e: Error) => {
        console.error('地形线程出错了', e)
        this.fail(e)
      })
      this.workers.push(w)
      this.add({ post: (msg) => w.postMessage(msg) })
    }
  }

  /** 收工：不关的话 node 不会退出 */
  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()))
  }
}
