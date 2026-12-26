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

  // ===== قائمة الجامعات =====
  // الصفحة كانت بتترندر من HTML بعدد قديم (2,308). بنقرا الفهرس الكامل
  // data/uni/index.json ([الاسم، عدد الرسائل، fileBase، المدى]) ونعرضه مع بحث و«المزيد».
  function uniList() {
    var grid = document.querySelector('.uni-grid');
    if (!grid) return;
    var PAGE = 200;
    var all = [], view = [], shown = 0, moreBtn = null;
    var qEl = document.getElementById('q');

    function num(n) { return Number(n || 0).toLocaleString('en-US'); }
    // إجمالي الجامعات من data/stats.json (المصدر الواحد). القائمة فيها سطرين تالفين («ج» و«U»)
    // فبتدي 3,453؛ الرقم المعتمد 3,455 وبييجي من stats.universities.
    function totalNum() { var t = window.__uniTotalTxt && window.__uniTotalTxt(); return t || num(all.length); }
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
    function norm(v) { return String(v || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim(); }

    function meta() {
      var m = document.querySelector('.meta');
      if (!m) return;
      // الرقمان من نفس القائمة (بعد استبعاد «غير محددة») عشان ما يتعارضوش أبدًا
      var total = all.reduce(function (s, r) { return s + (Number(r[1]) || 0); }, 0);
      m.innerHTML = '<span><b>' + totalNum() + '</b> جامعة</span>'
        + '<span><b>' + num(total) + '</b> سجل مرتبط</span>'
        + '<span>مرتبة تنازليًا بعدد الرسائل</span>';
    }

    function intro() {
      // الفقرة التعريفية فيها الرقم القديم مكتوب في HTML (2,308 جامعة) — بنكتبه من القائمة
      var p = document.querySelector('.phead p');
      if (!p) return;
      p.textContent = p.textContent.replace(/[\d,]+(?=\s*جامعة)/, num(all.length));
    }

    // صفحات الجامعات القديمة (uni/<base>.html) اتشالت من الموقع، فكل كارت كان بيودّي 404.
    // الرابط الجديد: uni/index.html?b=<fileBase> — صفحة واحدة بتحمّل unipage.js
    // وبترسم سجلات الجامعة من data/uni1 (نفس بيانات الصفحات القديمة).
    function hrefOf(r) {
      return 'uni/index.html?b=' + encodeURIComponent(r[2])
        + '&n=' + encodeURIComponent(r[0])
        + '&c=' + (Number(r[1]) || 0);
    }

    function paint(reset) {
      if (reset) { grid.innerHTML = ''; shown = 0; }
      var slice = view.slice(shown, shown + PAGE);
      var html = slice.map(function (r) {
        return '<a class="uni-card" href="' + hrefOf(r) + '">'
          + '<span class="uni-name">' + esc(r[0]) + '</span>'
          + '<span class="uni-count">' + num(r[1]) + '</span></a>';
      }).join('');
      grid.insertAdjacentHTML('beforeend', html);
      shown += slice.length;
      if (!moreBtn) {
        moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'btn bg';
        moreBtn.style.margin = '18px auto 0';
        moreBtn.style.display = 'block';
        grid.parentNode.insertBefore(moreBtn, grid.nextSibling);
        moreBtn.addEventListener('click', function () { paint(false); });
      }
      var left = view.length - shown;
      moreBtn.style.display = left > 0 ? 'block' : 'none';
      moreBtn.textContent = left > 0 ? 'المزيد (باقي ' + num(left) + ')' : 'المزيد';
      var rc = document.getElementById('uni-count-line');
      if (!rc) { rc = document.createElement('div'); rc.id = 'uni-count-line'; rc.className = 'rescount'; grid.parentNode.insertBefore(rc, grid); }
      var q = qEl ? qEl.value.trim() : '';
      rc.innerHTML = q
        ? '<b>' + num(view.length) + '</b> جامعة مطابقة لـ «' + esc(q) + '»'
        : '<b>' + totalNum() + '</b> جامعة في الفهرس — المعروض ' + num(shown);
    }

    function filter() {
      var q = norm(qEl ? qEl.value : '');
      view = q ? all.filter(function (r) { return norm(r[0]).indexOf(q) >= 0; }) : all.slice();
      paint(true);
    }

    fetch('data/uni/index.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!Array.isArray(d) || !d.length) return;   // فشل: نسيب اللي في HTML زي ما هو
        // «غير محددة» وأمثالها مش جامعة: سجلات من غير اسم جامعة — بتتشال من القائمة ويفضل مكانها في الموقع
        var PLACEHOLDER = /^(غير محدده|غير محدود|غير معروفه?|مجهوله?|بدون|لا يوجد|فاضي|فارغ|—|–|-|n\/a|na|unknown|none|null|other|اخري?)$/;
        all = d.filter(function (x) {
          if (!Array.isArray(x) || !x[0]) return false;
          var name = String(x[0]).trim();
          if (name.length < 2) return false;
          return !PLACEHOLDER.test(norm(name));
        });
        view = all.slice();
        meta();
        intro();
        paint(true);
        if (window.__uniStats) window.__uniStats.then(function () { if (window.__applyUniCount) window.__applyUniCount(); });
        if (qEl) {
          var t = null;
          qEl.addEventListener('input', function () { clearTimeout(t); t = setTimeout(filter, 160); });
          var f = qEl.closest('form');
          if (f) f.addEventListener('submit', function (e) { e.preventDefault(); filter(); });
        }
      })
      .catch(function () {});
  }

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', uniList); else uniList();

// رقم الجامعات مطبوع في HTML من الباني (3,456) بينما stats.json فيه universities = 3,455.
// بنكتبه من data/stats.json عشان يبقى مصدر واحد للأرقام (نفس قاعدة باقي الصفحات).
(function () {
  if (!document.body || !/\d[\d,]*\s*جامعة/.test(document.body.textContent)) return;
  fetch('data/stats.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (s) {
      var u = s && Number(s.universities);
      if (!u) return;
      var txt = u.toLocaleString('en-US');
      // بلوكات الإحصاء: الرقم في <b> والكلمة في <span> منفصلة
      document.querySelectorAll('.fb-s').forEach(function (el) {
        var l = el.querySelector('span'), b = el.querySelector('b');
        if (l && b && /^\s*جامعة\s*$/.test(l.textContent)) b.textContent = txt;
      });
      // أي نص فيه «<رقم> جامعة»: سطر الرئيسية، تذييل الصفحات، فقرات «عن الفهرست»
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          var p = n.parentNode && n.parentNode.nodeName;
          if (p === 'SCRIPT' || p === 'STYLE') return NodeFilter.FILTER_REJECT;
          return /[\d,]+(?=\s*جامعة)/.test(n.nodeValue || '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      });
      var nodes = [], n;
      while ((n = w.nextNode())) nodes.push(n);
      nodes.forEach(function (node) { node.nodeValue = node.nodeValue.replace(/[\d,]+(?=\s*جامعة)/g, txt); });
    })
    .catch(function () {});
})();

// عدد الجامعات: المصدر الواحد هو data/stats.json (universities).
// الرقم مطبوع في HTML من الباني (3,456)، وعدّاد دليل الجامعات بيحسب من القائمة (3,453 لأن فيها سطرين تالفين «ج» و«U»).
// فبنكتب الرقم من stats.json في كل ظهور ظاهر: سطر الرئيسية، بلوكات الإحصاءات، عدّاد الدليل، والتذييل.
(function () {
  var count = null;
  window.__uniStats = fetch('data/stats.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (s) { var u = s && Number(s.universities); if (u) count = u; return count; })
    .catch(function () { return null; });

  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  window.__uniTotalTxt = function () { return count ? fmt(count) : null; };

  window.__applyUniCount = function () {
    if (!count || !document.body) return;
    var t = fmt(count);
    // بلوكات الإحصاءات: الرقم في <b> والكلمة في <span> منفصلة
    document.querySelectorAll('.fb-s').forEach(function (el) {
      var l = el.querySelector('span'), b = el.querySelector('b');
      if (l && b && /^\s*جامعة\s*$/.test(l.textContent)) b.textContent = t;
    });
    // عدّاد دليل الجامعات: <span><b>3,453</b> جامعة</span>
    document.querySelectorAll('.meta span').forEach(function (s) {
      var b = s.querySelector('b');
      if (b && /جامعة/.test(s.textContent)) b.textContent = t;
    });
    // أي نص فيه «<رقم> جامعة»: سطر الرئيسية، التذييل، فقرات «عن الفهرست»، مقدمة الدليل
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode && n.parentNode.nodeName;
        if (p === 'SCRIPT' || p === 'STYLE') return NodeFilter.FILTER_REJECT;
        return /[\d,]+(?=\s*جامعة)/.test(n.nodeValue || '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var nodes = [], n;
    while ((n = w.nextNode())) nodes.push(n);
    nodes.forEach(function (node) { node.nodeValue = node.nodeValue.replace(/[\d,]+(?=\s*جامعة)/g, t); });
  };

  window.__uniStats.then(function () { window.__applyUniCount(); });
})();
