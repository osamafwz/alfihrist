// Positive university-name evidence only; never derive a university from a person's name.
const aliases = new Set(['ummto','fgei.ummto','ub1','scholarworks@uaeu','uaeu','kaust','kfupm','mit','epfl','eth zürich','eth zurich','imperial college london','king\'s college london','university college london','london school of economics and political science']);
const token = /(?:^|[^\p{L}])(?:universit(?:y|ies|[eéè]|[aàä]t|à|eit|at)|universidad(?:e)?|universitas|uniwersytet|universiteit|üniversitesi|universitesi|universitet|universitetet)(?=$|[^\p{L}])/iu;
const arabic = /^(?:ال)?جامع[هة]\s+\p{L}/u;
const prose = /(?:\b(?:submitted|presented)\s+(?:to|for|by)\b|\b(?:thesis|dissertation)\s+(?:for|submitted|presented|to|in)\b|\b(in partial fulfillment|master of science|doctoral dissertation)\b|رسالة\s+(?:مقدمة|لنيل)|أطروحة\s+مقدمة)/iu;
export function isUniversityName(raw) {
  const s=String(raw||'').normalize('NFKC').replace(/\s+/g,' ').trim();
  if (!s || s.length>145 || prose.test(s) || /https?:\/\/|[\r\n]/i.test(String(raw||''))) return false;
  if (aliases.has(s.toLowerCase())) return true;
  return (arabic.test(s) || token.test(s)) && /\p{L}{2,}/u.test(s.replace(token,'').replace(/^(?:ال)?جامع[هة]/u,''));
}
