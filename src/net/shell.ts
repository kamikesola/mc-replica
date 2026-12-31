import { damageHas, FoodData, Vitals } from '../player/vitals'

/** 只管走路的那个身子（v46；v48 从 ahead.ts 里拿出来，马也用）：不疼、不饿、不着火，那些主人说了算 */
export class Shell extends Vitals {
  override food = Object.assign(new FoodData(), { tick: () => {} })
  /** v49：腿还是要蹬一下：炽足兽背上的人跟着它的腿颠 */
  override hurt(type: string): boolean {
    if (!damageHas(type, 'is_fire') || !(this.fireImmune || this.effects.has('fire_resistance'))) this.onFlinch?.()
    return false
  }
  override heal(): void {}
  override ignite(): void {}
  override tickEffects(): void {}
  override causeExhaustion(): void {}
  override addEffect(): boolean {
    return false
  }
}
