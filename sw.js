// مفتاح إطفاء: العامل ده بيقتل نفسه. بيمسح كل الكاشات، بيلغي تسجيل نفسه، ومفيش fetch handler.
// السبب: نسخة قديمة كانت بتخدم صفحات/سكربتات قديمة من الكاش، فبعض الزوار شافوا صفحات فاضية.
const CLEAR = true;
self.addEventListener('install', e => {
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try {
      const ks = await caches.keys();
      await Promise.all(ks.map(k => caches.delete(k)));
    } catch (err) {}
    try { await self.registration.unregister(); } catch (err) {}
    try { await self.clients.claim(); } catch (err) {}
  })());
});
