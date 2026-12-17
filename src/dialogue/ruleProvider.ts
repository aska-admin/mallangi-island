import commonDialogue from '../../data/dialogue/common.json';
import dotoDialogue from '../../data/dialogue/doto.json';
import mongDialogue from '../../data/dialogue/mong.json';
import soraDialogue from '../../data/dialogue/sora.json';
import type {
  CommonChoiceDef,
  DialogueChoice,
  DialogueCondition,
  DialogueEffect,
  DialogueNode,
} from '../store/types';
import {
  daysBetween,
  findLatestMemoryByType,
  getCombinedMemories,
  matchesCondition,
  matchesMemoryDetail,
} from './conditions';
import type { DialogueContext, DialogueProvider, DialogueResponse } from './provider';

export const DIALOGUE_MAP: Record<string, DialogueNode[]> = {
  doto: dotoDialogue as DialogueNode[],
  sora: soraDialogue as DialogueNode[],
  mong: mongDialogue as DialogueNode[],
};

export const COMMON_CHOICES: CommonChoiceDef[] = commonDialogue as CommonChoiceDef[];

// 몽이 집 구경 가구 감상 우선순위 (M8 대사 원고 5-3)
export const MONG_VARIANT_PRIORITY = [
  '몽이의 그림',
  '별 무늬 러그',
  '물고기 어항',
  '조개 램프',
  '침대',
  '나무 탁자',
  '나무 의자',
  '작은 화분',
] as const;

export function hasHangulBatchim(word: string): boolean {
  const trimmed = word.trim();
  if (!trimmed) return false;
  const code = trimmed.charCodeAt(trimmed.length - 1);
  if (code >= 0xac00 && code <= 0xd7a3) {
    return (code - 0xac00) % 28 !== 0;
  }
  return false;
}

export function attachParticle(word: string, token: string): string {
  const batchim = hasHangulBatchim(word);
  switch (token) {
    case '은':
    case '는':
      return `${word}${batchim ? '은' : '는'}`;
    case '이':
    case '가':
      return `${word}${batchim ? '이' : '가'}`;
    case '랑':
    case '이랑':
      return `${word}${batchim ? '이랑' : '랑'}`;
    case '을':
    case '를':
      return `${word}${batchim ? '을' : '를'}`;
    case '와':
    case '과':
      return `${word}${batchim ? '과' : '와'}`;
    default:
      return `${word}${token}`;
  }
}

function resolveFishFromMemory(ctx: DialogueContext, node?: DialogueNode): string {
  if (ctx.fishName) return ctx.fishName;

  const memories = getCombinedMemories(ctx);

  // 1. 선택된 노드가 memory / memoryBeforeToday 조건을 가지면 해당 조건과 일치하는 최근 기억의 fish 필드 우선
  const memCond = node?.when.memory ?? node?.when.memoryBeforeToday;
  if (memCond) {
    const [memType, ...rest] = memCond.split(':');
    const memSub = rest.join(':') || undefined;
    if (node?.when.memoryBeforeToday) {
      const latest = findLatestMemoryByType(memories, memType);
      if (latest?.fish) return latest.fish;
    } else {
      const matchedMem = [...memories]
        .reverse()
        .find((m) => m.type === memType && matchesMemoryDetail(m, memSub) && Boolean(m.fish));
      if (matchedMem?.fish) return matchedMem.fish;
    }
  }

  // 2. 최근 기억 중 fish 필드가 있는 항목 사용 (9-3 #2)
  const latestWithFishField = [...memories].reverse().find((m) => Boolean(m.fish));
  if (latestWithFishField?.fish) {
    return latestWithFishField.fish;
  }

  // 3. 구버전 세이브(fish 필드 없음) 호환 폴백
  const legacyMem = [...memories]
    .reverse()
    .find(
      (m) =>
        (m.type === 'sold' && m.detail !== 'first' && m.detail !== 'rare') ||
        (m.type === 'caught_fish' && m.detail !== 'common' && m.detail !== 'uncommon' && m.detail !== 'rare')
    );
  return legacyMem ? legacyMem.detail.split(':')[0] : '물고기';
}

export function interpolateDialogue(
  text: string,
  ctx: DialogueContext,
  extra?: { furnitureName?: string; fishName?: string }
): string {
  const fishName = extra?.fishName ?? resolveFishFromMemory(ctx);
  const soraFishName = ctx.soraFishName ?? '물고기';
  const furnitureName = extra?.furnitureName ?? ctx.furnitureName ?? '가구';

  return text
    .replace(/\{player:([^}]+)\}/g, (_match, particle: string) =>
      attachParticle(ctx.playerName, particle)
    )
    .replaceAll('{player}', ctx.playerName)
    .replaceAll('{fish}', fishName)
    .replaceAll('{soraFish}', soraFishName)
    .replaceAll('{furniture}', furnitureName);
}

function substituteResidentFlag(
  val: string | string[] | undefined,
  residentId: string
): string | string[] | undefined {
  if (val === undefined) return undefined;
  if (Array.isArray(val)) return val.map((v) => v.replaceAll('$resident', residentId));
  return val.replaceAll('$resident', residentId);
}

/**
 * 5-5장 공용 선택지("물고기 주기") 조건 판정.
 * - 일반 대화(`trigger: talk`)에만 붙이며 이벤트(`event`)·팻말(`sign`) 대화에는 붙이지 않는다.
 */
export function getCommonChoicesForDialogue(
  residentId: string,
  ctx: DialogueContext,
  nodeCat?: DialogueNode['cat']
): CommonChoiceDef[] {
  if (nodeCat === 'event' || nodeCat === 'sign') {
    return [];
  }
  const matched: CommonChoiceDef[] = [];
  for (const def of COMMON_CHOICES) {
    const resolvedWhen: DialogueCondition = {
      ...def.when,
      flag: substituteResidentFlag(def.when.flag, residentId),
      notFlag: substituteResidentFlag(def.when.notFlag, residentId),
      dailyFlag: substituteResidentFlag(def.when.dailyFlag, residentId),
      notDailyFlag: substituteResidentFlag(def.when.notDailyFlag, residentId),
    };
    if (matchesCondition(resolvedWhen, ctx)) {
      matched.push({
        ...def,
        when: resolvedWhen,
        effect: {
          ...def.effect,
          setDailyFlag: def.effect.setDailyFlag?.replaceAll('$resident', residentId),
          memory: def.effect.memory?.replaceAll('$resident', residentId),
        },
      });
    }
  }
  return matched;
}

function isExemptFromRepeatRule(node: DialogueNode): boolean {
  if (node.cat === 'sign') return true;
  if (
    (node.cat === 'event' || node.cat === 'friendship') &&
    Boolean(node.when.notFlag || node.when.notDailyFlag || node.when.trigger)
  ) {
    return true;
  }
  return false;
}

function resolveLines(node: DialogueNode, ctx: DialogueContext): string[] {
  if (node.lines.length === 1 && node.lines[0] === '$variants' && node.variants) {
    const ownedNames = new Set(ctx.placedFurnitureNames ?? []);
    const picked: string[] = [];
    for (const name of MONG_VARIANT_PRIORITY) {
      if (ownedNames.has(name) && node.variants[name]) {
        picked.push(node.variants[name]);
        if (picked.length >= 2) break;
      }
    }
    if (picked.length === 0) {
      picked.push(node.variants._default ?? '음… 집이 따뜻한 것 같아…');
    }
    return picked;
  }
  return node.lines;
}

export class RuleDialogueProvider implements DialogueProvider {
  constructor(private rng: () => number = Math.random) {}

  async getDialogue(residentId: string, ctx: DialogueContext): Promise<DialogueResponse | null> {
    const nodes = DIALOGUE_MAP[residentId] ?? [];
    const matched = nodes.filter((n) => matchesCondition(n.when, ctx));

    if (matched.length === 0) {
      if ((ctx.trigger ?? 'talk') !== 'talk') {
        return null;
      }
      const commonChoices = getCommonChoicesForDialogue(residentId, ctx, 'daily');
      return {
        nodeId: 'fallback',
        lines: [`안녕, ${ctx.playerName}! 오늘도 평화로운 하루네.`],
        commonChoices: commonChoices.length > 0 ? commonChoices : undefined,
      };
    }

    const notRecent = matched.filter((n) => {
      if (isExemptFromRepeatRule(n)) return true;
      const used = ctx.residentState.recentDialogues.find((r) => r.id === n.id);
      if (!used) return true;
      return daysBetween(used.day, ctx.dayKey) >= 3;
    });

    let chosen: DialogueNode;
    if (notRecent.length > 0) {
      const maxPriority = Math.max(...notRecent.map((n) => n.priority));
      const topNodes = notRecent.filter((n) => n.priority === maxPriority);
      chosen = topNodes[Math.floor(this.rng() * topNodes.length)];
    } else {
      // 모든 후보가 3일 규칙에 걸리면 가장 오래전에 쓴 항목 선택 (원고 1-4 안전장치)
      const withAge = matched.map((n) => {
        const idx = ctx.residentState.recentDialogues.findIndex((r) => r.id === n.id);
        const rec = idx >= 0 ? ctx.residentState.recentDialogues[idx] : undefined;
        const ts = rec ? Date.parse(`${rec.day}T00:00:00Z`) : 0;
        return { node: n, ts: Number.isNaN(ts) ? 0 : ts, idx };
      });
      withAge.sort((a, b) => {
        if (a.ts !== b.ts) return a.ts - b.ts;
        if (a.idx !== b.idx) return a.idx - b.idx;
        return b.node.priority - a.node.priority;
      });
      chosen = withAge[0].node;
    }

    let resolvedEffect: DialogueEffect | undefined = chosen.effect ? { ...chosen.effect } : undefined;
    let resolvedGiftItemId: string | undefined;
    let resolvedGiftItemName: string | undefined;

    if (resolvedEffect?.giveItem === '$giftFurniture') {
      const picked = ctx.giftFurnitureResolver?.(residentId);
      if (picked) {
        resolvedGiftItemId = picked.itemId;
        resolvedGiftItemName = picked.name;
        resolvedEffect.giveItem = picked.itemId;
      } else {
        delete resolvedEffect.giveItem;
      }
    } else if (resolvedEffect?.giveItem === 'mong_painting') {
      resolvedGiftItemId = 'furn_mong_painting';
      resolvedGiftItemName = '몽이의 그림';
      resolvedEffect.giveItem = 'furn_mong_painting';
    }

    const resolvedFishName = resolveFishFromMemory(ctx, chosen);
    const extra = { furnitureName: resolvedGiftItemName, fishName: resolvedFishName };
    const rawLines = resolveLines(chosen, ctx);
    const lines = rawLines.map((l) => interpolateDialogue(l, ctx, extra));
    const choices: DialogueChoice[] | undefined = chosen.choices?.map((c) => ({
      ...c,
      text: interpolateDialogue(c.text, ctx, extra),
      reply: c.reply ? interpolateDialogue(c.reply, ctx, extra) : undefined,
    }));

    const commonChoices = getCommonChoicesForDialogue(residentId, ctx, chosen.cat);

    return {
      nodeId: chosen.id,
      cat: chosen.cat,
      lines,
      choices,
      commonChoices: commonChoices.length > 0 ? commonChoices : undefined,
      effect: resolvedEffect,
      resolvedGiftItemId,
      resolvedGiftItemName,
    };
  }
}

// v2 LLMProvider 자리 (현재는 RuleDialogueProvider로 폴백)
export class LLMDialogueProvider implements DialogueProvider {
  private fallback = new RuleDialogueProvider();

  async getDialogue(residentId: string, ctx: DialogueContext): Promise<DialogueResponse | null> {
    return this.fallback.getDialogue(residentId, ctx);
  }
}
