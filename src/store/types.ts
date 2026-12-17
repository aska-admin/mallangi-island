export type TimeOfDay = 'morning' | 'day' | 'evening' | 'night';

export type SceneId = 'island' | 'house';

export interface MemoryEvent {
  day: string;
  type: 'caught_fish' | 'sold' | 'placed_furniture' | 'gift' | 'talk';
  detail: string;
}

export interface ResidentState {
  id: string;
  friendship: number;
  mood: 'happy' | 'normal' | 'sleepy' | 'busy';
  lastTalkedDay: string;
  recentDialogues: { id: string; day: string }[];
  memory: MemoryEvent[];
  flags: Record<string, boolean>;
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

export interface SaveData {
  schemaVersion: 1;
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
  residents: ResidentState[];
  shop: {
    day: string;
    stock: string[];
  };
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

export interface DialogueChoice {
  text: string;
  effect: {
    friendship?: number;
    coins?: number;
    flag?: string;
    giveItem?: string;
    openShop?: boolean;
  };
}

export interface DialogueCondition {
  timeOfDay?: TimeOfDay[];
  friendshipMin?: number;
  friendshipMax?: number;
  memory?: string;
  flag?: string;
  notFlag?: string;
  minPlacedFurniture?: number;
  shopOpen?: boolean;
}

export interface DialogueNode {
  id: string;
  when: DialogueCondition;
  priority: number;
  lines: string[];
  choices?: DialogueChoice[];
}
