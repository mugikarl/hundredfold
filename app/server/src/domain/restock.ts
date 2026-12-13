import type { HeroClass } from '@drop-planner/shared';
import { ceilClean, hoursBetween } from './stats';

export interface RestockInput {
  velocityPerHour: number;
  available: number;
  launchAt: Date;
  endAt: Date;
  now: Date;
  safetyBufferPct: number;
  heroClass: HeroClass | null;
  setSize: number;
}

/**
 * Selling hours left in the drop. Before launch this is the full window (pre-launch
 * hours are not selling time for a drop's stock plan); after the end it is 0.
 */
export function sellingHoursLeft(launchAt: Date, endAt: Date, now: Date): number {
  const from = now > launchAt ? now : launchAt;
  return Math.max(0, hoursBetween(from, endAt));
}

/**
 * Units to add so stock lasts to the end of the drop:
 *   ceil(velocity × hours left × (1 + buffer)) − available, floored at 0.
 * Class products round up to a multiple of the set size: the bonus counts units of one
 * class, so restocking in set-sized lots keeps "4 of a class" purchasable without
 * leaving an odd remainder that can never complete a bonus on its own.
 */
export function recommendRestock(input: RestockInput): number {
  const hoursLeft = sellingHoursLeft(input.launchAt, input.endAt, input.now);
  if (hoursLeft === 0 || input.velocityPerHour <= 0) return 0;

  const demand = ceilClean(input.velocityPerHour * hoursLeft * (1 + input.safetyBufferPct / 100));
  const shortfall = Math.max(0, demand - Math.max(0, input.available));
  if (shortfall === 0 || input.heroClass === null || input.setSize <= 1) return shortfall;

  return Math.ceil(shortfall / input.setSize) * input.setSize;
}
