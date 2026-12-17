import itemsData from '../../data/items.json';
import type { FurnitureDef, InventoryItem, PlacedFurniture } from '../store/types';

export function getAllFurniture(): FurnitureDef[] {
  return itemsData.furniture as FurnitureDef[];
}

export function getFurnitureById(id: string): FurnitureDef | undefined {
  return getAllFurniture().find((f) => f.id === id);
}

export function isShopOpen(hour: number): boolean {
  return hour >= 7 && hour < 22;
}

export function generateDailyShopStock(dayKey: string): string[] {
  const buyable = getAllFurniture().filter((f) => f.price !== null);
  // dayKey 문자열 기반 결정론적 시드 셔플
  let seed = 0;
  for (let i = 0; i < dayKey.length; i++) {
    seed = (seed * 31 + dayKey.charCodeAt(i)) >>> 0;
  }
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const copy = [...buyable];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, 4).map((f) => f.id);
}

export function calculateSellPrice(basePrice: number, dotoFriendship: number): number {
  const clamped = Math.max(0, Math.min(100, dotoFriendship));
  const bonusRate = (clamped / 100) * 0.1; // 최대 10%
  return Math.round(basePrice * (1 + bonusRate));
}

// [v1 임시 밸런스] M8 대사 원고 5-4 제안안 임시 적용 — 선우님 확인 후 조정 가능
// - 주민 성격별 우선 후보에서 보유 수량(가방+집 배치) 3개 미만인 가구 선택
// - 고가 가구(물고기 어항 1,200코인) 일일 지급 인플레이션 방지를 위해 어항은 1개 미만일 때만 지급
const GIFT_PREFERENCES: Record<string, string[]> = {
  doto: ['furn_plant', 'furn_chair', 'furn_table'],
  sora: ['furn_shell_lamp', 'furn_aquarium'],
  mong: ['furn_star_rug', 'furn_shell_lamp'],
};

const GIFT_MAX_OWNED_OVERRIDES: Record<string, number> = {
  furn_aquarium: 1,
};

export function pickGiftFurniture(
  residentId: string,
  inventory: InventoryItem[],
  placed: PlacedFurniture[]
): FurnitureDef {
  const ownedCount = (itemId: string) => {
    const inBag = inventory.find((i) => i.itemId === itemId)?.count ?? 0;
    const inHouse = placed.filter((p) => p.itemId === itemId).length;
    return inBag + inHouse;
  };

  const preferred = GIFT_PREFERENCES[residentId] ?? ['furn_plant', 'furn_chair'];
  for (const id of preferred) {
    const def = getFurnitureById(id);
    if (!def) continue;
    const cap = GIFT_MAX_OWNED_OVERRIDES[id] ?? 3;
    if (ownedCount(id) < cap) {
      return def;
    }
  }

  const buyable = getAllFurniture().filter((f) => f.price !== null);
  for (const def of buyable) {
    const cap = GIFT_MAX_OWNED_OVERRIDES[def.id] ?? 3;
    if (ownedCount(def.id) < cap) {
      return def;
    }
  }

  return getFurnitureById(preferred[0]) ?? buyable[0];
}
