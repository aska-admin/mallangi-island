import itemsData from '../../data/items.json';
import type {
  FurnitureDef,
  GiftPoolConfig,
  InventoryItem,
  PlacedFurniture,
} from '../store/types';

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

export function getGiftPoolConfig(): GiftPoolConfig {
  return itemsData.giftPool as GiftPoolConfig;
}

/**
 * [P1-F 임시 확정 — 선우님 확인 후 조정 가능] M8 대사 원고 보정판 5-4 결정판:
 * - `data/items.json`의 `giftPool`에서 주민별 우선 후보를 읽는다(코드 하드코딩 제거).
 * - 판매가 `maxPrice`(500코인) 이하만 허용(물고기 어항 1,200·침대 800 제외).
 * - 이미 `maxOwned`(3개) 이상 보유(가방+집 배치)한 가구는 제외한다.
 * - 후보가 0개면 `null`을 반환해 `giftAvailable` 조건을 실패시킨다(빈 `{furniture}` 방지).
 */
export function pickGiftFurniture(
  residentId: string,
  inventory: InventoryItem[],
  placed: PlacedFurniture[]
): FurnitureDef | null {
  const pool = getGiftPoolConfig();
  const maxPrice = typeof pool.maxPrice === 'number' ? pool.maxPrice : 500;
  const maxOwned = typeof pool.maxOwned === 'number' ? pool.maxOwned : 3;
  const rawList = pool[residentId];
  const candidates = Array.isArray(rawList) ? rawList : [];

  const ownedCount = (itemId: string) => {
    const inBag = inventory.find((i) => i.itemId === itemId)?.count ?? 0;
    const inHouse = placed.filter((p) => p.itemId === itemId).length;
    return inBag + inHouse;
  };

  for (const id of candidates) {
    const def = getFurnitureById(id);
    if (!def || def.price === null) continue;
    if (def.price > maxPrice) continue;
    if (ownedCount(id) < maxOwned) {
      return def;
    }
  }

  return null;
}
