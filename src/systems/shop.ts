import itemsData from '../../data/items.json';
import type { FurnitureDef } from '../store/types';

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
