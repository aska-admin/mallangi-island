import { get, set } from 'idb-keyval';
import type { SaveData } from '../store/types';
import { createInitialSaveData, migrateSaveData } from './migrate';
import { fetchCloudSave, getSyncApiUrl, pushCloudSave, type SyncResult } from './cloudSync';

const SAVE_STORAGE_KEY = 'mallangi_island_save_v1';
const ISLAND_KEY_STORAGE = 'mallangi_island_key_v1';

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

export async function loadLocalSave(): Promise<SaveData | null> {
  try {
    const data = await get<unknown>(SAVE_STORAGE_KEY);
    if (data) return migrateSaveData(data);
  } catch {
    // fallback to localStorage
  }
  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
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

export async function writeLocalSave(save: SaveData): Promise<void> {
  try {
    await set(SAVE_STORAGE_KEY, save);
  } catch {
    // ignore
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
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

export class SaveManager {
  private cloudTimer: number | null = null;
  private lastSyncedRev = 0;
  private onConflict?: (local: SaveData, remote: SaveData) => void;

  setConflictHandler(handler: (local: SaveData, remote: SaveData) => void): void {
    this.onConflict = handler;
  }

  async init(): Promise<{ save: SaveData; islandKey: string; fromShareLink: boolean }> {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const shareToken = params?.get('share');
    const urlKey = params?.get('key');

    if (urlKey) {
      await saveIslandKey(urlKey);
    }

    const islandKey = await getOrCreateIslandKey();

    if (shareToken) {
      const shared = decodeShareSnapshot(shareToken);
      if (shared) {
        await writeLocalSave(shared);
        this.lastSyncedRev = shared.rev;
        return { save: shared, islandKey, fromShareLink: true };
      }
    }

    let local = await loadLocalSave();

    if (urlKey && getSyncApiUrl()) {
      const remoteRes = await fetchCloudSave(islandKey);
      if (remoteRes.status === 'ok') {
        await writeLocalSave(remoteRes.save);
        this.lastSyncedRev = remoteRes.save.rev;
        return { save: remoteRes.save, islandKey, fromShareLink: true };
      }
    }

    if (!local) {
      local = createInitialSaveData();
      await writeLocalSave(local);
    }
    this.lastSyncedRev = local.rev;
    return { save: local, islandKey, fromShareLink: false };
  }

  async saveImmediate(data: SaveData, syncNow = false): Promise<void> {
    await writeLocalSave(data);
    if (!getSyncApiUrl()) return;

    if (syncNow) {
      if (this.cloudTimer) {
        window.clearTimeout(this.cloudTimer);
        this.cloudTimer = null;
      }
      await this.syncToCloud(data);
    } else if (!this.cloudTimer && typeof window !== 'undefined') {
      this.cloudTimer = window.setTimeout(() => {
        this.cloudTimer = null;
        void this.syncToCloud(data);
      }, 10000);
    }
  }

  async syncToCloud(data: SaveData): Promise<SyncResult> {
    const key = await getOrCreateIslandKey();
    const res = await pushCloudSave(key, data, this.lastSyncedRev);
    if (res.status === 'ok') {
      this.lastSyncedRev = res.save.rev;
    } else if (res.status === 'conflict') {
      this.onConflict?.(data, res.remote);
    }
    return res;
  }

  async loadFromCloudWithKey(newKey: string): Promise<SyncResult> {
    await saveIslandKey(newKey);
    const res = await fetchCloudSave(newKey);
    if (res.status === 'ok') {
      await writeLocalSave(res.save);
      this.lastSyncedRev = res.save.rev;
    }
    return res;
  }

  markRemoteAccepted(remote: SaveData): void {
    this.lastSyncedRev = remote.rev;
  }
}

export const saveManager = new SaveManager();
