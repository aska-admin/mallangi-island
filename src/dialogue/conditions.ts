import type { DialogueCondition } from '../store/types';
import type { DialogueContext } from './provider';

export function daysBetween(dayA: string, dayB: string): number {
  const tA = Date.parse(`${dayA}T00:00:00Z`);
  const tB = Date.parse(`${dayB}T00:00:00Z`);
  if (Number.isNaN(tA) || Number.isNaN(tB)) return 999;
  return Math.abs(Math.round((tB - tA) / (24 * 60 * 60 * 1000)));
}

export function matchesCondition(cond: DialogueCondition, ctx: DialogueContext): boolean {
  const { residentState } = ctx;

  // 트리거 일치 (기본값: talk)
  const expectedTrigger = cond.trigger ?? 'talk';
  const actualTrigger = ctx.trigger ?? 'talk';
  if (expectedTrigger !== actualTrigger) {
    return false;
  }

  // followOf 체인 일치
  if ((cond.followOf ?? null) !== (ctx.followOf ?? null)) {
    return false;
  }

  if (cond.timeOfDay && !cond.timeOfDay.includes(ctx.timeOfDay)) {
    return false;
  }

  if (cond.hour) {
    if (ctx.hour === undefined) return false;
    const [startHour, endHour] = cond.hour;
    if (ctx.hour < startHour || ctx.hour > endHour) {
      return false;
    }
  }

  if (cond.friendshipMin !== undefined && residentState.friendship < cond.friendshipMin) {
    return false;
  }
  if (cond.friendshipMax !== undefined && residentState.friendship > cond.friendshipMax) {
    return false;
  }

  const hasFlag = (name: string) =>
    Boolean(residentState.flags?.[name] || ctx.worldFlags?.[name]);
  const hasDailyFlag = (name: string) =>
    Boolean(residentState.dailyFlags?.[name] || ctx.worldDailyFlags?.[name]);

  if (cond.flag && !hasFlag(cond.flag)) {
    return false;
  }
  if (cond.notFlag && hasFlag(cond.notFlag)) {
    return false;
  }
  if (cond.dailyFlag && !hasDailyFlag(cond.dailyFlag)) {
    return false;
  }
  if (cond.notDailyFlag && hasDailyFlag(cond.notDailyFlag)) {
    return false;
  }

  const minFurn = cond.furnitureCountMin ?? cond.minPlacedFurniture;
  if (minFurn !== undefined && ctx.placedFurnitureCount < minFurn) {
    return false;
  }

  if (cond.inventoryFree !== undefined) {
    const freeSlots = ctx.inventoryFreeSlots ?? 20;
    if (freeSlots < cond.inventoryFree) {
      return false;
    }
  }

  if (cond.duelResult !== undefined && ctx.duelResult !== cond.duelResult) {
    return false;
  }

  if (cond.shopOpen !== undefined && ctx.shopOpen !== cond.shopOpen) {
    return false;
  }

  if (cond.memory) {
    const [memType, memSub] = cond.memory.split(':');
    const requirePreviousDay = cond.memory === 'sold:first';
    const hasMem = residentState.memory.some((m) => {
      if (m.type !== memType) return false;
      // 최근 기억은 오늘·어제(1일 이내) 기준
      const diff = daysBetween(m.day, ctx.dayKey);
      if (diff > 1) return false;
      // "어제 첫 거래" 후속 대사는 다음 날(dayKey가 지난 뒤) 발동
      if (requirePreviousDay && m.day === ctx.dayKey) return false;
      if (!memSub) return true;
      return m.detail === memSub || m.detail.includes(memSub);
    });
    if (!hasMem) return false;
  }

  return true;
}
