import itemsData from '../../data/items.json';
import residentsData from '../../data/residents.json';
import type {
  FishingDuelState,
  MemoryEvent,
  ResidentState,
  SaveData,
} from '../store/types';
import { generateDailyShopStock } from '../systems/shop';
import { getCurrentGameClock } from '../systems/time';

export const CURRENT_SCHEMA_VERSION = 2 as const;

export const WORLD_SHARED_MEMORY_TYPES = new Set<string>([
  'duel',
  'visit',
  'milestone',
]);

/**
 * 기억 목록에 새 항목을 추가하거나 정규화한다.
 * - `milestone` type은 10개 밀어내기(cap)에서 제외하여 영구 보관한다(9-3 #3).
 * - 알 수 없는 미래/확장 type도 필터링하거나 지우지 않고 그대로 보존한다.
 */
export function trimMemoriesPreservingMilestones(
  list: MemoryEvent[],
  cap = 10
): MemoryEvent[] {
  const nonMilestoneIndices: number[] = [];
  list.forEach((m, idx) => {
    if (m.type !== 'milestone') {
      nonMilestoneIndices.push(idx);
    }
  });
  const dropCount = Math.max(0, nonMilestoneIndices.length - cap);
  if (dropCount === 0) return [...list];
  const dropSet = new Set(nonMilestoneIndices.slice(0, dropCount));
  return list.filter((_, idx) => !dropSet.has(idx));
}

function sanitizeMemoryList(raw: unknown, fallbackDay: string): MemoryEvent[] {
  if (!Array.isArray(raw)) return [];
  const sanitized: MemoryEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<MemoryEvent>;
    if (typeof rec.type !== 'string' || !rec.type) continue;
    const mem: MemoryEvent = {
      day: typeof rec.day === 'string' && rec.day ? rec.day : fallbackDay,
      type: rec.type,
      detail: typeof rec.detail === 'string' ? rec.detail : '',
    };
    if (typeof rec.fish === 'string' && rec.fish) {
      mem.fish = rec.fish;
    }
    sanitized.push(mem);
  }
  return trimMemoriesPreservingMilestones(sanitized, 10);
}

function resolveFishIdByName(name: string): string {
  const found = itemsData.fish.find((f) => f.name === name);
  return found?.id ?? '';
}

function migrateDuelState(raw: unknown, fallbackDay: string): FishingDuelState | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const day =
    typeof d.day === 'string' && d.day
      ? d.day
      : typeof d.dayKey === 'string' && d.dayKey
      ? d.dayKey
      : fallbackDay;
  const tries =
    typeof d.tries === 'number'
      ? d.tries
      : typeof d.attempts === 'number'
      ? d.attempts
      : 0;
  const maxAttempts = typeof d.maxAttempts === 'number' ? d.maxAttempts : 3;
  const soraFishName = typeof d.soraFishName === 'string' ? d.soraFishName : '';
  const soraFishId =
    typeof d.soraFishId === 'string' && d.soraFishId
      ? d.soraFishId
      : resolveFishIdByName(soraFishName);

  return {
    day,
    tries,
    maxAttempts,
    soraFishId,
    bestFishName: typeof d.bestFishName === 'string' ? d.bestFishName : '',
    bestPrice: typeof d.bestPrice === 'number' ? d.bestPrice : 0,
    soraFishName,
    soraPrice: typeof d.soraPrice === 'number' ? d.soraPrice : 0,
  };
}

export function getOrCreateDeviceId(): string {
  if (typeof localStorage === 'undefined') return 'device-test';
  const key = 'mallangi_device_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = 'dev-' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(key, id);
  }
  return id;
}

export function createInitialResidents(): ResidentState[] {
  return (residentsData as { id: string }[]).map((r) => ({
    id: r.id,
    friendship: 0,
    mood: 'normal',
    lastTalkedDay: '',
    recentDialogues: [],
    memory: [],
    flags: {},
    dailyFlags: {},
  }));
}

export function createInitialSaveData(playerName = '말랑이'): SaveData {
  const clock = getCurrentGameClock();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    rev: 1,
    savedAt: new Date().toISOString(),
    deviceId: getOrCreateDeviceId(),
    player: {
      name: playerName,
      x: 10,
      y: 11,
      scene: 'island',
      coins: itemsData.startingCoins,
    },
    inventory: [],
    house: {
      furniture: [],
    },
    world: {
      flags: {},
      memory: [],
    },
    daily: {
      day: clock.dayKey,
      flags: {},
    },
    residents: createInitialResidents(),
    shop: {
      day: clock.dayKey,
      stock: generateDailyShopStock(clock.dayKey),
    },
    duel: null,
    log: {
      fishCaught: {},
      firstPlayedDay: clock.dayKey,
    },
    settings: {
      sound: true,
      debug: false,
    },
  };
}

export function migrateSaveData(raw: unknown): SaveData {
  if (!raw || typeof raw !== 'object') {
    return createInitialSaveData();
  }
  const obj = raw as Partial<SaveData> & {
    world?: Partial<SaveData['world']>;
    daily?: Partial<SaveData['daily']>;
  };
  const base = createInitialSaveData(obj.player?.name ?? '말랑이');
  const fallbackDay =
    (typeof obj.shop?.day === 'string' && obj.shop.day) ||
    (typeof obj.log?.firstPlayedDay === 'string' && obj.log.firstPlayedDay) ||
    base.shop.day;

  const worldFlags: Record<string, boolean> =
    obj.world?.flags && typeof obj.world.flags === 'object' ? { ...obj.world.flags } : {};
  const dailyFlags: Record<string, boolean> =
    obj.daily?.flags && typeof obj.daily.flags === 'object' ? { ...obj.daily.flags } : {};
  const dailyDay =
    typeof obj.daily?.day === 'string' && obj.daily.day ? obj.daily.day : fallbackDay;

  const worldMemory = sanitizeMemoryList(obj.world?.memory, fallbackDay);
  const worldMemKeys = new Set(
    worldMemory.map((m) => `${m.day}|${m.type}|${m.detail}|${m.fish ?? ''}`)
  );

  const rawResidents = Array.isArray(obj.residents) ? obj.residents : [];
  const mergedResidents: ResidentState[] = base.residents.map((def) => {
    const existing = rawResidents.find((r) => r && r.id === def.id);
    if (!existing) return def;

    const rFlags =
      existing.flags && typeof existing.flags === 'object' ? { ...existing.flags } : {};
    const rDailyFlags =
      existing.dailyFlags && typeof existing.dailyFlags === 'object'
        ? { ...existing.dailyFlags }
        : {};

    // v1 → v2 마이그레이션: 주민에 저장돼 있던 영구·하루 플래그를 섬 공용 저장소로 병합
    for (const [k, v] of Object.entries(rFlags)) {
      if (v) worldFlags[k] = true;
    }
    for (const [k, v] of Object.entries(rDailyFlags)) {
      if (v) dailyFlags[k] = true;
    }

    const rMemories = sanitizeMemoryList(existing.memory, fallbackDay);
    const keptResidentMemories: MemoryEvent[] = [];
    for (const m of rMemories) {
      if (WORLD_SHARED_MEMORY_TYPES.has(m.type)) {
        const key = `${m.day}|${m.type}|${m.detail}|${m.fish ?? ''}`;
        if (!worldMemKeys.has(key)) {
          worldMemKeys.add(key);
          worldMemory.push(m);
        }
      } else {
        keptResidentMemories.push(m);
      }
    }

    return {
      id: def.id,
      friendship:
        typeof existing.friendship === 'number'
          ? Math.max(0, Math.min(100, existing.friendship))
          : 0,
      mood: existing.mood ?? 'normal',
      lastTalkedDay: typeof existing.lastTalkedDay === 'string' ? existing.lastTalkedDay : '',
      recentDialogues: Array.isArray(existing.recentDialogues) ? existing.recentDialogues : [],
      memory: trimMemoriesPreservingMilestones(keptResidentMemories, 10),
      flags: rFlags,
      dailyFlags: rDailyFlags,
    };
  });

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    rev: typeof obj.rev === 'number' ? obj.rev : 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : base.savedAt,
    deviceId: typeof obj.deviceId === 'string' ? obj.deviceId : base.deviceId,
    player: {
      ...base.player,
      ...(obj.player ?? {}),
    },
    inventory: Array.isArray(obj.inventory) ? obj.inventory : base.inventory,
    house: {
      furniture: Array.isArray(obj.house?.furniture) ? obj.house.furniture : [],
    },
    world: {
      flags: worldFlags,
      memory: trimMemoriesPreservingMilestones(worldMemory, 10),
    },
    daily: {
      day: dailyDay,
      flags: dailyFlags,
    },
    residents: mergedResidents,
    shop:
      obj.shop && typeof obj.shop.day === 'string' && Array.isArray(obj.shop.stock)
        ? obj.shop
        : base.shop,
    duel: migrateDuelState(obj.duel, fallbackDay),
    log: {
      fishCaught: obj.log?.fishCaught ?? {},
      firstPlayedDay: obj.log?.firstPlayedDay ?? base.log.firstPlayedDay,
    },
    settings: {
      sound: obj.settings?.sound ?? true,
      debug: obj.settings?.debug ?? false,
    },
  };
}
