#!/usr/bin/env bash
# بعد كل build: اضغط ملفات البيانات اللي المتصفح بيحمّلها (المتصفح بيفكها بـ DecompressionStream).
set -e
cd "$(dirname "$0")/.."
# حماية: ملفات .json اللي محتواها مضغوط أصلًا تتحوّل لـ.json.gz بدل ما تتضغط تاني (ضغط مزدوج = المتصفح ما يقدرش يفكها)
find data/art/meta data/art/ix data/art/abs data/art/f data/abs data/rec data/sim \
     data/isced data/books/work data/books/meta data/books/ix data/patents/meta data/patents/ix search/idx search/docs \
     -type f -name '*.json' -print0 2>/dev/null | while IFS= read -r -d '' f; do
  if [ "$(head -c 2 "$f" | od -An -tx1 | tr -d ' \n')" = "1f8b" ]; then mv -f "$f" "$f.gz"; fi
done
find data/art/meta data/art/ix data/art/abs data/art/f data/abs data/rec data/sim \
     data/picks.json data/isced data/books/work data/books/meta data/books/ix data/patents/meta data/patents/ix search/idx search/docs \
     -type f -name '*.json' ! -name 'manifest.json' -print0 2>/dev/null \
  | xargs -0 -r -P 4 -n 50 gzip -6 -f
[ -f data/books/idmap.json ] && gzip -6 -f data/books/idmap.json
[ -f data/patents/idmap.json ] && gzip -6 -f data/patents/idmap.json
python3 build/stamp-assets.py
python3 build/stamp-mag-jsonld.py
python3 build/stamp-beacon.py

# كتب: خريطة المعرّفات لازم تتولد من الشرائح نفسها في كل بناء، وإلا صفحة السجل تفتح كتاب غلط
if [ -d data/books/meta ]; then
  python3 build/books/idmap.py
  gzip -6 -f data/books/idmap.json 2>/dev/null || true
  python3 build/books/split-idmap.py
fi

# أرقام الجامعات من stats.json + فحص يرفض أي رقم مخالف
# فحص تغطية الكروت: كل معرّف في idx لازم يكون له كارت
python3 build/check-cards-coverage.py || echo "FAIL: فجوة بين idx والكروت"
# شظايا الكلمات الشائعة: أي جزء _ov مذكور وناقص = العدّادات بترجع للسقف ٢٠٠ على الموقع
node build/check-ov-parts.mjs
python3 build/fix-uni-numbers.py
python3 build/check-uni-numbers.py
# مصدر واحد للأرقام: مزامنة كل المعروض من stats.json ثم بوابة تفشل النشر عند أي فرق
python3 build/sync-stats.py
python3 build/check-stats.py
python3 build/inject-rec-link.py
# مزامنة مانيفست البحث مع المنشور على موقع البيانات (العميل بيقرا من هناك)
python3 build/sync-main-manifest.py
# فحص: مانيفست البحث في الريبو الرئيسي لازم يطابق المنشور
python3 build/check-main-manifest.py || echo "WARN: search/manifest.json في الريبو الرئيسي مش مطابق للمنشور"

# صفحات السجلات الثابتة (جوجل) - لازم قبل sitemap
node build/records-static.mjs
python3 build/static-rec-links.py
node build/sitemap.mjs
echo "postbuild: data compressed"
