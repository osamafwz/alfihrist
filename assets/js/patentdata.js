import { loadJSON } from './gz.js';
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FIELDS = ['id', 'title', 'inventors', 'assignee', 'pubdate', 'priority', 'filing', 'language', 'abstract', 'ipc', 'url', 'pdf', 'source', 'country', 'doc_url', 'doc_pages'];
const toObj = a => { const o = {}; FIELDS.forEach((f, i) => { o[f] = a[i] === undefined ? '' : a[i]; }); return o; };
let idmap = null;
window.__patentById = async id => {
  if (!idmap) idmap = await loadJSON('data/patents/idmap.json');
  const ref = idmap && idmap[id];
  if (!ref) return null;
  const [shard, idx] = Array.isArray(ref) ? ref : String(ref).split(':');
  const d = await loadJSON('data/patents/meta/' + shard + '.json');
  const row = d && d[Number(idx)];
  return row ? toObj(row) : null;
};
