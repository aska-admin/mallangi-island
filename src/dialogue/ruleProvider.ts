import dotoDialogue from '../../data/dialogue/doto.json';
import soraDialogue from '../../data/dialogue/sora.json';
import mongDialogue from '../../data/dialogue/mong.json';
import type { DialogueNode } from '../store/types';
import { daysBetween, matchesCondition } from './conditions';
import type { DialogueContext, DialogueProvider, DialogueResponse } from './provider';

const DIALOGUE_MAP: Record<string, DialogueNode[]> = {
  doto: dotoDialogue as DialogueNode[],
  sora: soraDialogue as DialogueNode[],
  mong: mongDialogue as DialogueNode[],
};

function interpolate(text: string, ctx: DialogueContext): string {
  const lastFishMem = [...ctx.residentState.memory]
    .reverse()
    .find((m) => m.type === 'caught_fish');
  const fishName = lastFishMem ? lastFishMem.detail.split(':')[0] : '물고기';
  return text
    .replaceAll('{player}', ctx.playerName)
    .replaceAll('{fish}', fishName);
}

export class RuleDialogueProvider implements DialogueProvider {
  constructor(private rng: () => number = Math.random) {}

  async getDialogue(residentId: string, ctx: DialogueContext): Promise<DialogueResponse> {
    const nodes = DIALOGUE_MAP[residentId] ?? [];
    const matched = nodes.filter((n) => matchesCondition(n.when, ctx));

    const notRecent = matched.filter((n) => {
      const used = ctx.residentState.recentDialogues.find((r) => r.id === n.id);
      if (!used) return true;
      return daysBetween(used.day, ctx.dayKey) >= 3;
    });

    const pool = notRecent.length > 0 ? notRecent : matched;
    if (pool.length === 0) {
      return {
        nodeId: 'fallback',
        lines: [`안녕, ${ctx.playerName}! 오늘도 평화로운 하루네.`],
      };
    }

    const maxPriority = Math.max(...pool.map((n) => n.priority));
    const topNodes = pool.filter((n) => n.priority === maxPriority);
    const chosen = topNodes[Math.floor(this.rng() * topNodes.length)];

    return {
      nodeId: chosen.id,
      lines: chosen.lines.map((l) => interpolate(l, ctx)),
      choices: chosen.choices,
    };
  }
}

// v2 LLMProvider 자리 (현재는 RuleDialogueProvider로 폴백)
export class LLMDialogueProvider implements DialogueProvider {
  private fallback = new RuleDialogueProvider();

  async getDialogue(residentId: string, ctx: DialogueContext): Promise<DialogueResponse> {
    return this.fallback.getDialogue(residentId, ctx);
  }
}
