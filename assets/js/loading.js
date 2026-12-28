// هيكل عظمي للبحث — أمر المولى: يظهر فورًا تحت السيرش بار مع سطر «انتظر، جاري البحث في <العدد> سجل»،
// ويختفي في نفس لحظة ظهور النتائج أو «لا توجد نتائج» أو الخطأ. مفيش تأخير ومفيش مدة حدّية.
(function () {
  var el = null, line = null, total = null, totalReq = null, held = false;
  var SK_CARDS = 5;

  function num(n) { return Number(n || 0).toLocaleString('en-US'); }

  // العدد الإجمالي الحيّ للموقع — من نفس مصدر أرقام الموقع، مش رقم مكتوب في الكود.
  function domTotal() {
    var n = document.querySelector('.sc-total .n');
    var v = n ? Number(String(n.textContent || '').replace(/[^0-9]/g, '')) : 0;
    return v > 0 ? v : 0;
  }
  function fetchTotal() {
    if (total !== null && total > 0) return Promise.resolve(total);
    var dt = domTotal();
    if (dt > 0) { total = dt; return Promise.resolve(total); }
    if (totalReq) return totalReq;
    totalReq = fetch('data/grand_total.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { total = d && d.total ? Number(d.total) : domTotal(); return total; })
      .catch(function () { total = domTotal(); return total; });
    return totalReq;
  }

  function bar(on) {
    var b = document.getElementById('loadbar');
    if (b) b.classList.toggle('on', !!on);
  }

  function skeleton() {
    var one = '<div class="sk-card"><div class="sk-line w40"></div><div class="sk-line w80"></div><div class="sk-line w60"></div><div class="sk-line w25"></div></div>';
    var out = '';
    for (var i = 0; i < SK_CARDS; i++) out += one;
    return out;
  }

  function paint() {
    if (!el) return;
    var t = total && total > 0 ? num(total) : '';
    var txt = t ? ('انتظر .. جاري البحث في ' + t + ' سجل') : 'انتظر .. جاري البحث';
    el.innerHTML = '<div class="fh-sk"><div class="fh-sk-line">' + txt + '</div>' + skeleton() + '</div>';
    line = el.querySelector('.fh-sk-line');
  }

  // بعض الصفحات (الرئيسية) فيها حاوية النتايج مخفية لحد ما النتايج تجهز، فالرسم فيها ما بيتشافش.
  // في الحالة دي بنحط الهيكل في حاوية ظاهرة تحت السيرش بار مباشرة — نفس الماركب بتاع الهيكل.
  function visibleHost() {
    var h = document.getElementById('fh-sk-host');
    if (h) return h;
    var wrap = document.getElementById('search-results-wrap');
    if (!wrap) return null;
    h = document.createElement('div');
    h.id = 'fh-sk-host';
    wrap.insertBefore(h, wrap.firstChild);
    return h;
  }

  function begin(listEl) {
    el = listEl || el;
    if (!el) return;
    var host = el;
    try {
      if (document.body.classList.contains('home') || (el.closest && el.closest('[hidden]'))) {
        var vh = visibleHost();
        if (vh) host = vh;
      }
    } catch (e) {}
    el = host;
    el.setAttribute('aria-busy', 'true');
    bar(true);
    if (total === null) {
      paint();                       // هيكل فورًا بالسطر بدون رقم لحد ما العدد يوصل
      fetchTotal().then(function () { if (el && el.getAttribute('aria-busy') === 'true') paint(); });
    } else {
      paint();
    }
  }

  var holdTimer = null;
  function hold() {
    held = true; document.body.classList.add('fh-gating');
    if (holdTimer) clearTimeout(holdTimer);
    // سقف مطلق للحجب: مهما علّق العدّ أو قسم، بعد ٢٥ ثانية يظهر ما وصل
    holdTimer = setTimeout(function () { if (held) release(); }, 15000);
  }
  function release() {
    held = false;
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    document.body.classList.remove('fh-gating');
    end();
  }
  function end() {
    if (held) return;
    bar(false);
    var host = document.getElementById('fh-sk-host');
    if (host) { host.innerHTML = ''; host.remove(); }
    if (!el) return;
    el.removeAttribute('aria-busy');
    var sk = el.querySelector('.fh-sk');
    if (sk) el.innerHTML = '';       // نشيل الهيكل بس — أي نتائج حقيقية بتترسم بعده
    line = null;
  }

  window.FHLOAD = { begin: begin, start: begin, end: end, hold: hold, release: release, held: function () { return held; }, total: fetchTotal };

  // ===== حراسة ضد نافذة النشر =====
  // أثناء إعادة بناء الصفحات، ملفات الـJS/البيانات بترجع 404 لحظيًا، فالصفحة تفضل
  // بهياكل تحميل فاضية أو «جاري البحث» للأبد. الحراسة دي بتكتشف ده وتقول للمستخدم بصراحة.
  function watchdog() {
    // ١) صفحة المجلات: صفوف فاضية بلا أي كارت بعد ١٥ ثانية
    var ml = document.getElementById('ml');
    if (ml) {
      setTimeout(function () {
        var filled = ml.querySelectorAll('.mag-row.card').length;
        var rc = document.getElementById('rescount');
        var said = rc && /تعذّر|تعذر/.test(rc.textContent || '');
        if (!filled && !said) {
          if (rc) rc.innerHTML = 'تعذّر تحميل قائمة المجلات دلوقتي (غالبًا أثناء تحديث الموقع) — '
            + '<a href="" onclick="location.reload();return false;">إعادة المحاولة</a>';
          ml.innerHTML = '';
          var mw = document.getElementById('magMoreWrap');
          if (mw) mw.style.display = 'none';
        }
      }, 15000);
    }
    // ٢) البحث: «جاري البحث» من غير أي نتيجة بعد ٤٥ ثانية
    setTimeout(function () {
      var barEl = document.getElementById('loadbar');
      var list = document.getElementById('res-list');
      if (!barEl || !barEl.classList.contains('on')) return;
      if (list && list.querySelector('.card') && !held) return;
      var rc2 = document.getElementById('res-count');
      if (rc2) rc2.innerHTML = 'تعذّر إكمال البحث دلوقتي (غالبًا أثناء تحديث الموقع) — '
        + '<a href="" onclick="location.reload();return false;">إعادة المحاولة</a>';
      if (list) list.innerHTML = '';
      if (window.FHLOAD) window.FHLOAD.release(); else barEl.classList.remove('on');
    }, 180000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchdog);
  else watchdog();

})();
