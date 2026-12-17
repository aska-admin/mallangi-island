import type { TimeOfDay } from '../store/types';

export interface KstClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dayKey: string; // YYYY-MM-DD (05:00 기준 게임 날짜)
  calendarDay: string; // YYYY-MM-DD
  timeOfDay: TimeOfDay;
  formattedTime: string;
}

let debugFastForward = false;
let debugStartRealMs = 0;
let debugBaseMinutes = 6 * 60; // 06:00부터 시작

export function isDebugUrl(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('debug') === '1';
}

export function setDebugFastForward(enabled: boolean): void {
  debugFastForward = enabled;
  if (enabled) {
    debugStartRealMs = Date.now();
    const now = getKstClockFromDate(new Date());
    debugBaseMinutes = now.hour * 60 + now.minute;
  }
}

export function isDebugFastForward(): boolean {
  return debugFastForward;
}

export function getTimeOfDayFromHour(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'evening';
  return 'night';
}

export function getTimeOfDayLabel(tod: TimeOfDay): string {
  switch (tod) {
    case 'morning':
      return '아침';
    case 'day':
      return '낮';
    case 'evening':
      return '저녁';
    case 'night':
      return '밤';
  }
}

export function getTimeTintColor(tod: TimeOfDay): { color: number; alpha: number } {
  switch (tod) {
    case 'morning':
      return { color: 0xffb36b, alpha: 0.14 };
    case 'day':
      return { color: 0xffffff, alpha: 0 };
    case 'evening':
      return { color: 0xf48fb1, alpha: 0.24 };
    case 'night':
      return { color: 0x162447, alpha: 0.45 };
  }
}

export function getKstClockFromDate(date: Date): KstClock {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');

  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');
  const minute = get('minute');
  const second = get('second');

  const pad = (n: number) => String(n).padStart(2, '0');
  const calendarDay = `${year}-${pad(month)}-${pad(day)}`;

  // KST 05:00 기준 게임 날짜
  const shifted = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  const sParts = formatter.formatToParts(shifted);
  const sGet = (t: string) => sParts.find((p) => p.type === t)?.value ?? '00';
  const dayKey = `${sGet('year')}-${sGet('month')}-${sGet('day')}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dayKey,
    calendarDay,
    timeOfDay: getTimeOfDayFromHour(hour),
    formattedTime: `${pad(hour)}:${pad(minute)}`,
  };
}

export function getCurrentGameClock(): KstClock {
  const base = getKstClockFromDate(new Date());
  if (!debugFastForward) return base;

  // 1분에 하루(1440분) 지나감 -> 1초에 24분
  const elapsedSec = (Date.now() - debugStartRealMs) / 1000;
  const totalMinutes = Math.floor(debugBaseMinutes + elapsedSec * 24) % 1440;
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  return {
    ...base,
    hour,
    minute,
    timeOfDay: getTimeOfDayFromHour(hour),
    formattedTime: `${pad(hour)}:${pad(minute)}`,
  };
}
