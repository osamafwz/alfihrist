// copy-to-clipboard for citation blocks
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-copy]');
  if (!b) return;
  var src = document.getElementById(b.getAttribute('data-copy'));
  if (!src) return;
  var text = src.innerText.trim();
  var done = function () {
    var old = b.textContent;
    b.textContent = 'تم النسخ';
    setTimeout(function () { b.textContent = old; }, 1600);
  };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done, function(){});
  } else {
    var ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (err) {}
    document.body.removeChild(ta);
  }
});

// header share button: native sheet on mobile, copy + confirm on desktop
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-share]');
  if (!b) return;
  var url = location.href, title = document.title;
  var mobile = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent) ||
    (window.matchMedia && window.matchMedia('(max-width: 820px)').matches);
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'share-toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 2200);
  }
  function copy() {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(function () { toast('تم نسخ اللينك'); }, fallback);
    } else { fallback(); }
  }
  function fallback() {
    var ta = document.createElement('textarea');
    ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (err) {}
    document.body.removeChild(ta);
    toast(ok ? 'تم نسخ اللينك' : 'اللينك: ' + url);
  }
  if (mobile && navigator.share) {
    navigator.share({ title: title, url: url }).catch(function () {});
    return;
  }
  copy();
});

// height of the sticky header, used to pin the hero right below it at every breakpoint
(function () {
  var topbar = document.querySelector('.topbar') || document.querySelector('.hdr');
  if (!topbar) return;
  function sync() {
    var h = topbar;
    if (!h) return;
    var px = Math.round(h.getBoundingClientRect().height * 10) / 10;
    if (px > 0) document.documentElement.style.setProperty('--header-h', px + 'px');
  }
  sync();
  document.addEventListener('DOMContentLoaded', sync);
  window.addEventListener('load', sync);
  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', sync);
  if (window.ResizeObserver) new ResizeObserver(sync).observe(topbar);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(sync);
})();
// site.json: بنحمّل site.js من هنا عشان كل الصفحات تاخده من غير بناء
(function () {
  if (document.querySelector('script[data-fh-site]')) return;
  const s = document.createElement('script');
  const me = document.currentScript && document.currentScript.src || '';
  const v = (me.split('?v=')[1] || '').split('&')[0];
  s.src = 'assets/js/site.js' + (v ? '?v=' + v : '');
  s.defer = true;
  s.setAttribute('data-fh-site', '1');
  document.head.appendChild(s);
})();

// «البحث المخصص» داخل الأقسام فقط (مش في الرئيسية)
(function () {
  if (!/\/(books|articles|theses|patents)\.html$/.test(location.pathname)) return;
  var me = document.currentScript && document.currentScript.src || '';
  var v = (me.split('?v=')[1] || '').split('&')[0];
  var s = document.createElement('script');
  s.src = new URL('custom-search.js' + (v ? '?v=' + v : ''), me || location.href).href;
  s.defer = true;
  document.head.appendChild(s);
})();

/* ---------- PWA: تثبيت التطبيق (زر موبايل بس، في صف اللوجو على الشمال) ---------- */
(function () {
  var ROOT = location.pathname.replace(/[^/]*$/, '');
  try {
    if (!document.querySelector('link[rel="manifest"]')) {
      var l = document.createElement('link');
      l.rel = 'manifest'; l.href = ROOT + 'manifest.json';
      document.head.appendChild(l);
    }
  } catch (e) {}
  try {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register(ROOT + 'sw.js', { scope: ROOT }).catch(function () {});
  } catch (e) {}
  var deferred = null, btn = null;
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  function isMobile() { return !!(window.matchMedia && matchMedia('(max-width:720px)').matches); }
  function ensureBtn() {
    if (btn) return btn;
    var hin = document.querySelector('.hdr .hin');
    if (!hin) return null;
    var st = document.createElement('style');
    st.textContent = '.pwa-install{display:none;align-items:center;gap:6px;margin-inline-start:auto;order:99;padding:8px 12px;border-radius:999px;border:1px solid rgba(23,57,45,.18);background:#17392D;color:#F5E8C8;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;line-height:1}' +
      '@media(max-width:720px){.pwa-install.on{display:inline-flex}}' +
      '.pwa-install svg{width:14px;height:14px;flex:none}';
    document.head.appendChild(st);
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pwa-install';
    btn.setAttribute('aria-label', 'حمّل التطبيق');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg><span>حمّل التطبيق</span>';
    btn.addEventListener('click', function () {
      if (!deferred) return;
      deferred.prompt();
      deferred.userChoice.then(function () { deferred = null; btn.classList.remove('on'); });
    });
    hin.appendChild(btn);
    return btn;
  }
  function sync() { if (btn && deferred && !standalone) btn.classList.toggle('on', isMobile()); }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    if (standalone) return;
    if (ensureBtn() && isMobile()) btn.classList.add('on');
  });
  window.addEventListener('appinstalled', function () { deferred = null; if (btn) btn.classList.remove('on'); });
  window.addEventListener('resize', sync);
})();
