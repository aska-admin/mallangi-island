export type TimeOfDay = 'morning' | 'day' | 'evening' | 'night';

export type SceneId = 'island' | 'house';

export type DialogueTrigger =
  | 'talk'
  | 'afterSell'
  | 'afterBuy'
  | 'enterHouse'
  | 'duelResult'
  | 'signClosed'
  | 'afterGift';

export type DuelResultType = 'win' | 'lose' | 'draw';

export type KnownMemoryType =
  | 'caught_fish'
  | 'sold'
  | 'placed_furniture'
  | 'gift'
  | 'talk'
  | 'duel'
  | 'visit'
  | 'milestone';

export type MemoryType = KnownMemoryType | (string & {});

export interface MemoryEvent {
  day: string;
  type: MemoryType;
  detail: string;
  fish?: string;
}

export interface ResidentState {
  id: string;
  friendship: number;
  mood: 'happy' | 'normal' | 'sleepy' | 'busy';
  lastTalkedDay: string;
  recentDialogues: { id: string; day: string }[];
  memory: MemoryEvent[];
  flags: Record<string, boolean>;
  dailyFlags: Record<string, boolean>;
}

export interface InventoryItem {
  itemId: string;
  count: number;
}

export interface PlacedFurniture {
  itemId: string;
  x: number;
  y: number;
  rot: 0 | 1 | 2 | 3;
}

export interface WorldState {
  flags: Record<string, boolean>;
  memory: MemoryEvent[];
}

export interface DailyState {
  day: string;
  flags: Record<string, boolean>;
}

// [v1 임시 규칙] M8 대사 원고 5-2 제안안 임시 적용 — 선우님 확인 후 조정 가능
export interface FishingDuelState {
  day: string;
  tries: number;
  maxAttempts: number;
  soraFishId: string;
  bestFishName: string;
  bestPrice: number;
  soraFishName: string;
  soraPrice: number;
}

export interface SaveData {
  schemaVersion: 2;
  rev: number;
  savedAt: string;
  deviceId: string;
  player: {
    name: string;
    x: number;
    y: number;
    scene: SceneId;
    coins: number;
  };
  inventory: InventoryItem[];
  house: {
    furniture: PlacedFurniture[];
  };
  world: WorldState;
  daily: DailyState;
  residents: ResidentState[];
  shop: {
    day: string;
    stock: string[];
  };
  duel?: FishingDuelState | null;
  log: {
    fishCaught: Record<string, number>;
    firstPlayedDay: string;
  };
  settings: {
    sound: boolean;
    debug?: boolean;
  };
}

export interface FishDef {
  id: string;
  name: string;
  location: 'river' | 'sea';
  times: TimeOfDay[];
  rarity: 'common' | 'uncommon' | 'rare';
  price: number;
  sizeCm: [number, number];
  description: string;
}

export interface FurnitureDef {
  id: string;
  name: string;
  width: number;
  height: number;
  price: number | null;
  color: string;
  description: string;
}

export interface GiftPoolConfig {
  maxPrice: number;
  maxOwned: number;
  doto: string[];
  sora: string[];
  mong: string[];
  [residentId: string]: number | string[];
}

export interface ResidentDef {
  id: string;
  name: string;
  species: string;
  role: string;
  catchphrase: string;
  color: string;
  accentColor: string;
  schedule: Record<TimeOfDay, { x: number; y: number; label: string }>;
}

export interface DialogueEffect {
  friendship?: number;
  coins?: number;
  flag?: string;
  setFlag?: string;
  setDailyFlag?: string;
  giveItem?: string;
  openShop?: boolean;
  startDuel?: boolean;
  startHouseVisit?: boolean;
  memory?: string;
}

export interface DialogueChoice {
  text: string;
  effect?: DialogueEffect;
  reply?: string;
}

export interface DialogueCondition {
  timeOfDay?: TimeOfDay[];
  friendshipMin?: number;
  friendshipMax?: number;
  memory?: string;
  memoryBeforeToday?: string;
  flag?: string | string[];
  notFlag?: string | string[];
  dailyFlag?: string | string[];
  notDailyFlag?: string | string[];
  hour?: [number, number];
  furnitureCountMin?: number;
  minPlacedFurniture?: number;
  trigger?: DialogueTrigger;
  inventoryFree?: number;
  inventoryFishMin?: number;
  giftAvailable?: boolean;
  duelResult?: DuelResultType;
  followOf?: string;
  shopOpen?: boolean;
}

export interface DialogueNode {
  id: string;
  cat?: 'daily' | 'time' | 'friendship' | 'event' | 'sign';
  when: DialogueCondition;
  priority: number;
  lines: string[];
  choices?: DialogueChoice[];
  effect?: DialogueEffect;
  variants?: Record<string, string>;
}

export interface CommonChoiceEffect {
  openGiftPicker?: 'fish';
  setDailyFlag?: string;
  giftFriendship?: { default: number; rare: number };
  memory?: string;
}

export interface CommonChoiceDef {
  id: string;
  text: string;
  when: DialogueCondition;
  effect: CommonChoiceEffect;
  then?: { trigger: DialogueTrigger };
}
