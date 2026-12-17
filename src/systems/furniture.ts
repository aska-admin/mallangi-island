import type { FurnitureDef, PlacedFurniture } from '../store/types';
import { getFurnitureById } from './shop';

export const HOUSE_WIDTH = 8;
export const HOUSE_HEIGHT = 6;
export const HOUSE_DOOR = { x: 3, y: 5 };

export function getRotatedSize(def: FurnitureDef, rot: 0 | 1 | 2 | 3): { w: number; h: number } {
  if (rot === 1 || rot === 3) {
    return { w: def.height, h: def.width };
  }
  return { w: def.width, h: def.height };
}

export function canPlaceFurniture(
  existing: PlacedFurniture[],
  itemId: string,
  x: number,
  y: number,
  rot: 0 | 1 | 2 | 3,
  ignoreIndex = -1
): boolean {
  const def = getFurnitureById(itemId);
  if (!def) return false;
  const { w, h } = getRotatedSize(def, rot);

  if (x < 0 || y < 0 || x + w > HOUSE_WIDTH || y + h > HOUSE_HEIGHT) {
    return false;
  }

  // 문 앞 칸(3, 5)은 막지 않는다
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (x + dx === HOUSE_DOOR.x && y + dy === HOUSE_DOOR.y) {
        return false;
      }
    }
  }

  for (let i = 0; i < existing.length; i++) {
    if (i === ignoreIndex) continue;
    const other = existing[i];
    const otherDef = getFurnitureById(other.itemId);
    if (!otherDef) continue;
    const otherSize = getRotatedSize(otherDef, other.rot);

    const overlapX = x < other.x + otherSize.w && x + w > other.x;
    const overlapY = y < other.y + otherSize.h && y + h > other.y;
    if (overlapX && overlapY) {
      return false;
    }
  }

  return true;
}
