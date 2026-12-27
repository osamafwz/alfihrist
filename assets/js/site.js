// site.json: النصوص والتخطيط اللي بتتغير من صفحة الكنترول من غير بناء
(function () {
  const KEY = 'fihrist-site-v1';
  window.SITE = window.SITE || { texts: {}, limits: { cards_per_page: 20, home_family_cards: 5, home_latest_cards: 20, hero_stats: 5 } };

  function get(path, obj) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, path)) return obj[path];
    return String(path || '').split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }

  function apply(cfg) {
    window.SITE = cfg || window.SITE;
    const texts = (cfg && cfg.texts) || {};
    const limits = (cfg && cfg.limits) || {};
    window.SITE.texts = texts;
    window.SITE.limits = Object.assign({ cards_per_page: 20, home_family_cards: 5, home_latest_cards: 20 }, limits);

    // مفاتيح مربوطة بمحدِّدات جاهزة (تشتغل على الصفحات الحالية من غير بناء)
    const SEL = {
      'home.hero_title': '.hero .ah h3',
      'callout.title': '.fb .fbt h3',
      'callout.text': '.fb .fbt p'
    };
    for (const [key, sel] of Object.entries(SEL)) {
      const v = texts[key];
      if (v == null || v === '') continue;
      document.querySelectorAll(sel).forEach(el => { if (!el.hasAttribute('data-site')) el.textContent = v; });
    }
    document.querySelectorAll('[data-site]').forEach(el => {
      const v = get(el.getAttribute('data-site'), texts);
      if (v != null && v !== '') el.textContent = v;
    });
    document.querySelectorAll('[data-site-ph]').forEach(el => {
      const v = get(el.getAttribute('data-site-ph'), texts);
      if (v) el.setAttribute('placeholder', v);
    });
    // خانة البحث والزرار: لو مش معلّمين بـ data-site
    const q = document.getElementById('q');
    if (q && !q.hasAttribute('data-site-ph') && texts['home.search_placeholder'] && document.body.classList.contains('home')) {
      q.setAttribute('placeholder', texts['home.search_placeholder']);
    }
    const btn = document.querySelector('.searchbox .sbtn, #search-form .sbtn');
    if (btn && texts['home.search_button'] && !btn.hasAttribute('data-site')) {
      for (const node of btn.childNodes) {
        if (node.nodeType === 3 && node.textContent.trim()) { node.textContent = texts['home.search_button'] + ' '; break; }
      }
    }
    // عدد بلوكات الأرقام الظاهرة في الكتلة الخضراء (بلوك «الإجمالي» بيفضل)
    const stats = window.SITE.limits.hero_stats;
    if (stats) {
      const cells = [...document.querySelectorAll('.hero .sg .sc')].filter(c => !c.classList.contains('sc-total'));
      cells.forEach((c, i) => { c.style.display = i < stats ? '' : 'none'; });
    }
    const els = (cfg && cfg.elements) || {};
    for (const id of Object.keys(els)) {
      const v = els[id];
      if (!v || typeof v.text !== 'string') continue;
      let el = null;
      try {
        el = id.startsWith('sel:') ? document.querySelector(id.slice(4))
           : document.querySelector('[data-el="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
      } catch (e) { el = null; }
      if (!el || el.hasAttribute('data-data')) continue;
      el.textContent = v.text;
    }
    // التخطيط: إخفاء/حذف، نقل بين الحاويات، ترتيب، محاذاة
    const L = (cfg && cfg.layout) || {};
    const findEl = id => {
      try {
        return id && id.indexOf('sel:') === 0 ? document.querySelector(id.slice(4))
          : (id ? document.querySelector('[data-el="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]') : null);
      } catch (e) { return null; }
    };
    (L.hidden || []).forEach(id => { const el = findEl(id); if (el) el.style.display = 'none'; });
    (L.moved || []).forEach(m => {
      const el = findEl(m.id), to = findEl(m.to);
      if (el && to && !to.contains(el)) to.appendChild(el);
    });
    Object.keys(L.order || {}).forEach(cid => {
      const c = findEl(cid);
      if (!c) return;
      (L.order[cid] || []).forEach(id => { const el = findEl(id); if (el && el.parentElement !== c) c.appendChild(el); });
    });
    Object.keys(L.align || {}).forEach(id => {
      const el = findEl(id);
      if (el) el.setAttribute('data-align', L.align[id]);
    });
    document.dispatchEvent(new CustomEvent('site-ready', { detail: window.SITE }));
  }

  function load() {
    fetch('site.json?t=' + Date.now(), { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(cfg => { if (cfg) apply(cfg); })
      .catch(() => {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
  window.__siteApply = apply;
})();
