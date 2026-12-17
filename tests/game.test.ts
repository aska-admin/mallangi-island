import { describe, expect, it } from 'vitest';
import { RuleDialogueProvider } from '../src/dialogue/ruleProvider';
import { createInitialSaveData, migrateSaveData } from '../src/save/migrate';
import {
  consumeIslandKeyFromUrl,
  decodeShareSnapshot,
  encodeShareSnapshot,
  getActiveSaveStorageKey,
  isCloudSyncAllowed,
} from '../src/save/saveManager';
import { gameStore } from '../src/store/gameStore';
import { rollFish } from '../src/systems/fishing';
import { canPlaceFurniture } from '../src/systems/furniture';
import { findPathAStar } from '../src/systems/schedule';
import {
  calculateSellPrice,
  generateDailyShopStock,
  isShopOpen,
} from '../src/systems/shop';
import {
  getCurrentGameClock,
  getKstClockFromDate,
  getTimeOfDayFromHour,
  setDebugFastForward,
} from '../src/systems/time';

describe('시간 시스템 (KST · P0-3 날짜 경계)', () => {
  it('시간대 4단계를 정확히 분류한다', () => {
    expect(getTimeOfDayFromHour(5)).toBe('morning');
    expect(getTimeOfDayFromHour(10)).toBe('morning');
    expect(getTimeOfDayFromHour(11)).toBe('day');
    expect(getTimeOfDayFromHour(16)).toBe('day');
    expect(getTimeOfDayFromHour(17)).toBe('evening');
    expect(getTimeOfDayFromHour(19)).toBe('evening');
    expect(getTimeOfDayFromHour(20)).toBe('night');
    expect(getTimeOfDayFromHour(4)).toBe('night');
  });

  it('UTC 시각을 Asia/Seoul(KST)로 변환한다', () => {
    // 2026-12-17 00:30:00 UTC === 2026-12-17 09:30:00 KST
    const clock = getKstClockFromDate(new Date('2026-12-17T00:30:00Z'));
    expect(clock.hour).toBe(9);
    expect(clock.minute).toBe(30);
    expect(clock.timeOfDay).toBe('morning');
    expect(clock.dayKey).toBe('2026-12-17');
  });

  it('KST 04:59는 전날 게임 날짜(dayKey)로 계산한다', () => {
    // 2026-12-16 19:59:00 UTC === 2026-12-17 04:59:00 KST
    const clock = getKstClockFromDate(new Date('2026-12-16T19:59:00Z'));
    expect(clock.calendarDay).toBe('2026-12-17');
    expect(clock.hour).toBe(4);
    expect(clock.minute).toBe(59);
    expect(clock.timeOfDay).toBe('night');
    expect(clock.dayKey).toBe('2026-12-16');
  });

  it('KST 05:00은 오늘 게임 날짜(dayKey)로 전환된다', () => {
    // 2026-12-16 20:00:00 UTC === 2026-12-17 05:00:00 KST
    const clock = getKstClockFromDate(new Date('2026-12-16T20:00:00Z'));
    expect(clock.calendarDay).toBe('2026-12-17');
    expect(clock.hour).toBe(5);
    expect(clock.minute).toBe(0);
    expect(clock.timeOfDay).toBe('morning');
    expect(clock.dayKey).toBe('2026-12-17');
  });

  it('디버그 빨리감기로 KST 05:00을 넘기면 dayKey가 다음 날로 바뀐다', () => {
    const startUtc = new Date('2026-12-16T19:55:00Z'); // 2026-12-17 04:55 KST (dayKey: 2026-12-16)
    const now0 = Date.now();
    setDebugFastForward(true, startUtc);
    try {
      const before = getCurrentGameClock(now0);
      expect(before.dayKey).toBe('2026-12-16');
      // 1초 = 24분 → 1초 경과 시 05:19 KST (dayKey: 2026-12-17)
      const after = getCurrentGameClock(now0 + 1000);
      expect(after.dayKey).toBe('2026-12-17');
      expect(after.timeOfDay).toBe('morning');
    } finally {
      setDebugFastForward(false);
    }
  });
});

describe('낚시·가게 일일 진열(P1-4)·가구 배치', () => {
  it('장소와 시간대에 맞는 물고기를 낚는다', () => {
    const res = rollFish('sea', 'night', () => 0.95);
    expect(res.fish.location).toBe('sea');
    expect(res.fish.times).toContain('night');
    expect(res.sizeCm).toBeGreaterThan(0);
  });

  it('가게 영업시간(07~22)과 호감도 보너스를 계산한다', () => {
    expect(isShopOpen(6)).toBe(false);
    expect(isShopOpen(7)).toBe(true);
    expect(isShopOpen(21)).toBe(true);
    expect(isShopOpen(22)).toBe(false);
    expect(calculateSellPrice(100, 100)).toBe(110);
  });

  it('매일(KST 05:00 기준) 판매 가능한 가구 4종을 진열하고 선물 전용 가구는 제외한다', () => {
    const stock1 = generateDailyShopStock('2026-12-17');
    const stock2 = generateDailyShopStock('2026-12-18');
    expect(stock1).toHaveLength(4);
    expect(new Set(stock1).size).toBe(4);
    expect(stock1).not.toContain('furn_mong_painting');
    expect(stock2).toHaveLength(4);
    expect(stock2).not.toContain('furn_mong_painting');
    expect(stock1).not.toEqual(stock2);
  });

  it('장기 미접속 세이브를 불러오면 현재 dayKey로 가게 진열을 자동 갱신한다', () => {
    const oldSave = createInitialSaveData('말랑이');
    oldSave.shop = {
      day: '2026-12-01',
      stock: ['furn_chair', 'furn_plant', 'furn_bed', 'furn_table'],
    };
    const todayKey = getCurrentGameClock().dayKey;
    gameStore.replaceState(oldSave);
    const updated = gameStore.getState();
    expect(updated.shop.day).toBe(todayKey);
    expect(updated.shop.stock).toEqual(generateDailyShopStock(todayKey));
  });

  it('가구 배치 시 문 앞과 겹침을 막는다', () => {
    expect(canPlaceFurniture([], 'furn_chair', 3, 5, 0)).toBe(false); // 문 앞
    expect(canPlaceFurniture([], 'furn_bed', 0, 0, 0)).toBe(true);
    expect(
      canPlaceFurniture([{ itemId: 'furn_bed', x: 0, y: 0, rot: 0 }], 'furn_chair', 1, 1, 0)
    ).toBe(false);
    expect(
      canPlaceFurniture([{ itemId: 'furn_bed', x: 0, y: 0, rot: 0 }], 'furn_chair', 2, 0, 0)
    ).toBe(true);
  });
});

describe('주민 대사(P1-2 반복 금지) & 길찾기', () => {
  it('규칙 기반 대사 엔진이 조건·기억·치환({player}, {fish})을 반영한다', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    const baseSave = createInitialSaveData('말랑이');
    const doto = baseSave.residents.find((r) => r.id === 'doto')!;

    const res = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      trigger: 'afterSell',
      fishName: '붕어',
      residentState: doto,
    });
    expect(res).not.toBeNull();
    expect(res!.nodeId).toBe('doto_e01');
    expect(res!.lines.join(' ')).toContain('붕어');
  });

  it('같은 대사는 3일 이내 반복하지 않고, 3일이 지나면 다시 선택할 수 있다', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    const baseSave = createInitialSaveData('말랑이');
    const sora = baseSave.residents.find((r) => r.id === 'sora')!;

    // 첫 호출: day 시간대 최고 우선순위 대사 선택
    const first = await provider.getDialogue('sora', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: sora,
    });
    expect(first).not.toBeNull();

    // 같은 날(0일) 및 2일 후(2026-12-19)에는 직전 대사 제외
    sora.recentDialogues.push({ id: first!.nodeId, day: '2026-12-17' });
    const day0 = await provider.getDialogue('sora', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: sora,
    });
    expect(day0!.nodeId).not.toBe(first!.nodeId);

    const day2 = await provider.getDialogue('sora', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-19',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: sora,
    });
    expect(day2!.nodeId).not.toBe(first!.nodeId);

    // 3일 후(2026-12-20)에는 다시 선택 허용
    const day3 = await provider.getDialogue('sora', {
      playerName: '말랑이',
      timeOfDay: 'day',
      hour: 14,
      dayKey: '2026-12-20',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: sora,
    });
    expect(day3!.nodeId).toBe(first!.nodeId);
  });

  it('A* 길찾기가 장애물을 피해 경로를 찾는다', () => {
    const path = findPathAStar({ x: 0, y: 0 }, { x: 2, y: 0 }, 4, 4, (x, y) => x === 1 && y === 0);
    expect(path.length).toBeGreaterThan(2);
    expect(path[path.length - 1]).toEqual({ x: 2, y: 0 });
  });
});

describe('세이브 변환(P1-2 migrate · v2 스키마) & 섬 열쇠(P1-3 #key=)', () => {
  it('null·손상·구버전(v0/v1) 부분 세이브를 안전하게 v2 스키마로 변환하며 기존 진행·알 수 없는 기억 type을 보존한다', () => {
    const fromNull = migrateSaveData(null);
    expect(fromNull.schemaVersion).toBe(2);
    expect(fromNull.residents).toHaveLength(3);
    expect(fromNull.world).toEqual({ flags: {}, memory: [] });
    expect(fromNull.daily.flags).toEqual({});

    const legacyPartial = {
      schemaVersion: 0,
      rev: 7,
      player: { name: '선우말랑', coins: 990 },
      inventory: [{ itemId: 'fish_crucian', count: 2 }],
      house: { furniture: [{ itemId: 'furn_chair', x: 1, y: 1, rot: 0 }] },
      // 주민 1명만 있고 recentDialogues·flags 누락 + v1 스타일 기억·알 수 없는 type 포함
      residents: [
        {
          id: 'doto',
          friendship: 45,
          flags: { first_sale_done: true },
          dailyFlags: { gift_today: true },
          memory: [
            { day: '2026-12-16', type: 'milestone', detail: 'first_sale' },
            { day: '2026-12-16', type: 'future_custom_event', detail: 'mystery' },
          ],
        },
      ],
      duel: {
        dayKey: '2026-12-16',
        attempts: 2,
        maxAttempts: 3,
        bestFishName: '은어',
        bestPrice: 600,
        soraFishName: '전갱이',
        soraPrice: 50,
      },
    };
    const migrated = migrateSaveData(legacyPartial);
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.rev).toBe(7);
    expect(migrated.player.name).toBe('선우말랑');
    expect(migrated.player.coins).toBe(990);
    expect(migrated.player.scene).toBe('island');
    expect(migrated.inventory).toEqual([{ itemId: 'fish_crucian', count: 2 }]);
    expect(migrated.house.furniture).toHaveLength(1);
    expect(migrated.residents).toHaveLength(3);
    expect(migrated.world.flags['first_sale_done']).toBe(true);
    expect(migrated.daily.flags['gift_today']).toBe(true);
    expect(migrated.world.memory).toContainEqual({
      day: '2026-12-16',
      type: 'milestone',
      detail: 'first_sale',
    });
    const doto = migrated.residents.find((r) => r.id === 'doto')!;
    expect(doto.friendship).toBe(45);
    expect(doto.recentDialogues).toEqual([]);
    // 알 수 없는 기억 type도 지우지 않고 그대로 보존한다 (9-3 #3)
    expect(doto.memory).toContainEqual({
      day: '2026-12-16',
      type: 'future_custom_event',
      detail: 'mystery',
    });
    expect(migrated.duel).toEqual({
      day: '2026-12-16',
      tries: 2,
      maxAttempts: 3,
      soraFishId: 'fish_horsemackerel',
      bestFishName: '은어',
      bestPrice: 600,
      soraFishName: '전갱이',
      soraPrice: 50,
    });
    expect(migrated.shop.stock).toHaveLength(4);
  });

  it('공유 스냅샷(?share=)은 왕복 일치하며 섬 열쇠를 포함하지 않는다', () => {
    const save = createInitialSaveData('말랑이');
    save.player.coins = 550;
    const token = encodeShareSnapshot(save);
    const decoded = decodeShareSnapshot(token);
    expect(decoded?.player.coins).toBe(550);
    expect('islandKey' in (decoded as unknown as Record<string, unknown>)).toBe(false);
  });

  it('#key= 해시에서 섬 열쇠를 읽고 history.replaceState로 주소에서 즉시 제거한다', () => {
    let replacedUrl: string | URL | null | undefined = null;
    const mockHistory = {
      replaceState(_data: unknown, _unused: string, url?: string | URL | null) {
        replacedUrl = url;
      },
    };

    const key = consumeIslandKeyFromUrl(
      { pathname: '/', search: '?debug=1', hash: '#key=star-mint-cloud-wave-shell-moon' },
      mockHistory
    );
    expect(key).toBe('star-mint-cloud-wave-shell-moon');
    expect(replacedUrl).toBe('/?debug=1');

    // 레거시 ?key= 도 읽고 즉시 쿼리에서 제거한다
    replacedUrl = null;
    const legacyKey = consumeIslandKeyFromUrl(
      { pathname: '/app/', search: '?key=legacy-key-sample&debug=1', hash: '' },
      mockHistory
    );
    expect(legacyKey).toBe('legacy-key-sample');
    expect(replacedUrl).toBe('/app/?debug=1');
  });

  it('P1-B: 디버그 모드는 별도 슬롯·클라우드 백업 끔으로 분리되고, 빨리감기 해제 후 실제 shop.day·하루 플래그가 보존된다', () => {
    expect(getActiveSaveStorageKey(false)).toBe('mallangi_island_save_v1');
    expect(getActiveSaveStorageKey(true)).toBe('mallangi_island_save_debug_v1');
    expect(getActiveSaveStorageKey(true)).not.toBe(getActiveSaveStorageKey(false));
    expect(isCloudSyncAllowed(true, false)).toBe(false);
    expect(isCloudSyncAllowed(false, true)).toBe(false);

    const realClock = getCurrentGameClock();
    const realSave = createInitialSaveData('말랑이');
    realSave.shop = {
      day: realClock.dayKey,
      stock: generateDailyShopStock(realClock.dayKey),
    };
    realSave.daily = {
      day: realClock.dayKey,
      flags: { sora_duel_offered: true, gift_today: true },
    };

    gameStore.replaceState(realSave);
    expect(gameStore.getState().shop.day).toBe(realClock.dayKey);

    // 실제 날짜보다 2일 미래 시각으로 빨리감기 진입
    const futureDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const futureDayKey = getKstClockFromDate(futureDate).dayKey;
    setDebugFastForward(true, futureDate);
    try {
      gameStore.refreshShopIfNewDay(true);
      // 빨리감기 중에는 가상 미래 날짜로 진열 갱신·공용 하루 플래그 초기화가 동작한다
      expect(gameStore.getState().shop.day).toBe(futureDayKey);
      expect(gameStore.getState().daily.day).toBe(futureDayKey);
      expect(gameStore.getState().daily.flags).toEqual({});
    } finally {
      // 빨리감기 해제 → 실제 세이브 스냅샷으로 복원
      setDebugFastForward(false);
    }

    expect(gameStore.getState().shop.day).toBe(realClock.dayKey);
    expect(gameStore.getState().shop.stock).toEqual(generateDailyShopStock(realClock.dayKey));
    expect(gameStore.getState().daily.day).toBe(realClock.dayKey);
    expect(gameStore.getState().daily.flags).toEqual({
      sora_duel_offered: true,
      gift_today: true,
    });
  });
});
