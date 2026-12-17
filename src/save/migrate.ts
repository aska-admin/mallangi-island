import itemsData from '../../data/items.json';
import residentsData from '../../data/residents.json';
import type { ResidentState, SaveData } from '../store/types';
import { generateDailyShopStock } from '../systems/shop';
import { getCurrentGameClock } from '../systems/time';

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
    schemaVersion: 1,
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
  const obj = raw as Partial<SaveData>;
  const base = createInitialSaveData(obj.player?.name ?? '말랑이');

  const rawResidents = Array.isArray(obj.residents) ? obj.residents : [];
  const mergedResidents: ResidentState[] = base.residents.map((def) => {
    const existing = rawResidents.find((r) => r && r.id === def.id);
    if (!existing) return def;
    return {
      id: def.id,
      friendship:
        typeof existing.friendship === 'number'
          ? Math.max(0, Math.min(100, existing.friendship))
          : 0,
      mood: existing.mood ?? 'normal',
      lastTalkedDay: typeof existing.lastTalkedDay === 'string' ? existing.lastTalkedDay : '',
      recentDialogues: Array.isArray(existing.recentDialogues) ? existing.recentDialogues : [],
      memory: Array.isArray(existing.memory) ? existing.memory.slice(-10) : [],
      flags: existing.flags && typeof existing.flags === 'object' ? { ...existing.flags } : {},
      dailyFlags:
        existing.dailyFlags && typeof existing.dailyFlags === 'object'
          ? { ...existing.dailyFlags }
          : {},
    };
  });

  return {
    schemaVersion: 1,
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
    residents: mergedResidents,
    shop:
      obj.shop && typeof obj.shop.day === 'string' && Array.isArray(obj.shop.stock)
        ? obj.shop
        : base.shop,
    duel: obj.duel && typeof obj.duel === 'object' ? { ...obj.duel } : null,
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
