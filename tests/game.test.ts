import { describe, expect, it } from 'vitest';
import { RuleDialogueProvider } from '../src/dialogue/ruleProvider';
import { createInitialSaveData, migrateSaveData } from '../src/save/migrate';
import { decodeShareSnapshot, encodeShareSnapshot } from '../src/save/saveManager';
import { rollFish } from '../src/systems/fishing';
import { canPlaceFurniture } from '../src/systems/furniture';
import { findPathAStar } from '../src/systems/schedule';
import { calculateSellPrice, generateDailyShopStock, isShopOpen } from '../src/systems/shop';
import { getKstClockFromDate, getTimeOfDayFromHour } from '../src/systems/time';

describe('시간 시스템 (KST)', () => {
  it('시간대 4단계를 정확히 분류한다', () => {
    expect(getTimeOfDayFromHour(5)).toBe('morning');
    expect(getTimeOfDayFromHour(11)).toBe('day');
    expect(getTimeOfDayFromHour(17)).toBe('evening');
    expect(getTimeOfDayFromHour(22)).toBe('night');
    expect(getTimeOfDayFromHour(3)).toBe('night');
  });

  it('UTC 시각을 Asia/Seoul(KST)로 변환한다', () => {
    // 2026-12-17 00:30:00 UTC === 2026-12-17 09:30:00 KST
    const clock = getKstClockFromDate(new Date('2026-12-17T00:30:00Z'));
    expect(clock.hour).toBe(9);
    expect(clock.minute).toBe(30);
    expect(clock.timeOfDay).toBe('morning');
    expect(clock.dayKey).toBe('2026-12-17');
  });

  it('새벽 04:00 KST는 전날 게임 날짜(05:00 기준)로 계산한다', () => {
    // 2026-12-16 19:00:00 UTC === 2026-12-17 04:00:00 KST
    const clock = getKstClockFromDate(new Date('2026-12-16T19:00:00Z'));
    expect(clock.hour).toBe(4);
    expect(clock.dayKey).toBe('2026-12-16');
  });
});

describe('낚시·가게·가구 배치', () => {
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
    expect(generateDailyShopStock('2026-12-17')).toHaveLength(4);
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

describe('주민 대사 & 길찾기 & 세이브 공유', () => {
  it('규칙 기반 대사 엔진이 조건과 기억을 반영한다', async () => {
    const provider = new RuleDialogueProvider(() => 0);
    const baseSave = createInitialSaveData('말랑이');
    const doto = baseSave.residents.find((r) => r.id === 'doto')!;
    doto.memory.push({ day: '2026-12-17', type: 'sold', detail: '붕어' });

    const res = await provider.getDialogue('doto', {
      playerName: '말랑이',
      timeOfDay: 'day',
      dayKey: '2026-12-17',
      shopOpen: true,
      placedFurnitureCount: 0,
      residentState: doto,
    });
    expect(res.nodeId).toBe('doto_first_sale_celebrate');
  });

  it('A* 길찾기가 장애물을 피해 경로를 찾는다', () => {
    const path = findPathAStar({ x: 0, y: 0 }, { x: 2, y: 0 }, 4, 4, (x, y) => x === 1 && y === 0);
    expect(path.length).toBeGreaterThan(2);
    expect(path[path.length - 1]).toEqual({ x: 2, y: 0 });
  });

  it('세이브 마이그레이션과 공유 링크 인코딩/디코딩이 왕복 일치한다', () => {
    const save = createInitialSaveData('말랑이');
    save.player.coins = 550;
    const token = encodeShareSnapshot(save);
    const decoded = decodeShareSnapshot(token);
    expect(decoded?.player.coins).toBe(550);
    expect(migrateSaveData(null).schemaVersion).toBe(1);
  });
});
