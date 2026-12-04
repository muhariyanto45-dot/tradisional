import { WorldData } from '../types/game';

const STORAGE_KEY = 'terrapixel_saved_worlds_v1';

export interface LocalSavedWorldEntry {
  id: string;
  name: string;
  originLabel: string;
  scaleRatio: number;
  savedAt: number;
  world: WorldData;
}

export function listLocalSaves(): LocalSavedWorldEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LocalSavedWorldEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWorldLocally(world: WorldData): LocalSavedWorldEntry[] {
  const existing = listLocalSaves().filter((item) => item.id !== world.id);
  const entry: LocalSavedWorldEntry = {
    id: world.id,
    name: world.name,
    originLabel: world.originLabel,
    scaleRatio: world.scaleRatio,
    savedAt: Date.now(),
    world,
  };
  const next = [entry, ...existing].slice(0, 8);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota overflow by keeping fewer saves
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([entry]));
      return [entry];
    } catch {
      return next;
    }
  }
  return next;
}

export function deleteLocalSave(worldId: string): LocalSavedWorldEntry[] {
  const next = listLocalSaves().filter((item) => item.id !== worldId);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function exportWorldFile(world: WorldData): void {
  const payload = JSON.stringify({ format: 'terrapixel-world-v1', world }, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (world.name || 'terrapixel').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  a.href = url;
  a.download = `${slug}-1to${world.scaleRatio}.pixelworld.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseImportedWorldFile(file: File): Promise<WorldData> {
  const text = await file.text();
  const parsed = JSON.parse(text) as { format?: string; world?: WorldData } | WorldData;
  const candidate = 'world' in parsed && parsed.world ? parsed.world : (parsed as WorldData);
  if (
    !candidate ||
    !Array.isArray(candidate.tiles) ||
    typeof candidate.width !== 'number' ||
    typeof candidate.height !== 'number'
  ) {
    throw new Error('Invalid .pixelworld file format.');
  }
  return {
    ...candidate,
    id: `imported_${Date.now()}`,
  };
}
