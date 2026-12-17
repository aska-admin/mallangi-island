import type { SaveData } from '../store/types';
import { migrateSaveData } from './migrate';

export type SyncResult =
  | { status: 'ok'; save: SaveData }
  | { status: 'not_found' }
  | { status: 'conflict'; remote: SaveData }
  | { status: 'unconfigured' }
  | { status: 'error'; message: string };

export function getSyncApiUrl(): string {
  return (import.meta.env?.VITE_SYNC_API_URL as string | undefined) || '';
}

export async function fetchCloudSave(islandKey: string): Promise<SyncResult> {
  const apiUrl = getSyncApiUrl();
  if (!apiUrl) return { status: 'unconfigured' };

  try {
    const res = await fetch(`${apiUrl.replace(/\/$/, '')}/save`, {
      method: 'GET',
      headers: {
        'X-Island-Key': islandKey,
      },
    });
    if (res.status === 404) return { status: 'not_found' };
    if (!res.ok) return { status: 'error', message: `HTTP ${res.status}` };
    const json = await res.json();
    return { status: 'ok', save: migrateSaveData(json) };
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : '네트워크 오류' };
  }
}

export async function pushCloudSave(
  islandKey: string,
  data: SaveData,
  expectedRev: number
): Promise<SyncResult> {
  const apiUrl = getSyncApiUrl();
  if (!apiUrl) return { status: 'unconfigured' };

  try {
    const res = await fetch(`${apiUrl.replace(/\/$/, '')}/save`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Island-Key': islandKey,
        'If-Match': String(expectedRev),
      },
      body: JSON.stringify(data),
    });

    if (res.status === 409) {
      const remoteJson = await res.json();
      return { status: 'conflict', remote: migrateSaveData(remoteJson) };
    }
    if (!res.ok) return { status: 'error', message: `HTTP ${res.status}` };
    const json = await res.json();
    return { status: 'ok', save: migrateSaveData(json) };
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : '네트워크 오류' };
  }
}
