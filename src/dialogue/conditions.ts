import type { DialogueCondition, MemoryEvent } from '../store/types';
import type { DialogueContext } from './provider';

export function daysBetween(dayA: string, dayB: string): number {
  const tA = Date.parse(`${dayA}T00:00:00Z`);
  const tB = Date.parse(`${dayB}T00:00:00Z`);
  if (Number.isNaN(tA) || Number.isNaN(tB)) return 999;
  return Math.abs(Math.round((tB - tA) / (24 * 60 * 60 * 1000)));
}

function toFlagList(val?: string | string[]): string[] {
  if (val === undefined) return [];
  return Array.isArray(val) ? val : [val];
}

export function getCombinedMemories(ctx: DialogueContext): MemoryEvent[] {
  const rMem = ctx.residentState.memory ?? [];
  const wMem = ctx.worldMemory ?? [];
  return [...rMem, ...wMem];
}

export function findLatestMemoryByType(
  memories: MemoryEvent[],
  memType: string
): MemoryEvent | null {
  let latest: MemoryEvent | null = null;
  for (const m of memories) {
    if (m.type !== memType) continue;
    if (!latest) {
      latest = m;
      continue;
    }
    // 날짜가 더 크거나 같으면(나중 항목) 최신으로 취급
    if (m.day >= latest.day) {
      latest = m;
    }
  }
  return latest;
}

export function matchesMemoryDetail(mem: MemoryEvent, memSub?: string): boolean {
  if (!memSub) return true;
  return mem.detail === memSub || mem.detail.endsWith(`:${memSub}`);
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
    Boolean(ctx.worldFlags?.[name] || residentState.flags?.[name]);
  const hasDailyFlag = (name: string) =>
    Boolean(ctx.worldDailyFlags?.[name] || residentState.dailyFlags?.[name]);

  for (const f of toFlagList(cond.flag)) {
    if (!hasFlag(f)) return false;
  }
  for (const f of toFlagList(cond.notFlag)) {
    if (hasFlag(f)) return false;
  }
  for (const f of toFlagList(cond.dailyFlag)) {
    if (!hasDailyFlag(f)) return false;
  }
  for (const f of toFlagList(cond.notDailyFlag)) {
    if (hasDailyFlag(f)) return false;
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

  if (cond.inventoryFishMin !== undefined) {
    const fishCount = ctx.inventoryFishCount ?? 0;
    if (fishCount < cond.inventoryFishMin) {
      return false;
    }
  }

  if (cond.giftAvailable !== undefined) {
    const available =
      ctx.giftAvailable !== undefined
        ? ctx.giftAvailable
        : Boolean(ctx.giftFurnitureResolver?.(residentState.id));
    if (available !== cond.giftAvailable) {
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
    const [memType, ...rest] = cond.memory.split(':');
    const memSub = rest.join(':') || undefined;
    const memories = getCombinedMemories(ctx);
    const hasMem = memories.some((m) => {
      if (m.type !== memType) return false;
      // 최근 기억은 오늘·어제(1일 이내) 기준
      const diff = daysBetween(m.day, ctx.dayKey);
      if (diff > 1) return false;
      return matchesMemoryDetail(m, memSub);
    });
    if (!hasMem) return false;
  }

  if (cond.memoryBeforeToday) {
    const [memType, ...rest] = cond.memoryBeforeToday.split(':');
    const memSub = rest.join(':') || undefined;
    const memories = getCombinedMemories(ctx);
    const latest = findLatestMemoryByType(memories, memType);
    if (!latest) return false;
    if (!latest.day || latest.day >= ctx.dayKey) return false;
    if (!matchesMemoryDetail(latest, memSub)) return false;
  }

  return true;
}
