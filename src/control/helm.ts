import { Boat } from '../entity/boat'
import type { Steed } from '../entity/mount'
import type { Vehicle } from '../entity/vehicle'
import type { Person } from './person'
import type { Realm } from './realm'

/**
 * 谁开着这条船、这匹马（v48，主人这边）。
 *
 * 来做客的人自己先开（net/drive.ts），按下去当场就走；所以他开着的那一样，主人这边得和他的脚一样，照着他寄来的步子动：
 * 他走一步，它动一下；他的下一步还没寄到，它就停着等；一刻里做了他两步，它也动两下。多动一下、少动一下，两边就对不上。
 */

/** 听人的：船（第一个上来的）、装了鞍的马、看见杆子的猪和炽足兽。矿车有自己的主意，没驯服的马也是 */
export type Steered = Boat | Steed

/** 这一样是谁在开；没人开是 undefined */
export const driverOf = (realm: Realm, v: Vehicle): Person | undefined => realm.people.find((p) => p.vehicles.driving === v)

/** 世界轮到这一样动了：听驾驶它的人的 */
export function helm(realm: Realm, v: Steered, tick: () => void): void {
  const p = v.riders.length ? driverOf(realm, v) : undefined
  if (!p) return tick()
  if (p.resting) return v.hold()
  // 桨声、蹄声算他弄出来的：他自己那边已经响过了
  realm.by(p, tick)
}

/** 他多走了一步（这一刻补两步）：开着的那一样也多动一下 */
export function stroke(p: Person): void {
  const v = p.vehicles.driving
  if (!v) return
  p.realm.by(p, () => p.realm.entities.stroke(v))
  p.vehicles.sit()
}
