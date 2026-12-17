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
    residents: Array.isArray(obj.residents) && obj.residents.length > 0 ? obj.residents : base.residents,
    shop: obj.shop && Array.isArray(obj.shop.stock) ? obj.shop : base.shop,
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
