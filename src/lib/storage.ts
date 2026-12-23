import {AppDataSnapshot} from '../types';
import {createSeedSnapshot} from './textUtils';

const STORAGE_KEY = 'clipnota_workspace_v1';

export function loadSnapshot(): AppDataSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedSnapshot();
    const parsed = JSON.parse(raw) as Partial<AppDataSnapshot>;
    if (!parsed || !Array.isArray(parsed.notes) || !Array.isArray(parsed.folders)) {
      return createSeedSnapshot();
    }
    return {
      version: 1,
      notes: parsed.notes,
      folders: parsed.folders,
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      tempHistory: Array.isArray(parsed.tempHistory) ? parsed.tempHistory : [],
      settings: {
        historyLimit:
          parsed.settings && typeof parsed.settings.historyLimit === 'number'
            ? Math.max(10, Math.min(100, parsed.settings.historyLimit))
            : 30,
        warnWhenClientMissing:
          parsed.settings && typeof parsed.settings.warnWhenClientMissing === 'boolean'
            ? parsed.settings.warnWhenClientMissing
            : true,
      },
    };
  } catch {
    return createSeedSnapshot();
  }
}

export function saveSnapshot(snapshot: AppDataSnapshot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Gracefully ignore storage quota edge cases
  }
}

export function exportSnapshotAsJson(snapshot: AppDataSnapshot): void {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `clipnota-respaldo-${date}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
