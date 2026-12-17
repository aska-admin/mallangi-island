import type { DialogueChoice, ResidentState, TimeOfDay } from '../store/types';

export interface DialogueContext {
  playerName: string;
  timeOfDay: TimeOfDay;
  dayKey: string;
  shopOpen: boolean;
  placedFurnitureCount: number;
  residentState: ResidentState;
}

export interface DialogueResponse {
  nodeId: string;
  lines: string[];
  choices?: DialogueChoice[];
}

export interface DialogueProvider {
  getDialogue(residentId: string, ctx: DialogueContext): Promise<DialogueResponse>;
}
