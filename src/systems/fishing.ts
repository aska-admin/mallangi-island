import itemsData from '../../data/items.json';
import type { FishDef, TimeOfDay } from '../store/types';

export interface CaughtFishResult {
  fish: FishDef;
  sizeCm: number;
}

const RARITY_WEIGHTS: Record<FishDef['rarity'], number> = {
  common: 60,
  uncommon: 30,
  rare: 10,
};

export function getAllFish(): FishDef[] {
  return itemsData.fish as FishDef[];
}

export function getFishById(id: string): FishDef | undefined {
  return getAllFish().find((f) => f.id === id);
}

export function rollFish(
  location: 'river' | 'sea',
  timeOfDay: TimeOfDay,
  rng: () => number = Math.random
): CaughtFishResult {
  const candidates = getAllFish().filter(
    (f) => f.location === location && f.times.includes(timeOfDay)
  );
  const pool = candidates.length > 0 ? candidates : getAllFish().filter((f) => f.location === location);

  const byRarity: Record<FishDef['rarity'], FishDef[]> = {
    common: pool.filter((f) => f.rarity === 'common'),
    uncommon: pool.filter((f) => f.rarity === 'uncommon'),
    rare: pool.filter((f) => f.rarity === 'rare'),
  };

  const availableRarities = (['common', 'uncommon', 'rare'] as const).filter(
    (r) => byRarity[r].length > 0
  );
  const totalWeight = availableRarities.reduce((acc, r) => acc + RARITY_WEIGHTS[r], 0);

  let roll = rng() * totalWeight;
  let chosenRarity = availableRarities[0];
  for (const r of availableRarities) {
    roll -= RARITY_WEIGHTS[r];
    if (roll <= 0) {
      chosenRarity = r;
      break;
    }
  }

  const list = byRarity[chosenRarity];
  const fish = list[Math.floor(rng() * list.length)];
  const [minCm, maxCm] = fish.sizeCm;
  const sizeCm = Math.round((minCm + rng() * (maxCm - minCm)) * 10) / 10;

  return { fish, sizeCm };
}
