import { get, set } from 'idb-keyval';
import type { SaveData } from '../store/types';
import { isDebugFastForward, isDebugUrl } from '../systems/time';
import { createInitialSaveData, migrateSaveData } from './migrate';
import { fetchCloudSave, getSyncApiUrl, pushCloudSave, type SyncResult } from './cloudSync';

const SAVE_STORAGE_KEY = 'mallangi_island_save_v1';
const SAVE_STORAGE_KEY_DEBUG = 'mallangi_island_save_debug_v1';
const ISLAND_KEY_STORAGE = 'mallangi_island_key_v1';

export function getActiveSaveStorageKey(debugMode: boolean = isDebugUrl()): string {
  return debugMode ? SAVE_STORAGE_KEY_DEBUG : SAVE_STORAGE_KEY;
}

export function isCloudSyncAllowed(
  debugMode: boolean = isDebugUrl(),
  fastForward: boolean = isDebugFastForward()
): boolean {
  return Boolean(getSyncApiUrl()) && !debugMode && !fastForward;
}

const KEY_WORDS = [
  'star', 'mint', 'cloud', 'wave', 'shell', 'moon',
  'peach', 'coral', 'pearl', 'breeze', 'acorn', 'otter',
  'clover', 'dream', 'sunny', 'berry', 'honey', 'dew',
];

export function generateIslandKey(): string {
  const words: string[] = [];
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 6; i++) {
    words.push(KEY_WORDS[bytes[i] % KEY_WORDS.length]);
  }
  return words.join('-');
}

export async function getOrCreateIslandKey(): Promise<string> {
  try {
    const existing = await get<string>(ISLAND_KEY_STORAGE);
    if (existing) return existing;
  } catch {
    // ignore
  }
  if (typeof localStorage !== 'undefined') {
    const ls = localStorage.getItem(ISLAND_KEY_STORAGE);
    if (ls) return ls;
  }
  const fresh = generateIslandKey();
  await saveIslandKey(fresh);
  return fresh;
}

export async function saveIslandKey(key: string): Promise<void> {
  const trimmed = key.trim();
  try {
    await set(ISLAND_KEY_STORAGE, trimmed);
  } catch {
    // ignore
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ISLAND_KEY_STORAGE, trimmed);
  }
}

export async function loadLocalSave(debugMode: boolean = isDebugUrl()): Promise<SaveData | null> {
  const storageKey = getActiveSaveStorageKey(debugMode);
  try {
    const data = await get<unknown>(storageKey);
    if (data) return migrateSaveData(data);
  } catch {
    // fallback to localStorage
  }
  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      try {
        return migrateSaveData(JSON.parse(raw));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function writeLocalSave(
  save: SaveData,
  debugMode: boolean = isDebugUrl()
): Promise<void> {
  const storageKey = getActiveSaveStorageKey(debugMode);
  try {
    await set(storageKey, save);
  } catch {
    // ignore
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(save));
    } catch {
      // ignore
    }
  }
}

export function encodeShareSnapshot(save: SaveData): string {
  const json = JSON.stringify(save);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareSnapshot(token: string): SaveData | null {
  try {
    const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    return migrateSaveData(JSON.parse(json));
  } catch {
    return null;
  }
}

export interface LocationLike {
  pathname: string;
  search: string;
  hash: string;
}

export interface HistoryLike {
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

/**
 * URL 해시(#key=...)에서 섬 열쇠를 읽고 즉시 주소창·방문 기록에서 제거한다.
 * 구형 링크(?key=...)가 들어온 경우에도 읽은 즉시 쿼리에서 제거한다.
 */
export function consumeIslandKeyFromUrl(
  loc: LocationLike,
  hist?: HistoryLike
): string | null {
  const hashParams = new URLSearchParams(loc.hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(loc.search);

  const hashKey = hashParams.get('key')?.trim() || null;
  const queryKey = searchParams.get('key')?.trim() || null;
  const foundKey = hashKey || queryKey;

  if (hashKey !== null || queryKey !== null) {
    hashParams.delete('key');
    searchParams.delete('key');
    const nextSearch = searchParams.toString();
    const nextHash = hashParams.toString();
    const cleanUrl =
      loc.pathname +
      (nextSearch ? `?${nextSearch}` : '') +
      (nextHash ? `#${nextHash}` : '');
    hist?.replaceState(null, '', cleanUrl);
  }

  return foundKey;
}

export class SaveManager {
  private cloudTimer: number | null = null;
  private lastSyncedRev = 0;
  private pendingCloudSave: SaveData | null = null;
  private onlineListenerBound = false;
  private onConflict?: (local: SaveData, remote: SaveData) => void;

  constructor() {
    this.bindOnlineRetry();
  }

  private bindOnlineRetry(): void {
    if (this.onlineListenerBound || typeof window === 'undefined') return;
    this.onlineListenerBound = true;
    window.addEventListener('online', () => {
      void this.retryPendingCloudSync();
    });
  }

  hasPendingCloudSync(): boolean {
    return this.pendingCloudSave !== null;
  }

  setConflictHandler(handler: (local: SaveData, remote: SaveData) => void): void {
    this.onConflict = handler;
  }

  async init(): Promise<{ save: SaveData; islandKey: string; fromShareLink: boolean }> {
    this.bindOnlineRetry();
    const debugMode = isDebugUrl();
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const shareToken = params?.get('share');
    const urlKey =
      typeof window !== 'undefined'
        ? consumeIslandKeyFromUrl(window.location, window.history)
        : null;

    if (urlKey && !debugMode) {
      await saveIslandKey(urlKey);
    }

    const islandKey = await getOrCreateIslandKey();

    if (shareToken) {
      const shared = decodeShareSnapshot(shareToken);
      if (shared) {
        await writeLocalSave(shared, debugMode);
        this.lastSyncedRev = shared.rev;
        return { save: shared, islandKey, fromShareLink: true };
      }
    }

    let local = await loadLocalSave(debugMode);

    if (urlKey && !debugMode && isCloudSyncAllowed(debugMode, false)) {
      const remoteRes = await fetchCloudSave(islandKey);
      if (remoteRes.status === 'ok') {
        await writeLocalSave(remoteRes.save, false);
        this.lastSyncedRev = remoteRes.save.rev;
        return { save: remoteRes.save, islandKey, fromShareLink: true };
      }
    }

    if (!local) {
      local = createInitialSaveData();
      await writeLocalSave(local, debugMode);
    }
    this.lastSyncedRev = local.rev;
    return { save: local, islandKey, fromShareLink: false };
  }

  async saveImmediate(data: SaveData, syncNow = false): Promise<void> {
    // 디버그 빨리감기 중에는 실제 세이브 슬롯 및 클라우드 백업에 절대 쓰지 않는다 (P1-B)
    if (isDebugFastForward()) return;

    const debugMode = isDebugUrl();
    await writeLocalSave(data, debugMode);
    if (!isCloudSyncAllowed(debugMode, false)) return;

    this.pendingCloudSave = data;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (this.cloudTimer && typeof window !== 'undefined') {
        window.clearTimeout(this.cloudTimer);
        this.cloudTimer = null;
      }
      console.info(`[CloudSync] offline - queued rev=${data.rev} for online retry`);
      return;
    }

    if (syncNow) {
      if (this.cloudTimer && typeof window !== 'undefined') {
        window.clearTimeout(this.cloudTimer);
        this.cloudTimer = null;
      }
      await this.syncToCloud(data);
    } else if (!this.cloudTimer && typeof window !== 'undefined') {
      this.cloudTimer = window.setTimeout(() => {
        this.cloudTimer = null;
        void this.syncToCloud(this.pendingCloudSave ?? data);
      }, 10000);
    }
  }

  async syncToCloud(data: SaveData): Promise<SyncResult> {
    if (!isCloudSyncAllowed()) {
      return { status: 'unconfigured' };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.pendingCloudSave = data;
      console.info(`[CloudSync] offline - queued rev=${data.rev} for online retry`);
      return { status: 'error', message: 'offline' };
    }

    const key = await getOrCreateIslandKey();
    const res = await pushCloudSave(key, data, this.lastSyncedRev);
    if (res.status === 'ok') {
      this.lastSyncedRev = res.save.rev;
      if (this.pendingCloudSave && this.pendingCloudSave.rev <= data.rev) {
        this.pendingCloudSave = null;
      }
    } else if (res.status === 'conflict') {
      this.pendingCloudSave = null;
      this.onConflict?.(data, res.remote);
    } else if (res.status === 'error') {
      this.pendingCloudSave = data;
      console.info(`[CloudSync] backup failed (rev=${data.rev}, ${res.message}) - queued for retry`);
    }
    return res;
  }

  async retryPendingCloudSync(): Promise<SyncResult | null> {
    if (!this.pendingCloudSave || !isCloudSyncAllowed()) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    const target = this.pendingCloudSave;
    console.info(`[CloudSync] online restored - retrying backup (rev=${target.rev})`);
    const res = await this.syncToCloud(target);
    if (res.status === 'ok') {
      console.info(`[CloudSync] online retry succeeded (rev=${res.save.rev})`);
    }
    return res;
  }

  async loadFromCloudWithKey(newKey: string): Promise<SyncResult> {
    const debugMode = isDebugUrl();
    if (!debugMode) {
      await saveIslandKey(newKey);
    }
    const res = await fetchCloudSave(newKey);
    if (res.status === 'ok') {
      await writeLocalSave(res.save, debugMode);
      this.lastSyncedRev = res.save.rev;
      this.pendingCloudSave = null;
    }
    return res;
  }

  markRemoteAccepted(remote: SaveData): void {
    this.lastSyncedRev = remote.rev;
    this.pendingCloudSave = null;
  }
}

export const saveManager = new SaveManager();
