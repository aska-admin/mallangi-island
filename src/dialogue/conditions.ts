import type { DialogueCondition } from '../store/types';
import type { DialogueContext } from './provider';

export function matchesCondition(cond: DialogueCondition, ctx: DialogueContext): boolean {
  const { residentState } = ctx;

  if (cond.timeOfDay && !cond.timeOfDay.includes(ctx.timeOfDay)) {
    return false;
  }
  if (cond.friendshipMin !== undefined && residentState.friendship < cond.friendshipMin) {
    return false;
  }
  if (cond.friendshipMax !== undefined && residentState.friendship > cond.friendshipMax) {
    return false;
  }
  if (cond.flag && !residentState.flags[cond.flag]) {
    return false;
  }
  if (cond.notFlag && residentState.flags[cond.notFlag]) {
    return false;
  }
  if (
    cond.minPlacedFurniture !== undefined &&
    ctx.placedFurnitureCount < cond.minPlacedFurniture
  ) {
    return false;
  }
  if (cond.shopOpen !== undefined && ctx.shopOpen !== cond.shopOpen) {
    return false;
  }
  if (cond.memory) {
    const [memType, memSub] = cond.memory.split(':');
    const hasMem = residentState.memory.some((m) => {
      if (m.type !== memType) return false;
      if (!memSub) return true;
      return m.detail.includes(memSub);
    });
    if (!hasMem) return false;
  }

  return true;
}

export function daysBetween(dayA: string, dayB: string): number {
  const tA = Date.parse(`${dayA}T00:00:00Z`);
  const tB = Date.parse(`${dayB}T00:00:00Z`);
  if (Number.isNaN(tA) || Number.isNaN(tB)) return 999;
  return Math.abs(Math.round((tB - tA) / (24 * 60 * 60 * 1000)));
}
