// Normalisation + tokenisation shared by the build script and the browser search.
export const AR = /[\u0600-\u06FF]/;
const DIACRITICS = /[\u064B-\u0652\u0670\u0640\u06D6-\u06ED\u08F0-\u08FF]/g;
const MAP = {
  'أ':'ا','إ':'ا','آ':'ا','ٱ':'ا','ٲ':'ا','ٳ':'ا','ۀ':'ه','ة':'ه','ى':'ي','ئ':'ي','ؤ':'و',
  'گ':'ك','پ':'ب','چ':'ج','ڤ':'ف','ژ':'ز','ڭ':'ك','ں':'ن','ﻻ':'لا'
};
export function norm(s) {
  if (!s) return '';
  let t = String(s).normalize ? String(s).normalize('NFKC') : String(s);
  t = t.replace(DIACRITICS, '');
  t = t.replace(/[أإآٱٲٳۀةىئؤگپچڤژڭں]/g, c => MAP[c] || c);
  t = t.replace(/[\u0660-\u0669]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48));
  t = t.replace(/[\u06F0-\u06F9]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x06F0 + 48));
  return t.toLowerCase();
}
export const STOP = new Set(('في من على عن الي الى مع هذا هذه ذلك تلك التي الذي الذين اللاتي ان انه أنها أو او ثم قد كان كانت يكون تكون بين عند كل بعد قبل كما منذ حتي حتى اذا إذا لم لن هل ما لا هو هي هم هن انا أنا نحن انت أنت غير حول خلال ضمن عبر وفق حسب بشان بشأن وهي وهو وفي ومن وعلى وعن والي والى ولا وما فهو فهي تم يتم به بها له لها بهذا بهذه حيث ايضا أيضا فقط اكثر أكثر اقل أقل جدا أي اي _ the a an of and or in on for to with by from at as is are was were be been being that this these those it its not no but if then than into about over under we you they he she i do does did has have had will would can could should may might must also more most other such only own same so too very s t just don now').split(/\s+/).filter(Boolean));
export function tokenize(s) {
  const out = [];
  for (const raw of norm(s).split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || raw.length < 2) continue;
    if (STOP.has(raw)) continue;
    out.push(raw);
  }
  return out;
}
const PREFIX = ['وال','بال','كال','فال','لل','ال'];
const SUFFIX = ['ات','ون','ين','يه','ها','هم','نا'];
export function variants(tok) {
  // بس سحب السابقة (ال، وال، بال…) — من غير قص اللواحق.
  // قص اللاحقة كان بيطلع جذور غلط: «المعزية» → «المعز» → نتايج ملهاش علاقة.
  const out = new Set([tok]);
  for (const p of PREFIX) {
    if (tok.startsWith(p) && tok.length - p.length >= 3) { out.add(tok.slice(p.length)); break; }
  }
  return [...out];
}
export function indexTokens(text) {
  const out = new Set();
  for (const t of tokenize(text)) for (const v of variants(t)) out.add(v);
  return out;
}
export function shardKey(tok) {
  return tok.length <= 2 ? tok : tok.slice(0, 2);
}
// مفتاح الشظية الفعلي: بعض المفاتيح متفتتة لحروف أعمق (split من الـmanifest)
export function keyFor(tok, split) {
  if (!split || !split.length || tok.length <= 2) return shardKey(tok);
  for (let i = 0; i < split.length; i++) {
    const p = split[i][0], len = split[i][1];
    if (tok.startsWith(p)) return tok.slice(0, Math.min(len, tok.length));
  }
  return shardKey(tok);
}
// ASCII-safe file name for a shard key (code points in hex, joined by _)
export function shardFile(key) {
  return [...key].map(c => c.codePointAt(0).toString(16)).join('_');
}

// مفتاح تجميع نسخ الكتب — نفس منطق books.js (عنوان رئيسي مطبع + أول مؤلف)
export function bookGroupKey(title, author) {
  let t = String(title || '');
  t = t.replace(/&[a-z#0-9]+;/gi, ' ');
  t = t.replace(/[\s=:،,.;·\-–—]+$/u, '').trim();
  const m = t.match(/^(.*?)\s*[:：]\s*(.+)$/);
  const main = m ? m[1].trim() : t;
  const tt = norm(main).replace(/\s+/g, '');
  const aa = norm(String(author || '').split(/[;,،]/)[0]).replace(/\s+/g, '');
  return (tt || norm(t)) + '|' + aa;
}
