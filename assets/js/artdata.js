// Shared article data access: manifest, meta shards, abstract shards.
import { shardOf } from './md5.js';
import { loadJSON } from './gz.js';

const BASE = 'data/art/';
export { loadJSON };

export async function manifest() {
  return loadJSON(BASE + 'manifest.json');
}

export const FIELDS = ['doi','title','authors','journal','issn','volume','issue','pages','year','lang','pdf','landing','type','citations','hasAbs'];

export function toObj(r) {
  const o = {};
  FIELDS.forEach((f, i) => { o[f] = r[i] === undefined ? '' : r[i]; });
  o.shard = shardOf(o.doi);
  return o;
}

export async function records(refs) {
  // refs: [[shard, idx], ...] -> array of record objects (order preserved)
  const byShard = new Map();
  for (const [s, i] of refs) {
    if (!byShard.has(s)) byShard.set(s, []);
    byShard.get(s).push(i);
  }
  const shards = [...byShard.keys()];
  const loaded = await Promise.all(shards.map(s => loadJSON(BASE + 'meta/' + s + '.json')));
  const map = new Map();
  shards.forEach((s, k) => { map.set(s, loaded[k] || []); });
  const out = [];
  for (const [s, i] of refs) {
    const arr = map.get(s);
    if (arr && arr[i]) out.push(toObj(arr[i]));
  }
  return out;
}

export async function byDoi(doi) {
  const s = shardOf(doi);
  const arr = await loadJSON(BASE + 'meta/' + s + '.json');
  if (!arr) return null;
  const key = String(doi).trim().toLowerCase();
  const hit = arr.find(r => r[0] === key);
  return hit ? toObj(hit) : null;
}

// الملخصات على موقع بيانات مستقل — ولو ما رجعتش بنخفي القسم بهدوء
const ABS_REMOTE = 'https://osamafwz.github.io/alfihrist-data/data/art/abs/';

export async function abstractOf(doi) {
  const s = shardOf(doi);
  let j = null;
  try { j = await loadJSON(ABS_REMOTE + s + '.json'); } catch (e) { j = null; }
  if (!j) { try { j = await loadJSON(BASE + 'abs/' + s + '.json'); } catch (e) { j = null; } }
  return j ? (j[String(doi).trim().toLowerCase()] || '') : '';
}
