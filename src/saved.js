import { sanitize } from './pose.js';
import { cleanCamera } from './camera.js';

// Saved poses and camera setups live in this browser only.
export const LIMIT = 50;

const KINDS = {
  pose: { key: 'posecraft-poses', clean: sanitize },
  camera: { key: 'posecraft-cameras', clean: cleanCamera },
};

/** [{ name, [kind]: value }], skipping anything that does not make sense. */
export function loadList(storage, kind) {
  const { key, clean } = KINDS[kind];
  try {
    return JSON.parse(storage.getItem(key) ?? '[]')
      .filter(item => typeof item?.name === 'string')
      .map(item => ({ name: item.name.slice(0, 30), [kind]: clean(item[kind]) }))
      .filter(item => item[kind])
      .slice(0, LIMIT);
  } catch {
    return [];
  }
}

/** Throws if the browser refuses to store it. */
export function storeList(storage, kind, list) {
  storage.setItem(KINDS[kind].key, JSON.stringify(list));
}
