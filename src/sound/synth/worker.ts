import { make, type Clip } from './index'

/** 合成放在 Worker 里：长的（传送门、打雷）要算上百毫秒，在主线程算画面会顿一下 */
export interface Order {
  n: number
  id: string
  variant: number
}
export interface Done {
  n: number
  clip: Clip | null
}

self.addEventListener('message', (e: MessageEvent<Order>) => {
  const { n, id, variant } = e.data
  const clip = make(id, variant)
  self.postMessage({ n, clip } satisfies Done, { transfer: clip ? [clip.data.buffer] : [] })
})
