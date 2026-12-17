import itemsData from '../../data/items.json';
import { createInitialSaveData } from '../save/migrate';
import { saveManager } from '../save/saveManager';
import { canPlaceFurniture } from '../systems/furniture';
import { calculateSellPrice, generateDailyShopStock, getFurnitureById, isShopOpen } from '../systems/shop';
import { getFishById } from '../systems/fishing';
import { getCurrentGameClock } from '../systems/time';
import type { MemoryEvent, PlacedFurniture, ResidentState, SaveData, SceneId } from './types';

type Listener = (state: SaveData) => void;

class GameStore {
  private state: SaveData = createInitialSaveData();
  private islandKey = '';
  private listeners = new Set<Listener>();

  getState(): SaveData {
    return this.state;
  }

  getIslandKey(): string {
    return this.islandKey;
  }

  setIslandKey(key: string): void {
    this.islandKey = key;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(syncNow = false): void {
    this.state.rev += 1;
    this.state.savedAt = new Date().toISOString();
    for (const fn of this.listeners) fn(this.state);
    void saveManager.saveImmediate(this.state, syncNow);
  }

  replaceState(next: SaveData, markRemote = false): void {
    this.state = next;
    this.refreshShopIfNewDay(false);
    if (markRemote) {
      saveManager.markRemoteAccepted(next);
    }
    for (const fn of this.listeners) fn(this.state);
    void saveManager.saveImmediate(this.state, false);
  }

  refreshShopIfNewDay(emitSave = true): void {
    const clock = getCurrentGameClock();
    if (!this.state.shop.day || clock.dayKey > this.state.shop.day) {
      this.state.shop = {
        day: clock.dayKey,
        stock: generateDailyShopStock(clock.dayKey),
      };
      // 하루 단위 이벤트 플래그 초기화
      for (const r of this.state.residents) {
        delete r.flags['sora_duel_today'];
        delete r.flags['doto_bestie_bonus_today'];
      }
      if (emitSave) this.emit(false);
    }
  }

  updatePlayerPosition(x: number, y: number, scene: SceneId, persist = false): void {
    this.state.player.x = x;
    this.state.player.y = y;
    this.state.player.scene = scene;
    if (persist) {
      this.emit(false);
    }
  }

  addItem(itemId: string, count = 1): boolean {
    const existing = this.state.inventory.find((i) => i.itemId === itemId);
    if (existing) {
      existing.count += count;
      this.emit(false);
      return true;
    }
    if (this.state.inventory.length >= itemsData.maxInventorySlots) {
      return false;
    }
    this.state.inventory.push({ itemId, count });
    this.emit(false);
    return true;
  }

  removeItem(itemId: string, count = 1): boolean {
    const idx = this.state.inventory.findIndex((i) => i.itemId === itemId);
    if (idx === -1) return false;
    const slot = this.state.inventory[idx];
    if (slot.count < count) return false;
    slot.count -= count;
    if (slot.count <= 0) {
      this.state.inventory.splice(idx, 1);
    }
    this.emit(false);
    return true;
  }

  recordFishCaught(fishId: string, fishName: string, rarity: string): boolean {
    const added = this.addItem(fishId, 1);
    if (!added) return false;
    this.state.log.fishCaught[fishId] = (this.state.log.fishCaught[fishId] ?? 0) + 1;
    const clock = getCurrentGameClock();
    this.pushMemoryToAll({
      day: clock.dayKey,
      type: 'caught_fish',
      detail: `${fishName}:${rarity}`,
    });
    this.emit(false);
    return true;
  }

  sellFish(fishId: string): { ok: boolean; earned: number } {
    const fish = getFishById(fishId);
    if (!fish) return { ok: false, earned: 0 };
    const slot = this.state.inventory.find((i) => i.itemId === fishId);
    if (!slot || slot.count <= 0) return { ok: false, earned: 0 };

    const doto = this.getResidentState('doto');
    const earned = calculateSellPrice(fish.price, doto.friendship);
    this.removeItem(fishId, 1);
    this.state.player.coins += earned;

    const clock = getCurrentGameClock();
    this.pushMemory('doto', {
      day: clock.dayKey,
      type: 'sold',
      detail: fish.name,
    });
    this.emit(false);
    return { ok: true, earned };
  }

  buyFurniture(itemId: string): { ok: boolean; reason?: string } {
    const clock = getCurrentGameClock();
    if (!isShopOpen(clock.hour)) {
      return { ok: false, reason: '영업시간(07:00~22:00)이 아니에요.' };
    }
    const def = getFurnitureById(itemId);
    if (!def || def.price === null) {
      return { ok: false, reason: '판매하지 않는 물건이에요.' };
    }
    if (this.state.player.coins < def.price) {
      return { ok: false, reason: '말랑 코인이 부족해요.' };
    }
    if (
      !this.state.inventory.some((i) => i.itemId === itemId) &&
      this.state.inventory.length >= itemsData.maxInventorySlots
    ) {
      return { ok: false, reason: '가방이 가득 찼어요.' };
    }
    this.state.player.coins -= def.price;
    this.addItem(itemId, 1);
    return { ok: true };
  }

  placeFurniture(itemId: string, x: number, y: number, rot: 0 | 1 | 2 | 3): boolean {
    if (!canPlaceFurniture(this.state.house.furniture, itemId, x, y, rot)) {
      return false;
    }
    if (!this.removeItem(itemId, 1)) return false;
    this.state.house.furniture.push({ itemId, x, y, rot });
    const clock = getCurrentGameClock();
    this.pushMemoryToAll({
      day: clock.dayKey,
      type: 'placed_furniture',
      detail: itemId,
    });
    this.emit(false);
    return true;
  }

  rotateFurnitureAt(index: number): boolean {
    const item = this.state.house.furniture[index];
    if (!item) return false;
    const nextRot = ((item.rot + 1) % 4) as 0 | 1 | 2 | 3;
    if (!canPlaceFurniture(this.state.house.furniture, item.itemId, item.x, item.y, nextRot, index)) {
      return false;
    }
    item.rot = nextRot;
    this.emit(false);
    return true;
  }

  removeFurnitureAt(index: number): PlacedFurniture | null {
    const item = this.state.house.furniture[index];
    if (!item) return null;
    if (
      !this.state.inventory.some((i) => i.itemId === item.itemId) &&
      this.state.inventory.length >= itemsData.maxInventorySlots
    ) {
      return null;
    }
    this.state.house.furniture.splice(index, 1);
    this.addItem(item.itemId, 1);
    return item;
  }

  getResidentState(id: string): ResidentState {
    let found = this.state.residents.find((r) => r.id === id);
    if (!found) {
      found = {
        id,
        friendship: 0,
        mood: 'normal',
        lastTalkedDay: '',
        recentDialogues: [],
        memory: [],
        flags: {},
      };
      this.state.residents.push(found);
    }
    return found;
  }

  recordTalk(residentId: string, nodeId: string): void {
    const r = this.getResidentState(residentId);
    const clock = getCurrentGameClock();
    if (r.lastTalkedDay !== clock.dayKey) {
      r.friendship = Math.min(100, r.friendship + 3);
      r.lastTalkedDay = clock.dayKey;
    }
    r.recentDialogues = [
      ...r.recentDialogues.filter((d) => d.id !== nodeId),
      { id: nodeId, day: clock.dayKey },
    ].slice(-20);
    this.emit(false);
  }

  applyDialogueEffect(
    residentId: string,
    effect: {
      friendship?: number;
      coins?: number;
      flag?: string;
      giveItem?: string;
    }
  ): void {
    const r = this.getResidentState(residentId);
    if (effect.friendship) {
      r.friendship = Math.max(0, Math.min(100, r.friendship + effect.friendship));
    }
    if (effect.coins) {
      this.state.player.coins += effect.coins;
    }
    if (effect.flag) {
      r.flags[effect.flag] = true;
    }
    if (effect.giveItem) {
      this.addItem(effect.giveItem, 1);
    }
    this.emit(false);
  }

  setSoundEnabled(enabled: boolean): void {
    this.state.settings.sound = enabled;
    this.emit(false);
  }

  private pushMemory(residentId: string, mem: MemoryEvent): void {
    const r = this.getResidentState(residentId);
    r.memory = [...r.memory, mem].slice(-10);
  }

  private pushMemoryToAll(mem: MemoryEvent): void {
    for (const r of this.state.residents) {
      r.memory = [...r.memory, mem].slice(-10);
    }
  }
}

export const gameStore = new GameStore();
