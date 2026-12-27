// service worker بسيط: بيمرّر كل الطلبات زي ما هي من غير كاش،
// وجوده هو اللي بيخلي الموقع قابل للتثبيت كتطبيق على الموبايل.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () { /* pass-through */ });
