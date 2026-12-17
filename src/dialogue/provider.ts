import type {
  DialogueChoice,
  DialogueEffect,
  DialogueNode,
  DialogueTrigger,
  DuelResultType,
  ResidentState,
  TimeOfDay,
} from '../store/types';

export interface DialogueContext {
  playerName: string;
  timeOfDay: TimeOfDay;
  hour?: number;
  dayKey: string;
  shopOpen: boolean;
  placedFurnitureCount: number;
  placedFurnitureNames?: string[];
  inventoryFreeSlots?: number;
  trigger?: DialogueTrigger;
  duelResult?: DuelResultType;
  followOf?: string;
  fishName?: string;
  soraFishName?: string;
  furnitureName?: string;
  giftFurnitureResolver?: (residentId: string) => { itemId: string; name: string } | null;
  worldFlags?: Record<string, boolean>;
  worldDailyFlags?: Record<string, boolean>;
  residentState: ResidentState;
}

export interface DialogueResponse {
  nodeId: string;
  cat?: DialogueNode['cat'];
  lines: string[];
  choices?: DialogueChoice[];
  effect?: DialogueEffect;
  resolvedGiftItemId?: string;
  resolvedGiftItemName?: string;
}

export interface DialogueProvider {
  getDialogue(residentId: string, ctx: DialogueContext): Promise<DialogueResponse | null>;
}
