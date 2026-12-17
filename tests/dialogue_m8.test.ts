import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  attachParticle,
  interpolateDialogue,
  RuleDialogueProvider,
} from '../src/dialogue/ruleProvider';
import { createInitialSaveData } from '../src/save/migrate';
import { gameStore } from '../src/store/gameStore';
import type { DialogueNode, TimeOfDay } from '../src/store/types';
import { pickGiftFurniture } from '../src/systems/shop';
import { setDebugHourOverride } from '../src/systems/time';

const DIALOGUE_DIR = path.resolve(process.cwd(), 'data/dialogue');

describe('M8 정식 대사 JSON 기계검사 & 조사 토큰', () => {
  it('doto/sora/mong JSON이 JSON.parse를 통과하고 본편 120항목·중복 0건·조사 오류 0건이다', () => {
    const files = [
      { id: 'doto', expectedMain: 40, expectedTotal: 42 },
      { id: 'sora', expectedMain: 40, expectedTotal: 40 },
      { id: 'mong', expectedMain: 40, expectedTotal: 40 },
    ];

    const seenIds = new Set<string>();
    let totalMain = 0;

    for (const f of files) {
      const raw = fs.readFileSync(path.join(DIALOGUE_DIR, `${f.id}.json`), 'utf8');
      const parsed = JSON.parse(raw) as DialogueNode[];
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed).toHaveLength(f.expectedTotal);

      const mainItems = parsed.filter((n) => n.cat !== 'sign');
      expect(mainItems).toHaveLength(f.expectedMain);
      totalMain += mainItems.length;

      expect(parsed.filter((n) => n.cat === 'daily')).toHaveLength(20);
      expect(parsed.filter((n) => n.cat === 'time')).toHaveLength(8);
      expect(parsed.filter((n) => n.cat === 'friendship')).toHaveLength(6);
      expect(parsed.filter((n) => n.cat === 'event')).toHaveLength(6);

      for (const node of parsed) {
        expect(seenIds.has(node.id)).toBe(false);
        seenIds.add(node.id);

        const texts = [
          ...node.lines,
          ...(node.choices ?? []).flatMap((c) => [c.text, c.reply ?? '']),
          ...Object.values(node.variants ?? {}),
        ];
        for (const t of texts) {
          expect(t).not.toMatch(/\{player\}(은|는|이|가|을|를|와|과|랑|이랑)(?=[\s.,!?…~]|$)/);
        }
      }
    }

    expect(totalMain).toBe(120);
    expect(seenIds.size).toBe(122);
  });

  it('한국어 조사 토큰({player:은/이/랑})이 받침 유무에 따라 자연스럽게 치환된다', () => {
    expect(attachParticle('말랑이', '은')).toBe('말랑이는');
    expect(attachParticle('말랑이', '이')).toBe('말랑이가');
    expect(attachParticle('말랑이', '랑')).toBe('말랑이랑');

    expect(attachParticle('하늘', '은')).toBe('하늘은');
    expect(attachParticle('하늘', '이')).toBe('하늘이');
    expect(attachParticle('하늘', '랑')).toBe('하늘이랑');

    const base = createInitialSaveData('하늘');
    const sora = base.residents.find((r) => r.id === 'sora')!;
    const text = interpolateDialogue('{player:랑} {player:이} {player:은} 최고!', {
      playerName: '하늘',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: sora,
    });
    expect(text).toBe('하늘이랑 하늘이 하늘은 최고!');
  });
});

describe('M8 대사 선택 · 호감도 단계 · 3일 반복 금지 안전장치', () => {
  it('주민 3명 × 호감도 3단계(0/25/60) × 시간대 4개 = 모든 칸에서 정식 대사를 반환한다', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    const levels = [0, 25, 60];
    const times: { tod: TimeOfDay; hour: number }[] = [
      { tod: 'morning', hour: 8 },
      { tod: 'day', hour: 14 },
      { tod: 'evening', hour: 18 },
      { tod: 'night', hour: 21 },
    ];

    for (const residentId of ['doto', 'sora', 'mong']) {
      for (const friendship of levels) {
        for (const t of times) {
          const save = createInitialSaveData('말랑이');
          const r = save.residents.find((x) => x.id === residentId)!;
          r.friendship = friendship;
          const res = await provider.getDialogue(residentId, {
            playerName: '말랑이',
            timeOfDay: t.tod,
            hour: t.hour,
            dayKey: '2026-12-17',
            shopOpen: t.hour >= 7 && t.hour < 22,
            placedFurnitureCount: 0,
            inventoryFreeSlots: 20,
            giftFurnitureResolver: () => ({ itemId: 'furn_plant', name: '작은 화분' }),
            residentState: r,
          });
          expect(res).not.toBeNull();
          expect(res!.nodeId).not.toBe('fallback');
          expect(res!.lines.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('호감도 20/50 도달 시 단계 전환 대사가 1회 출력되고, 몽이 11시 기상 직후 대사와 영업 외 팻말이 동작한다', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    const save = createInitialSaveData('말랑이');
    const doto = save.residents.find((r) => r.id === 'doto')!;
    doto.friendship = 20;

    const friendRes = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: doto,
    });
    expect(friendRes!.nodeId).toBe('doto_f01');
    expect(friendRes!.effect?.setFlag).toBe('doto_stage_friend');

    // 플래그 적용 후 재호출 시 doto_f01 반복 안 함
    doto.flags['doto_stage_friend'] = true;
    const afterFriend = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: doto,
    });
    expect(afterFriend!.nodeId).not.toBe('doto_f01');

    // 몽이 11시 기상 대사
    const mong = save.residents.find((r) => r.id === 'mong')!;
    const mong11 = await provider.getDialogue('mong', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 11,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: mong,
    });
    expect(['mong_t01', 'mong_t03']).toContain(mong11!.nodeId);

    // 11시 외(14시)에는 mong_t01 매칭 불가
    mong.recentDialogues.push({ id: 'mong_t03', day: '2026-12-17' });
    const mong14 = await provider.getDialogue('mong', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: mong,
    });
    expect(mong14!.nodeId).not.toBe('mong_t01');

    // 가게 영업 외 팻말 (23시 / 03시)
    const signLate = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'night',
      hour: 23,
      dayKey: '2026-12-17',
      shopOpen: false,
      placedFurnitureCount: 0,
      trigger: 'signClosed',
      residentState: doto,
    });
    expect(signLate!.nodeId).toBe('doto_sign_01');

    const signDawn = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'night',
      hour: 3,
      dayKey: '2026-12-17',
      shopOpen: false,
      placedFurnitureCount: 0,
      trigger: 'signClosed',
      residentState: doto,
    });
    expect(signDawn!.nodeId).toBe('doto_sign_02');
  });

  it('모든 후보가 3일 반복 금지에 걸리면 가장 오래전에 쓴 항목을 선택해 빈 대화를 막는다', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    const save = createInitialSaveData('말랑이');
    const doto = save.residents.find((r) => r.id === 'doto')!;
    // 처음(0~19) + day 후보: doto_t03 + doto_d01..d07 모두 최근 사용 처리
    const ids = ['doto_t03', 'doto_d01', 'doto_d02', 'doto_d03', 'doto_d04', 'doto_d05', 'doto_d06', 'doto_d07'];
    ids.forEach((id, idx) => {
      doto.recentDialogues.push({
        id,
        day: idx === 2 ? '2026-12-15' : '2026-12-17', // doto_d02가 가장 오래됨
      });
    });

    const res = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: doto,
    });
    expect(res).not.toBeNull();
    expect(res!.nodeId).toBe('doto_d02');
  });
});

describe('M8 이벤트 3개 & 단짝 선물 밸런스 (v1 임시 규칙)', () => {
  it('이벤트 ① 첫 판매 축하(도토): afterSell 1회 발동 → 재발동 방지 → 다음 날 doto_e02 → 첫 구매 doto_e03', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    gameStore.replaceState(createInitialSaveData('말랑이'));
    gameStore.addItem('fish_crucian', 1);

    const sellRes = gameStore.sellFish('fish_crucian');
    expect(sellRes.ok).toBe(true);

    const firstSaleDlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        trigger: 'afterSell',
        fishName: sellRes.fishName,
        dayKey: '2026-12-17',
      })
    );
    expect(firstSaleDlg!.nodeId).toBe('doto_e01');
    expect(firstSaleDlg!.lines.join(' ')).toContain('붕어');
    gameStore.applyDialogueEffect('doto', firstSaleDlg!.effect!);

    expect(gameStore.getResidentState('doto').flags['first_sale_done']).toBe(true);
    expect(gameStore.getResidentState('doto').friendship).toBe(5);

    // 두 번째 판매 시에는 afterSell 재발동 안 함
    const secondSaleDlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        trigger: 'afterSell',
        fishName: '피라미',
        dayKey: '2026-12-17',
      })
    );
    expect(secondSaleDlg).toBeNull();

    // 다음 날(2026-12-18) 말 걸기 → doto_e02
    const doto = gameStore.getResidentState('doto');
    doto.memory.forEach((m) => {
      if (m.type === 'sold' && m.detail === 'first') m.day = '2026-12-17';
    });
    const nextDayDlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        dayKey: '2026-12-18',
        timeOfDay: 'day',
        hour: 14,
      })
    );
    expect(nextDayDlg!.nodeId).toBe('doto_e02');

    // 첫 가구 구매 afterBuy → doto_e03
    const firstBuyDlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        trigger: 'afterBuy',
        dayKey: '2026-12-18',
      })
    );
    expect(firstBuyDlg!.nodeId).toBe('doto_e03');
  });

  it('이벤트 ② 낚시 대결(소라 · v1 임시 규칙): 하루 1회 제안, 3회 시도 판정, 도토 소문 반응(doto_e05)', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    setDebugHourOverride(8); // 아침 (08시)
    try {
      gameStore.replaceState(createInitialSaveData('말랑이'));

      const offer = await provider.getDialogue(
        'sora',
        gameStore.buildDialogueContext('sora', {
          timeOfDay: 'morning',
          hour: 8,
          dayKey: '2026-12-17',
        })
      );
      expect(offer!.nodeId).toBe('sora_e01');
      gameStore.applyDialogueEffect('sora', offer!.effect!);

      // 같은 날 다시 말 걸면 sora_duel_offered 때문에 재제안 안 함
      const secondTalk = await provider.getDialogue(
        'sora',
        gameStore.buildDialogueContext('sora', {
          timeOfDay: 'morning',
          hour: 8,
          dayKey: '2026-12-17',
        })
      );
      expect(secondTalk!.nodeId).not.toBe('sora_e01');

      // 대결 수락: 소라 물고기 50코인(전갱이) 가정
      const duel = gameStore.startFishingDuel('sea', () => 0);
      expect(duel.maxAttempts).toBe(3);

      const s1 = gameStore.recordDuelAttempt(null); // 실패도 1회
      expect(s1?.finished).toBe(false);
      const s2 = gameStore.recordDuelAttempt({ name: '은어', price: 600 });
      expect(s2?.finished).toBe(false);
      const s3 = gameStore.recordDuelAttempt({ name: '붕어', price: 30 });
      expect(s3?.finished).toBe(true);
      if (s3 && s3.finished) {
        expect(s3.result).toBe('win');
        expect(s3.playerFishName).toBe('은어');

        const resultDlg = await provider.getDialogue(
          'sora',
          gameStore.buildDialogueContext('sora', {
            trigger: 'duelResult',
            duelResult: s3.result,
            fishName: s3.playerFishName,
            soraFishName: s3.soraFishName,
            dayKey: '2026-12-17',
          })
        );
        expect(resultDlg!.nodeId).toBe('sora_e04');
        expect(resultDlg!.lines.join(' ')).toContain('은어');
        gameStore.applyDialogueEffect('sora', resultDlg!.effect!);

        // 도토가 duel:win 기억에 반응 (doto_e05)
        const dotoHeard = await provider.getDialogue(
          'doto',
          gameStore.buildDialogueContext('doto', {
            timeOfDay: 'day',
            hour: 14,
            dayKey: '2026-12-17',
          })
        );
        expect(dotoHeard!.nodeId).toBe('doto_e05');
      }
    } finally {
      setDebugHourOverride(null);
    }
  });

  it('이벤트 ③ 집 구경(몽이): 가구 4개면 미발동, 5개면 제안 → enterHouse 체인(mong_e03→e04 $variants→e05) → 도토 반응(doto_e06)', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    gameStore.replaceState(createInitialSaveData('말랑이'));

    // 가구 4개 → 제안 안 나옴
    const fourFurn = [
      { itemId: 'furn_chair', x: 0, y: 0, rot: 0 as const },
      { itemId: 'furn_plant', x: 1, y: 0, rot: 0 as const },
      { itemId: 'furn_shell_lamp', x: 2, y: 0, rot: 0 as const },
      { itemId: 'furn_table', x: 4, y: 0, rot: 0 as const },
    ];
    gameStore.getState().house.furniture = [...fourFurn];
    const talk4 = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', {
        timeOfDay: 'day',
        hour: 14,
        dayKey: '2026-12-17',
      })
    );
    expect(talk4!.nodeId).not.toBe('mong_e01');

    // 가구 5개(별 무늬 러그 포함) → 제안 발동
    gameStore.getState().house.furniture.push({
      itemId: 'furn_star_rug',
      x: 0,
      y: 2,
      rot: 0,
    });
    const offer = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', {
        timeOfDay: 'day',
        hour: 14,
        dayKey: '2026-12-17',
      })
    );
    expect(offer!.nodeId).toBe('mong_e01');

    // 수락 → mong_visiting 활성화
    gameStore.applyDialogueEffect('mong', offer!.choices![0].effect!);
    expect(gameStore.isMongVisiting()).toBe(true);

    // 실내 입장 체인: mong_e03 → mong_e04($variants 2개) → mong_e05
    const step1 = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', {
        trigger: 'enterHouse',
        dayKey: '2026-12-17',
      })
    );
    expect(step1!.nodeId).toBe('mong_e03');

    const step2 = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', {
        trigger: 'enterHouse',
        followOf: step1!.nodeId,
        dayKey: '2026-12-17',
      })
    );
    expect(step2!.nodeId).toBe('mong_e04');
    expect(step2!.lines).toHaveLength(2);
    // 우선순위: 별 무늬 러그 > 조개 램프
    expect(step2!.lines[0]).toContain('별 무늬 러그');
    expect(step2!.lines[1]).toContain('조개 램프');

    const step3 = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', {
        trigger: 'enterHouse',
        followOf: step2!.nodeId,
        dayKey: '2026-12-17',
      })
    );
    expect(step3!.nodeId).toBe('mong_e05');
    gameStore.applyDialogueEffect('mong', step3!.effect!);
    gameStore.finishHouseVisit();

    expect(gameStore.getResidentState('mong').flags['mong_visit_done']).toBe(true);
    expect(gameStore.getResidentState('mong').friendship).toBe(5);

    // 도토가 몽이 집 구경 소문에 반응 (doto_e06)
    const dotoReaction = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        timeOfDay: 'day',
        hour: 14,
        dayKey: '2026-12-17',
      })
    );
    expect(dotoReaction!.nodeId).toBe('doto_e06');
  });

  it('단짝 선물 가구(v1 임시 밸런스 5-4): 보유 3개 이상 제외, 물고기 어항은 1개 상한, 몽이 첫 선물은 몽이의 그림', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    // 도토 기본 후보: furn_plant (3개 보유 시 furn_chair로 전환)
    const dotoPick1 = pickGiftFurniture('doto', [], []);
    expect(dotoPick1.id).toBe('furn_plant');
    const dotoPick2 = pickGiftFurniture('doto', [{ itemId: 'furn_plant', count: 3 }], []);
    expect(dotoPick2.id).toBe('furn_chair');

    // 소라: furn_shell_lamp 3개 + furn_aquarium 1개 보유 시 어항 중복 지급 방지
    const soraPick = pickGiftFurniture(
      'sora',
      [
        { itemId: 'furn_shell_lamp', count: 3 },
        { itemId: 'furn_aquarium', count: 1 },
      ],
      []
    );
    expect(soraPick.id).not.toBe('furn_aquarium');

    // 몽이 단짝 첫 선물: mong_f03 → furn_mong_painting 지급
    gameStore.replaceState(createInitialSaveData('말랑이'));
    const mong = gameStore.getResidentState('mong');
    mong.friendship = 55;
    mong.flags['mong_stage_friend'] = true;
    mong.flags['mong_stage_best'] = true;
    const giftRes = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', {
        timeOfDay: 'day',
        hour: 14,
        dayKey: '2026-12-17',
      })
    );
    expect(giftRes!.nodeId).toBe('mong_f03');
    expect(giftRes!.effect?.giveItem).toBe('furn_mong_painting');
    const applied = gameStore.applyDialogueEffect('mong', giftRes!.effect!);
    expect(applied.givenItemName).toBe('몽이의 그림');
  });
});
