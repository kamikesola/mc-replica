import { FoodData, Vitals } from '../player/vitals'

/** 只管走路的那个身子（v46；v48 从 ahead.ts 里拿出来，马也用）：不疼、不饿、不着火，那些主人说了算 */
export class Shell extends Vitals {
  override food = Object.assign(new FoodData(), { tick: () => {} })
  override hurt(): boolean {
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
