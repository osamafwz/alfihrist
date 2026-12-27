// JSON-LD (schema.org) — وسم واحد لكل صفحة، يُبنى من نفس بيانات الصفحة.
const TAG_ID = 'ld-json';

export function setJsonLd(obj) {
  const prev = document.getElementById(TAG_ID);
  if (prev) prev.remove();
  const s = document.createElement('script');
  s.id = TAG_ID;
  s.type = 'application/ld+json';
  s.textContent = JSON.stringify(obj).replace(/</g, '\\u003c');
  document.head.appendChild(s);
  return obj;
}

export function peopleList(authors, cap) {
  const s = String(authors == null ? '' : authors).trim();
  if (!s) return undefined;
  const parts = s.split(/\s*[;؛|]\s*/).map(x => x.trim()).filter(Boolean);
  if (!parts.length) return undefined;
  return parts.slice(0, cap || 40).map(n => ({ '@type': 'Person', name: n }));
}

export function langCode(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return undefined;
  if (/^[a-z]{2}(-[a-z]{2})?$/i.test(s)) return s.toLowerCase();
  const map = {
    'Arabic': 'ar', 'العربية': 'ar', 'عربي': 'ar',
    'English': 'en', 'الإنجليزية': 'en', 'Persian': 'fa', 'الفارسية': 'fa',
    'French': 'fr', 'الفرنسية': 'fr', 'German': 'de', 'الألمانية': 'de',
    'Turkish': 'tr', 'التركية': 'tr', 'Urdu': 'ur', 'الأردية': 'ur',
    'Spanish': 'es', 'الإسبانية': 'es', 'Italian': 'it', 'الإيطالية': 'it'
  };
  return map[s];
}
