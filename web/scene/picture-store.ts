/** Raise when the look of a finished picture changes, so stored ones are dropped. */
export const RENDERER_VERSION = 3;
const DB_NAME = 'office-pictures';
const STORE = 'pictures';
const MAX_ENTRIES = 5;

export interface StoredPicture {
  key: string;
  savedAt: number;
  width: number;
  height: number;
  /** RGBA8 display colour. */
  color: ArrayBuffer;
  /** 24-bit depth in the RGB bytes of RGBA8. */
  depth: ArrayBuffer;
}

export interface PictureKeyParts {
  office: unknown;
  assets: string;
  quality: string;
  /** Only whether glow is baked in counts: 'simple' and 'full' share a picture. */
  bakedGlow: boolean;
  width: number;
  height: number;
  dpr: number;
  view: { x: number; z: number; zoom: number };
}

/** cyrb53: short, stable and good enough for a cache key. */
export function hashText(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function pictureKey(p: PictureKeyParts): string {
  const view = [p.view.x, p.view.z, p.view.zoom].map((v) => v.toFixed(3)).join(',');
  return [
    `v${RENDERER_VERSION}`,
    hashText(JSON.stringify(p.office)),
    p.assets,
    p.quality,
    p.bakedGlow ? 'glow' : 'plain',
    `${p.width}x${p.height}@${p.dpr}`,
    view,
  ].join('|');
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let database: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('savedAt', 'savedAt');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
  return database;
}

/** A missing, damaged or unavailable store only means a normal redraw, so every failure is null. */
export async function loadPicture(key: string, width: number, height: number): Promise<StoredPicture | null> {
  try {
    const db = await open();
    const rec = (await done(db.transaction(STORE).objectStore(STORE).get(key))) as StoredPicture | undefined;
    const bytes = width * height * 4;
    const ok =
      rec?.width === width &&
      rec.height === height &&
      rec.color?.byteLength === bytes &&
      rec.depth?.byteLength === bytes;
    return ok ? rec : null;
  } catch {
    return null;
  }
}

export async function savePicture(picture: StoredPicture): Promise<void> {
  try {
    const db = await open();
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    await done(store.put(picture));
    const oldestFirst = await done(store.index('savedAt').getAllKeys());
    for (const key of oldestFirst.slice(0, Math.max(0, oldestFirst.length - MAX_ENTRIES))) {
      store.delete(key);
    }
  } catch {
    // Quota or private window: the next start draws the office again.
  }
}
