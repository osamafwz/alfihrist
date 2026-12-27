// زر التحميل الموحّد في الموقع كله — نفس مكوّن صفحة الرسالة (btn bp + «حمّل PDF» + سهم التحميل)
(function () {
  var ARROW = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 19h16"/></svg>';
  window.FHDL = function (href, label, opts) {
    opts = opts || {};
    var attrs = '';
    if (href) attrs += ' href="' + String(href).replace(/"/g, '&quot;') + '"';
    if (opts.download) attrs += ' download';
    if (opts.newTab !== false) attrs += ' target="_blank" rel="noopener"';
    return '<a class="btn bp"' + attrs + '>' + (label || 'حمّل PDF') + ' ' + ARROW + '</a>';
  };
})();
