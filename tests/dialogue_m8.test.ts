import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  attachParticle,
  interpolateDialogue,
  RuleDialogueProvider,
} from '../src/dialogue/ruleProvider';
import { createInitialSaveData, migrateSaveData } from '../src/save/migrate';
import { gameStore } from '../src/store/gameStore';
import type { CommonChoiceDef, DialogueNode, TimeOfDay } from '../src/store/types';
import { getGiftPoolConfig, pickGiftFurniture } from '../src/systems/shop';
import { setDebugHourOverride } from '../src/systems/time';

const DIALOGUE_DIR = path.resolve(process.cwd(), 'data/dialogue');

describe('M8 정식 대사 JSON 기계검사 & 조사 토큰', () => {
  it('doto/sora/mong/common JSON이 JSON.parse를 통과하고 본편 120항목·중복 0건·조사 오류 0건이다', () => {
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

    // common.json (5-5 물고기 주기 공용 선택지)도 기계검사 통과
    const commonRaw = fs.readFileSync(path.join(DIALOGUE_DIR, 'common.json'), 'utf8');
    const commonParsed = JSON.parse(commonRaw) as CommonChoiceDef[];
    expect(Array.isArray(commonParsed)).toBe(true);
    expect(commonParsed.some((c) => c.id === 'common_give_fish')).toBe(true);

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
            giftAvailable: true,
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
    const afterFriend = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      worldFlags: { doto_stage_friend: true },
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
    expect(signLate!.commonChoices).toBeUndefined();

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

describe('M8 이벤트 3개 · P1-C 엔진 보강 9개 · S-1/S-2 승인 반영', () => {
  it('P1-C #1/#3/#6 + S-2: 첫 판매 직후 같은 날엔 doto_e02 안 나오고, 첫날 15번 더 팔아도 milestone 보존돼 다음 날 발동', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    gameStore.replaceState(createInitialSaveData('말랑이'));
    gameStore.addItem('fish_crucian', 16);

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
    expect(firstSaleDlg!.effect?.memory).toBe('milestone:first_sale');
    expect(firstSaleDlg!.lines.join(' ')).toContain('붕어');
    gameStore.applyDialogueEffect('doto', firstSaleDlg!.effect!, { dayKey: '2026-12-17' });

    expect(gameStore.getState().world.flags['first_sale_done']).toBe(true);
    expect(gameStore.getResidentState('doto').friendship).toBe(5);
    expect(gameStore.getState().world.memory).toContainEqual({
      day: '2026-12-17',
      type: 'milestone',
      detail: 'first_sale',
    });

    // 같은 날(2026-12-17) 다시 말 걸기 → memoryBeforeToday 실패로 doto_e02 안 나옴
    const sameDayTalk = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        dayKey: '2026-12-17',
        timeOfDay: 'day',
        hour: 14,
      })
    );
    expect(sameDayTalk!.nodeId).not.toBe('doto_e02');

    // 첫날 물고기를 15번 더 팔고 공용 기억도 12개 추가해도 milestone:first_sale은 밀려나지 않음 (9-3 #3)
    for (let i = 0; i < 15; i++) {
      gameStore.sellFish('fish_crucian');
    }
    for (let i = 0; i < 12; i++) {
      gameStore.applyDialogueEffect('sora', { memory: 'visit:test' }, { dayKey: '2026-12-17' });
    }
    expect(
      gameStore
        .getState()
        .world.memory.some((m) => m.type === 'milestone' && m.detail === 'first_sale')
    ).toBe(true);

    // KST 05:00 넘어 다음 날(2026-12-18) → doto_e02 발동 ("지난번 첫 거래")
    const nextDayDlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        dayKey: '2026-12-18',
        timeOfDay: 'day',
        hour: 14,
      })
    );
    expect(nextDayDlg!.nodeId).toBe('doto_e02');
    expect(nextDayDlg!.lines.join(' ')).toContain('지난번 첫 거래');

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

  it('P1-C #1/#4/#6/#9 + S-1: 낚시 대결(소라) — 승리 다음 날 도토 doto_e05 공용 기억 반응, 패배 다음 날 도발(prio 10)→새 제안(prio 9)', async () => {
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
      gameStore.applyDialogueEffect('sora', offer!.effect!, { dayKey: '2026-12-17' });

      // 같은 날 다시 말 걸면 sora_duel_offered(daily.flags) 때문에 재제안 안 함
      expect(gameStore.getState().daily.flags['sora_duel_offered']).toBe(true);
      const secondTalk = await provider.getDialogue(
        'sora',
        gameStore.buildDialogueContext('sora', {
          timeOfDay: 'morning',
          hour: 8,
          dayKey: '2026-12-17',
        })
      );
      expect(secondTalk!.nodeId).not.toBe('sora_e01');

      // 대결 수락: SaveData.duel에 day·tries·soraFishId 저장 (9-3 #4)
      const duel = gameStore.startFishingDuel('sea', () => 0);
      expect(duel.day).toBeTruthy();
      expect(duel.tries).toBe(0);
      expect(duel.soraFishId).toBeTruthy();
      expect(duel.maxAttempts).toBe(3);

      const s1 = gameStore.recordDuelAttempt(null);
      expect(s1?.finished).toBe(false);
      if (s1 && !s1.finished) expect(s1.tries).toBe(1);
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
        gameStore.applyDialogueEffect('sora', resultDlg!.effect!, {
          dayKey: '2026-12-17',
          fishName: s3.playerFishName,
        });

        // 같은 날(2026-12-17)에는 doto_e05(memoryBeforeToday) 안 나옴
        const dotoSameDay = await provider.getDialogue(
          'doto',
          gameStore.buildDialogueContext('doto', {
            timeOfDay: 'day',
            hour: 14,
            dayKey: '2026-12-17',
          })
        );
        expect(dotoSameDay!.nodeId).not.toBe('doto_e05');

        // 다음 날(2026-12-18) 도토에게 말 걸면 공용 기억(world.memory)으로 doto_e05 발동
        const dotoNextDay = await provider.getDialogue(
          'doto',
          gameStore.buildDialogueContext('doto', {
            timeOfDay: 'day',
            hour: 14,
            dayKey: '2026-12-18',
          })
        );
        expect(dotoNextDay!.nodeId).toBe('doto_e05');
      }

      // S-1 + #9(notDailyFlag 배열): 2026-12-18 대결 패배 후 다음 날(2026-12-19) 아침
      // 1차 대화는 도발(sora_e06, prio 10), 2차 대화는 새 대결 제안(sora_e01, prio 9)
      gameStore.applyDialogueEffect('sora', { memory: 'duel:lose' }, { dayKey: '2026-12-18' });
      gameStore.getState().daily = { day: '2026-12-19', flags: {} };

      const tauntDlg = await provider.getDialogue(
        'sora',
        gameStore.buildDialogueContext('sora', {
          timeOfDay: 'morning',
          hour: 8,
          dayKey: '2026-12-19',
        })
      );
      expect(tauntDlg!.nodeId).toBe('sora_e06');
      expect(tauntDlg!.lines.join(' ')).toContain('지난번 대결');
      gameStore.applyDialogueEffect('sora', tauntDlg!.effect!, { dayKey: '2026-12-19' });
      expect(gameStore.getState().daily.flags['sora_taunted']).toBe(true);

      // 같은 날 두 번째 대화 → sora_taunted 때문에 sora_e06 제외 → sora_e01(대결 제안) 발동!
      const nextOffer = await provider.getDialogue(
        'sora',
        gameStore.buildDialogueContext('sora', {
          timeOfDay: 'morning',
          hour: 8,
          dayKey: '2026-12-19',
        })
      );
      expect(nextOffer!.nodeId).toBe('sora_e01');
    } finally {
      setDebugHourOverride(null);
    }
  });

  it('P1-C #1/#4/#7: 단짝 3명에게 차례로 말 걸어도 선물은 하루 1번만(gift_today 공용), 새로고침 후에도 유지', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    gameStore.replaceState(createInitialSaveData('말랑이'));
    for (const id of ['doto', 'sora', 'mong']) {
      gameStore.setResidentFriendship(id, 60);
    }
    // 단계 전환 플래그 미리 완료
    gameStore.getState().world.flags = {
      doto_stage_friend: true,
      doto_stage_best: true,
      sora_stage_friend: true,
      sora_stage_best: true,
      mong_stage_friend: true,
      mong_stage_best: true,
    };

    // 1. 도토에게 먼저 말 걸기 → doto_f03 선물 발동, 공용 daily.flags.gift_today 켜짐
    const dotoDlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(dotoDlg!.nodeId).toBe('doto_f03');
    expect(dotoDlg!.effect?.setDailyFlag).toBe('gift_today');
    gameStore.applyDialogueEffect('doto', dotoDlg!.effect!, { dayKey: '2026-12-17' });

    // 2. 같은 날 소라·몽이에게 말 걸기 → gift_today 공용 플래그 때문에 선물 안 나옴
    const soraDlg = await provider.getDialogue(
      'sora',
      gameStore.buildDialogueContext('sora', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(soraDlg!.nodeId).not.toBe('sora_f03');

    const mongDlg = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(mongDlg!.nodeId).not.toBe('mong_f03');
    expect(mongDlg!.nodeId).not.toBe('mong_f04');

    // 3. 새로고침 시뮬레이션 (JSON 직렬화 + migrateSaveData 복원) 후에도 gift_today 유지
    const reloaded = migrateSaveData(JSON.parse(JSON.stringify(gameStore.getState())));
    gameStore.replaceState(reloaded);
    const dotoAfterReload = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(dotoAfterReload!.nodeId).not.toBe('doto_f03');
  });

  it('M-7 / P1-F: 가방 빈칸 2칸이면 대결 제안(inventoryFree: 3) 안 나오고, 0칸이면 선물 항목(inventoryFree: 1) 안 나옴', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    gameStore.replaceState(createInitialSaveData('말랑이'));

    // 가방 18칸 채움 (빈칸 2칸) → sora_e01(inventoryFree: 3) 안 나옴
    for (let i = 0; i < 18; i++) {
      gameStore.getState().inventory.push({ itemId: `dummy_${i}`, count: 1 });
    }
    expect(gameStore.getInventoryFreeSlots()).toBe(2);

    const duelBlocked = await provider.getDialogue(
      'sora',
      gameStore.buildDialogueContext('sora', { timeOfDay: 'morning', hour: 8, dayKey: '2026-12-17' })
    );
    expect(duelBlocked!.nodeId).not.toBe('sora_e01');

    // 1칸 비워 3칸 확보 → sora_e01 나옴
    gameStore.getState().inventory.pop();
    expect(gameStore.getInventoryFreeSlots()).toBe(3);
    const duelAllowed = await provider.getDialogue(
      'sora',
      gameStore.buildDialogueContext('sora', { timeOfDay: 'morning', hour: 8, dayKey: '2026-12-17' })
    );
    expect(duelAllowed!.nodeId).toBe('sora_e01');

    // 가방 20칸 가득 채움 (빈칸 0칸) → 단짝 선물 doto_f03(inventoryFree: 1) 안 나옴
    while (gameStore.getState().inventory.length < 20) {
      gameStore.getState().inventory.push({
        itemId: `full_${gameStore.getState().inventory.length}`,
        count: 1,
      });
    }
    expect(gameStore.getInventoryFreeSlots()).toBe(0);
    gameStore.setResidentFriendship('doto', 60);
    gameStore.getState().world.flags = { doto_stage_friend: true, doto_stage_best: true };

    const giftBlocked = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(giftBlocked!.nodeId).not.toBe('doto_f03');
  });

  it('P1-C #7 (giftPool · giftAvailable): 500코인 이하만 허용, 후보 모두 3개 보유 시 doto_f03 안 나오고 빈 {furniture} 0건', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    const pool = getGiftPoolConfig();
    expect(pool.maxPrice).toBe(500);
    expect(pool.maxOwned).toBe(3);
    // 어항(1200)·침대(800)는 어떤 주민 giftPool에도 없음
    expect(pool.sora).not.toContain('furn_aquarium');
    expect(pool.doto).not.toContain('furn_bed');

    // 도토 giftPool 전부 3개씩 보유 → pickGiftFurniture === null → giftAvailable === false
    gameStore.replaceState(createInitialSaveData('말랑이'));
    gameStore.setResidentFriendship('doto', 60);
    gameStore.getState().world.flags = { doto_stage_friend: true, doto_stage_best: true };
    gameStore.addItem('furn_plant', 3);
    gameStore.addItem('furn_chair', 3);
    gameStore.addItem('furn_table', 3);

    expect(
      pickGiftFurniture('doto', gameStore.getState().inventory, gameStore.getState().house.furniture)
    ).toBeNull();

    const dlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(dlg!.nodeId).not.toBe('doto_f03');
    expect(dlg!.lines.join(' ')).not.toContain('{furniture}');

    // 몽이 단짝 첫 선물: mong_f03 → furn_mong_painting 지급
    gameStore.replaceState(createInitialSaveData('말랑이'));
    gameStore.setResidentFriendship('mong', 55);
    gameStore.getState().world.flags = { mong_stage_friend: true, mong_stage_best: true };
    const mongGift = await provider.getDialogue(
      'mong',
      gameStore.buildDialogueContext('mong', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(mongGift!.nodeId).toBe('mong_f03');
    expect(mongGift!.effect?.giveItem).toBe('furn_mong_painting');
    const applied = gameStore.applyDialogueEffect('mong', mongGift!.effect!, { dayKey: '2026-12-17' });
    expect(applied.givenItemName).toBe('몽이의 그림');
  });

  it('P1-C #2/#8 (물고기 주기 · afterGift · fish 필드): 가방 물고기 1 감소, 호감도 +5(귀함 +10), 같은 날 2회차 미표시, rare 판매 {fish} 치환', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    gameStore.replaceState(createInitialSaveData('말랑이'));
    gameStore.addItem('fish_crucian', 1); // 흔함 (+5)
    gameStore.addItem('fish_sweetfish', 1); // 귀함 (+10)

    // 1. 일반 대화 시 common_give_fish 선택지 노출
    const talkBefore = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(talkBefore!.commonChoices?.map((c) => c.id)).toContain('common_give_fish');

    // 2. 도토에게 일반 물고기(붕어) 선물 → 가방 1 감소, 호감도 +5, 기억 fish 필드 저장
    const gift1 = gameStore.giveFishToResident('doto', 'fish_crucian');
    expect(gift1.ok).toBe(true);
    expect(gift1.friendshipGain).toBe(5);
    expect(gameStore.getInventoryFishCount()).toBe(1);
    expect(gameStore.getResidentState('doto').friendship).toBe(5);
    expect(gameStore.getResidentState('doto').memory.at(-1)).toMatchObject({
      type: 'gift',
      detail: 'doto',
      fish: '붕어',
    });

    // 3. 직후 trigger: afterGift → doto_f04 발동
    const afterGift1 = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        trigger: 'afterGift',
        fishName: gift1.fishName,
        dayKey: '2026-12-17',
      })
    );
    expect(afterGift1!.nodeId).toBe('doto_f04');

    // 4. 같은 날 도토 두 번째 대화 → doto_fish_given 때문에 물고기 주기 선택지 미표시
    const talkAfter = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', { timeOfDay: 'day', hour: 14, dayKey: '2026-12-17' })
    );
    expect(talkAfter!.commonChoices).toBeUndefined();

    // 5. 소라에게 귀한 물고기(은어) 선물 → 호감도 +10
    const giftRare = gameStore.giveFishToResident('sora', 'fish_sweetfish');
    expect(giftRare.ok).toBe(true);
    expect(giftRare.friendshipGain).toBe(10);
    expect(gameStore.getResidentState('sora').friendship).toBe(10);
    expect(gameStore.getInventoryFishCount()).toBe(0);

    // 6. 기억 fish 필드(9-3 #2): 달빛 해파리 판매 후 다른 물고기를 잡아도 doto_e04의 {fish}가 달빛 해파리로 치환됨
    gameStore.getState().world.flags['first_sale_done'] = true;
    gameStore.addItem('fish_moon_jellyfish', 1);
    const sellRare = gameStore.sellFish('fish_moon_jellyfish');
    expect(sellRare.ok).toBe(true);
    gameStore.recordFishCaught('fish_crucian', '붕어', 'common');

    const rareDlg = await provider.getDialogue(
      'doto',
      gameStore.buildDialogueContext('doto', {
        timeOfDay: 'day',
        hour: 14,
        dayKey: gameStore.getState().shop.day,
      })
    );
    expect(rareDlg!.nodeId).toBe('doto_e04');
    expect(rareDlg!.lines.join(' ')).toContain('달빛 해파리');
  });

  it('P1-C #5 & 이벤트 ③ 집 구경(몽이): setFlag/flag 별칭 통일 + 가구 5개 제안 → enterHouse 체인 → 도토 반응(doto_e06)', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    gameStore.replaceState(createInitialSaveData('말랑이'));

    // setFlag 통일 + 레거시 flag 별칭 모두 world.flags에 저장됨 (9-3 #5)
    gameStore.applyDialogueEffect('doto', { flag: 'legacy_alias_flag' });
    gameStore.applyDialogueEffect('doto', { setFlag: 'canonical_flag' });
    expect(gameStore.getState().world.flags['legacy_alias_flag']).toBe(true);
    expect(gameStore.getState().world.flags['canonical_flag']).toBe(true);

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

    // 가구 5개(별 무늬 러그 포함) → 제안 발동 (이벤트 대사에는 물고기 주기 안 붙음)
    gameStore.addItem('fish_crucian', 1);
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
    expect(offer!.commonChoices).toBeUndefined();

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
    gameStore.applyDialogueEffect('mong', step3!.effect!, { dayKey: '2026-12-17' });
    gameStore.finishHouseVisit();

    expect(gameStore.getState().world.flags['mong_visit_done']).toBe(true);
    expect(gameStore.getResidentState('mong').friendship).toBe(5);
    expect(gameStore.getState().world.memory).toContainEqual({
      day: '2026-12-17',
      type: 'visit',
      detail: 'house',
    });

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
});
