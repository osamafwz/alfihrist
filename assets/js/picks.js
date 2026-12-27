// تحميل مستقل لبيانات المختارات (مع كسر كاش)
const PICKV = 'e3d3c1be';
async function loadPicks() {
  const url = 'data/picks.json.gz?v=' + PICKV;
  const r = await fetch(url);
  if (!r.ok) return null;
  if (typeof DecompressionStream === 'undefined') return null;
  const txt = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(txt);
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FAM = ['books', 'theses', 'articles', 'magazines'];

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function keyOf(t) {
  return String(t || '').replace(/[\u064B-\u0652]/g, '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase().slice(0, 90);
}

(async () => {
  let data = null;
  try { data = await loadPicks(); } catch (e) { return; }
  if (!data) return;
  const used = new Set();
  let filled = 0;
  for (const fam of FAM) {
    const ul = document.querySelector('#picks-' + fam + ' ol.cards');
    if (!ul) continue;
    const picked = [];
    for (const it of shuffle((data[fam] || []).slice())) {
      const k = keyOf(it.k || '');
      if (!k || used.has(k)) continue;
      used.add(k);
      picked.push(it);
      if (picked.length === 5) break;
    }
    if (!picked.length) continue;
    ul.innerHTML = picked.map(it => it.h).join('');
    filled++;
  }
  const sec = document.getElementById('picks');
  const hasQ = new URLSearchParams(location.search).get('q');
  if (sec && filled) sec.hidden = !!hasQ;
})();
