import itemsData from '../../data/items.json';
import type { DialogueContext } from '../dialogue/provider';
import {
  createInitialSaveData,
  trimMemoriesPreservingMilestones,
  WORLD_SHARED_MEMORY_TYPES,
} from '../save/migrate';
import { saveManager } from '../save/saveManager';
import { getFishById, rollFish } from '../systems/fishing';
import { canPlaceFurniture } from '../systems/furniture';
import {
  calculateSellPrice,
  generateDailyShopStock,
  getFurnitureById,
  isShopOpen,
  pickGiftFurniture,
} from '../systems/shop';
import {
  getCurrentGameClock,
  isDebugFastForward,
  onDebugFastForwardChange,
} from '../systems/time';
import type {
  DialogueEffect,
  DuelResultType,
  FishingDuelState,
  MemoryEvent,
  PlacedFurniture,
  ResidentState,
  SaveData,
  SceneId,
} from './types';

type Listener = (state: SaveData) => void;

function normalizeGiveItemId(rawId: string): string {
  if (rawId === 'mong_painting') return 'furn_mong_painting';
  return rawId;
}

class GameStore {
  private state: SaveData = createInitialSaveData();
  private fastForwardBackup: SaveData | null = null;
  private islandKey = '';
  private listeners = new Set<Listener>();

  constructor() {
    onDebugFastForwardChange((enabled) => {
      this.handleDebugFastForwardToggle(enabled);
    });
  }

  private ensureWorldAndDaily(): void {
    const clock = getCurrentGameClock();
    if (!this.state.world) {
      this.state.world = { flags: {}, memory: [] };
    }
    if (!this.state.world.flags) {
      this.state.world.flags = {};
    }
    if (!Array.isArray(this.state.world.memory)) {
      this.state.world.memory = [];
    }
    if (!this.state.daily) {
      this.state.daily = { day: clock.dayKey, flags: {} };
    }
    if (!this.state.daily.flags) {
      this.state.daily.flags = {};
    }
  }

  private handleDebugFastForwardToggle(enabled: boolean): void {
    if (enabled) {
      if (!this.fastForwardBackup) {
        this.fastForwardBackup = JSON.parse(JSON.stringify(this.state)) as SaveData;
      }
      return;
    }

    if (this.fastForwardBackup) {
      this.state = this.fastForwardBackup;
      this.fastForwardBackup = null;
      this.refreshShopIfNewDay(false);
      for (const fn of this.listeners) fn(this.state);
    }
  }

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
    if (!isDebugFastForward()) {
      void saveManager.saveImmediate(this.state, syncNow);
    }
  }

  replaceState(next: SaveData, markRemote = false): void {
    this.fastForwardBackup = null;
    this.state = next;
    this.ensureWorldAndDaily();
    this.refreshShopIfNewDay(false);
    if (markRemote) {
      saveManager.markRemoteAccepted(next);
    }
    for (const fn of this.listeners) fn(this.state);
    if (!isDebugFastForward()) {
      void saveManager.saveImmediate(this.state, false);
    }
  }

  refreshShopIfNewDay(emitSave = true): void {
    this.ensureWorldAndDaily();
    const clock = getCurrentGameClock();
    const isNewShopDay = !this.state.shop.day || clock.dayKey > this.state.shop.day;
    const isNewDailyDay = !this.state.daily.day || clock.dayKey > this.state.daily.day;

    if (isNewShopDay || isNewDailyDay) {
      if (isNewShopDay) {
        this.state.shop = {
          day: clock.dayKey,
          stock: generateDailyShopStock(clock.dayKey),
        };
      }
      // 섬 공용 하루 플래그 전부 초기화 (KST 05:00 기준, 9-3 #1·#4)
      this.state.daily = {
        day: clock.dayKey,
        flags: {},
      };
      delete this.state.world.flags['sora_duel_today'];
      delete this.state.world.flags['doto_bestie_bonus_today'];
      for (const r of this.state.residents) {
        r.dailyFlags = {};
        delete r.flags['sora_duel_today'];
        delete r.flags['doto_bestie_bonus_today'];
      }
      // [v1 임시 규칙 5-2] 날이 바뀌면 진행 중이던 낚시 대결 자동 취소 (대사 없음)
      if (this.state.duel && this.state.duel.day !== clock.dayKey) {
        this.state.duel = null;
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

  getInventoryFreeSlots(): number {
    return Math.max(0, itemsData.maxInventorySlots - this.state.inventory.length);
  }

  getInventoryFishCount(): number {
    return this.state.inventory.reduce(
      (sum, slot) => (getFishById(slot.itemId) ? sum + slot.count : sum),
      0
    );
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
    this.pushMemoryToAllResidents({
      day: clock.dayKey,
      type: 'caught_fish',
      detail: rarity,
      fish: fishName,
    });
    this.emit(false);
    return true;
  }

  sellFish(fishId: string): {
    ok: boolean;
    earned: number;
    fishName?: string;
    isRare?: boolean;
  } {
    const fish = getFishById(fishId);
    if (!fish) return { ok: false, earned: 0 };
    const slot = this.state.inventory.find((i) => i.itemId === fishId);
    if (!slot || slot.count <= 0) return { ok: false, earned: 0 };

    const doto = this.getResidentState('doto');
    const earned = calculateSellPrice(fish.price, doto.friendship);
    this.removeItem(fishId, 1);
    this.state.player.coins += earned;

    const clock = getCurrentGameClock();
    const isRare = fish.rarity === 'rare';
    // 9-3 #2: fish 필드에 물고기 이름을 별도 저장해 {fish} 치환에 사용
    this.pushMemory('doto', {
      day: clock.dayKey,
      type: 'sold',
      detail: isRare ? 'rare' : fish.rarity,
      fish: fish.name,
    });
    this.emit(false);
    return { ok: true, earned, fishName: fish.name, isRare };
  }

  /**
   * 5-5장 말랑이 → 주민 선물 "물고기 주기" (P1-F (a) 임시 확정 — 선우님 조정 가능)
   * - 가방에서 물고기 1마리 차감
   * - 호감도 +5 (귀함 희귀도 +10)
   * - 기억 `gift:<주민>`(+ `fish` 필드) 기록
   * - 하루 플래그 `<주민>_fish_given` 설정 (주민별 하루 1회 제한)
   */
  giveFishToResident(
    residentId: string,
    fishId: string,
    opts?: {
      defaultFriendship?: number;
      rareFriendship?: number;
      dailyFlag?: string;
    }
  ): {
    ok: boolean;
    reason?: string;
    fishName?: string;
    friendshipGain?: number;
    isRare?: boolean;
  } {
    this.ensureWorldAndDaily();
    const flagName = opts?.dailyFlag ?? `${residentId}_fish_given`;
    if (this.getWorldDailyFlags()[flagName]) {
      return { ok: false, reason: '오늘은 이미 물고기를 선물했어요.' };
    }

    const fish = getFishById(fishId);
    if (!fish) {
      return { ok: false, reason: '선물할 수 있는 물고기가 아니에요.' };
    }
    const slot = this.state.inventory.find((i) => i.itemId === fishId);
    if (!slot || slot.count <= 0) {
      return { ok: false, reason: '가방에 그 물고기가 없어요.' };
    }

    this.removeItem(fishId, 1);
    const isRare = fish.rarity === 'rare';
    const gain = isRare ? opts?.rareFriendship ?? 10 : opts?.defaultFriendship ?? 5;
    const r = this.getResidentState(residentId);
    r.friendship = Math.max(0, Math.min(100, r.friendship + gain));

    const clock = getCurrentGameClock();
    this.state.daily.day = clock.dayKey;
    this.state.daily.flags[flagName] = true;
    this.pushMemory(residentId, {
      day: clock.dayKey,
      type: 'gift',
      detail: residentId,
      fish: fish.name,
    });
    this.emit(false);
    return {
      ok: true,
      fishName: fish.name,
      friendshipGain: gain,
      isRare,
    };
  }

  buyFurniture(itemId: string): { ok: boolean; reason?: string; furnitureName?: string } {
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
    return { ok: true, furnitureName: def.name };
  }

  placeFurniture(itemId: string, x: number, y: number, rot: 0 | 1 | 2 | 3): boolean {
    if (!canPlaceFurniture(this.state.house.furniture, itemId, x, y, rot)) {
      return false;
    }
    if (!this.removeItem(itemId, 1)) return false;
    this.state.house.furniture.push({ itemId, x, y, rot });
    const clock = getCurrentGameClock();
    this.pushMemoryToAllResidents({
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
        dailyFlags: {},
      };
      this.state.residents.push(found);
    }
    if (!found.dailyFlags) {
      found.dailyFlags = {};
    }
    return found;
  }

  getWorldFlags(): Record<string, boolean> {
    this.ensureWorldAndDaily();
    const merged: Record<string, boolean> = {};
    for (const r of this.state.residents) {
      Object.assign(merged, r.flags);
    }
    Object.assign(merged, this.state.world.flags);
    return merged;
  }

  getWorldDailyFlags(): Record<string, boolean> {
    this.ensureWorldAndDaily();
    const merged: Record<string, boolean> = {};
    for (const r of this.state.residents) {
      Object.assign(merged, r.dailyFlags ?? {});
    }
    Object.assign(merged, this.state.daily.flags);
    return merged;
  }

  getWorldMemory(): MemoryEvent[] {
    this.ensureWorldAndDaily();
    return this.state.world.memory;
  }

  getPlacedFurnitureNames(): string[] {
    return this.state.house.furniture
      .map((f) => getFurnitureById(f.itemId)?.name)
      .filter((name): name is string => Boolean(name));
  }

  buildDialogueContext(
    residentId: string,
    overrides: Partial<DialogueContext> = {}
  ): DialogueContext {
    this.ensureWorldAndDaily();
    const clock = getCurrentGameClock();
    const rState = this.getResidentState(residentId);
    const giftPick = pickGiftFurniture(residentId, this.state.inventory, this.state.house.furniture);
    return {
      playerName: this.state.player.name,
      timeOfDay: clock.timeOfDay,
      hour: clock.hour,
      dayKey: clock.dayKey,
      shopOpen: isShopOpen(clock.hour),
      placedFurnitureCount: this.state.house.furniture.length,
      placedFurnitureNames: this.getPlacedFurnitureNames(),
      inventoryFreeSlots: this.getInventoryFreeSlots(),
      inventoryFishCount: this.getInventoryFishCount(),
      giftAvailable: giftPick !== null,
      worldFlags: this.getWorldFlags(),
      worldDailyFlags: this.getWorldDailyFlags(),
      worldMemory: this.getWorldMemory(),
      giftFurnitureResolver: (rid: string) => {
        const picked = pickGiftFurniture(rid, this.state.inventory, this.state.house.furniture);
        return picked ? { itemId: picked.id, name: picked.name } : null;
      },
      residentState: rState,
      ...overrides,
    };
  }

  recordTalk(residentId: string, nodeId: string, grantDailyBonus = true): void {
    const r = this.getResidentState(residentId);
    const clock = getCurrentGameClock();
    if (grantDailyBonus && r.lastTalkedDay !== clock.dayKey) {
      r.friendship = Math.min(100, r.friendship + 3);
      r.lastTalkedDay = clock.dayKey;
    }
    r.recentDialogues = [
      ...r.recentDialogues.filter((d) => d.id !== nodeId),
      { id: nodeId, day: clock.dayKey },
    ].slice(-40);
    this.emit(false);
  }

  applyDialogueEffect(
    residentId: string,
    effect: DialogueEffect,
    meta?: { fishName?: string; dayKey?: string }
  ): {
    givenItemName?: string;
    startedDuel?: boolean;
    startedHouseVisit?: boolean;
  } {
    this.ensureWorldAndDaily();
    const r = this.getResidentState(residentId);
    const clock = getCurrentGameClock();
    const dayKey = meta?.dayKey ?? clock.dayKey;
    const result: {
      givenItemName?: string;
      startedDuel?: boolean;
      startedHouseVisit?: boolean;
    } = {};

    if (effect.friendship) {
      r.friendship = Math.max(0, Math.min(100, r.friendship + effect.friendship));
    }
    if (effect.coins) {
      this.state.player.coins += effect.coins;
    }
    // 9-3 #1·#5: setFlag 통일(flag 별칭 수용), 섬 공용 world.flags에 저장
    const flagName = effect.setFlag ?? effect.flag;
    if (flagName) {
      this.state.world.flags[flagName] = true;
    }
    // 9-3 #1·#4: 섬 공용 daily.flags에 저장
    if (effect.setDailyFlag) {
      this.state.daily.day = dayKey;
      this.state.daily.flags[effect.setDailyFlag] = true;
    }
    if (effect.memory) {
      const [rawType, ...rest] = effect.memory.split(':');
      const memType = rawType || 'talk';
      const detail = rest.join(':') || rawType;
      const mem: MemoryEvent = {
        day: dayKey,
        type: memType,
        detail,
        ...(meta?.fishName ? { fish: meta.fishName } : {}),
      };
      // 9-3 #1·#3: duel·visit·milestone은 섬 공용 world.memory에 저장 (milestone 10개 밀어내기 제외)
      if (WORLD_SHARED_MEMORY_TYPES.has(memType)) {
        this.pushWorldMemory(mem);
      } else {
        this.pushMemory(residentId, mem);
      }
    }
    if (effect.giveItem) {
      let itemId: string | null = effect.giveItem;
      if (itemId === '$giftFurniture') {
        const picked = pickGiftFurniture(residentId, this.state.inventory, this.state.house.furniture);
        itemId = picked ? picked.id : null;
      } else {
        itemId = normalizeGiveItemId(itemId);
      }
      if (itemId) {
        const added = this.addItem(itemId, 1);
        if (added) {
          result.givenItemName = getFurnitureById(itemId)?.name ?? itemId;
        }
      }
    }
    if (effect.startDuel) {
      const loc = clock.timeOfDay === 'evening' ? 'river' : 'sea';
      this.startFishingDuel(loc);
      result.startedDuel = true;
    }
    if (effect.startHouseVisit) {
      this.state.world.flags['mong_visiting'] = true;
      result.startedHouseVisit = true;
    }
    this.emit(false);
    return result;
  }

  // [v1 임시 규칙] M8 대사 원고 5-2 제안안 임시 적용 — 선우님 확인 후 조정 가능
  startFishingDuel(location: 'river' | 'sea', rng: () => number = Math.random): FishingDuelState {
    const clock = getCurrentGameClock();
    const soraRoll = rollFish(location, clock.timeOfDay, rng);
    const duel: FishingDuelState = {
      day: clock.dayKey,
      tries: 0,
      maxAttempts: 3,
      soraFishId: soraRoll.fish.id,
      bestFishName: '',
      bestPrice: 0,
      soraFishName: soraRoll.fish.name,
      soraPrice: soraRoll.fish.price,
    };
    this.state.duel = duel;
    this.emit(false);
    return duel;
  }

  getActiveDuel(): FishingDuelState | null {
    return this.state.duel ?? null;
  }

  recordDuelAttempt(caughtFish?: { name: string; price: number } | null):
    | { finished: false; tries: number; maxAttempts: number }
    | {
        finished: true;
        result: DuelResultType;
        playerFishName: string;
        soraFishName: string;
        playerPrice: number;
        soraPrice: number;
      }
    | null {
    const duel = this.state.duel;
    if (!duel) return null;

    duel.tries += 1;
    if (caughtFish && caughtFish.price > duel.bestPrice) {
      duel.bestPrice = caughtFish.price;
      duel.bestFishName = caughtFish.name;
    }

    if (duel.tries >= duel.maxAttempts) {
      const result: DuelResultType =
        duel.bestPrice > duel.soraPrice
          ? 'win'
          : duel.bestPrice < duel.soraPrice
          ? 'lose'
          : 'draw';
      const summary = {
        finished: true as const,
        result,
        playerFishName: duel.bestFishName || '빈 손',
        soraFishName: duel.soraFishName,
        playerPrice: duel.bestPrice,
        soraPrice: duel.soraPrice,
      };
      this.state.duel = null;
      this.emit(false);
      return summary;
    }

    this.emit(false);
    return {
      finished: false,
      tries: duel.tries,
      maxAttempts: duel.maxAttempts,
    };
  }

  isMongVisiting(): boolean {
    this.ensureWorldAndDaily();
    return Boolean(
      this.state.world.flags['mong_visiting'] ||
        this.getResidentState('mong').flags['mong_visiting']
    );
  }

  finishHouseVisit(): void {
    this.ensureWorldAndDaily();
    delete this.state.world.flags['mong_visiting'];
    delete this.getResidentState('mong').flags['mong_visiting'];
    this.emit(false);
  }

  setResidentFriendship(residentId: string, friendship: number): void {
    const r = this.getResidentState(residentId);
    r.friendship = Math.max(0, Math.min(100, friendship));
    this.emit(false);
  }

  setSoundEnabled(enabled: boolean): void {
    this.state.settings.sound = enabled;
    this.emit(false);
  }

  private pushWorldMemory(mem: MemoryEvent): void {
    this.ensureWorldAndDaily();
    this.state.world.memory = trimMemoriesPreservingMilestones(
      [...this.state.world.memory, mem],
      10
    );
  }

  private pushMemory(residentId: string, mem: MemoryEvent): void {
    const r = this.getResidentState(residentId);
    r.memory = trimMemoriesPreservingMilestones([...r.memory, mem], 10);
  }

  private pushMemoryToAllResidents(mem: MemoryEvent): void {
    for (const r of this.state.residents) {
      r.memory = trimMemoriesPreservingMilestones([...r.memory, mem], 10);
    }
  }
}

export const gameStore = new GameStore();
