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
      version: 2,
      notes: parsed.notes.filter((note: any) => note && typeof note.id === 'string' && typeof note.title === 'string' && Array.isArray(note.variants)).map((note: any) => ({...note, customerTrigger: typeof note.customerTrigger === 'string' ? note.customerTrigger : '', folderId: typeof note.folderId === 'string' ? note.folderId : null, tagIds: Array.isArray(note.tagIds) ? note.tagIds.filter((id: unknown) => typeof id === 'string') : [], pinned: Boolean(note.pinned), order: Number.isFinite(note.order) ? note.order : 0, usageCount: Number.isFinite(note.usageCount) ? note.usageCount : 0, shortcutSlot: [1,2,3,4,5].includes(note.shortcutSlot) ? note.shortcutSlot : null, opacity: Number.isFinite(note.opacity) ? Math.max(0.2, Math.min(1, note.opacity)) : 0.72, createdAt: Number.isFinite(note.createdAt) ? note.createdAt : Date.now(), updatedAt: Number.isFinite(note.updatedAt) ? note.updatedAt : Date.now(), lastUsedAt: Number.isFinite(note.lastUsedAt) ? note.lastUsedAt : undefined, revisionHistory: Array.isArray(note.revisionHistory) ? note.revisionHistory.filter((revision: any) => revision && Number.isFinite(revision.savedAt) && typeof revision.title === 'string' && typeof revision.customerTrigger === 'string' && Array.isArray(revision.variants)).slice(-20) : [], deletedAt: Number.isFinite(note.deletedAt) ? note.deletedAt : null, variants: note.variants.filter((variant: any) => variant && typeof variant.id === 'string' && Array.isArray(variant.bubbles)).map((variant: any) => ({...variant, label: typeof variant.label === 'string' ? variant.label : 'Opción', usageCount: Number.isFinite(variant.usageCount) ? variant.usageCount : 0, bubbles: variant.bubbles.filter((bubble: any) => bubble && typeof bubble.id === 'string' && typeof bubble.text === 'string').map((bubble: any) => ({...bubble, label: typeof bubble.label === 'string' ? bubble.label : 'Mensaje'}))}))})),
      folders: parsed.folders.filter((folder: any) => folder && typeof folder.id === 'string' && typeof folder.name === 'string'),
      tags: Array.isArray(parsed.tags) ? parsed.tags.filter((tag: any) => tag && typeof tag.id === 'string' && typeof tag.name === 'string') : [],
      tempHistory: Array.isArray(parsed.tempHistory) ? parsed.tempHistory.filter((item: any) => item && typeof item.id === 'string' && typeof item.content === 'string').map((item: any) => ({...item, pinned: Boolean(item.pinned), createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now()})) : [],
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

export function saveSnapshot(snapshot: AppDataSnapshot): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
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
