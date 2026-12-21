// توسيع البحث: التخصص والجامعة يفهموا في كل العائلات.
// بيقرا data/facets.json (مبني من build/facets.py) ويحوّل كلمة زي «الجغرافيا»
// أو اسم زي «جامعة اليرموك» لمجموعة كلمات مكافئة (عربي + إنجليزي) تدور بيها.
import { norm, tokenize } from './text.js?v=18f1d0379e';

let FAC = null, loading = null;

export function loadFacets() {
  if (!loading) {
    loading = fetch('data/facets.json')
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(j => { FAC = j; return j; });
  }
  return loading;
}

const flat = q => ' ' + norm(q).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';

export function detect(q) {
  if (!FAC || !q) return null;
  const qn = flat(q);
  const qToks = tokenize(q);
  if (!qToks.length) return null;

  // 1) اسم جامعة كامل جوه البحث
  for (const u of FAC.unis) {
    const nn = norm(u.name).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
    if (nn && qn.includes(' ' + nn + ' ')) return { kind: 'uni', label: u.name, terms: u.terms, count: u.count, url: u.url };
  }
  // 2) كل كلمات اسم الجامعة موجودة
  for (const u of FAC.unis) {
    if (u.terms.length && u.terms.every(t => qToks.includes(t))) return { kind: 'uni', label: u.name, terms: u.terms, count: u.count, url: u.url };
  }
  // 3) تخصص: كلمة عربية مفتاحية أو جذرها
  for (const f of FAC.fields) {
    const hit = f.ar.some(a => qToks.some(t => t === a || (t.length >= 3 && t.startsWith(a)) || (a.length >= 3 && a.startsWith(t))));
    if (hit) return { kind: 'field', label: f.label, terms: [...f.ar, ...f.en] };
  }
  // 4) اسم تخصص من تخصصات الموقع
  for (const t of FAC.topics) {
    if (t.terms.length && t.terms.every(x => qToks.includes(x))) return { kind: 'topic', label: t.name, terms: t.terms };
  }
  return null;
}

// ملاحظة صغيرة تتحط تحت صف العائلات عشان الزائر يفهم الأرقام.
export function noteFor(facet, terms) {
  const shown = (terms || facet.terms).slice(0, 6).join(' · ');
  return 'بحث مرتبط بـ«' + facet.label + '»: ' + shown;
}
