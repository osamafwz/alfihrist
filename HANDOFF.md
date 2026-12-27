# تسليم الفهرست (Al-Fihrist) — دليل تشغيل للوكيل الجاي

الموقع: https://osamafwz.github.io/alfihrist — الريبو: https://github.com/osamafwz/alfihrist (branch `main`)
شعار الموقع: «الفهرست: مفتاح الرسالة». عربي RTL، ثابت على GitHub Pages (مفيش سيرفر).

## ١) حالة اللحظة اللي اتكتب فيها الملف

- الحي: **161,109 سجل / 249 جامعة** (كوميت `0d3cd9739d` للنشرة، وبعده `6287a571b6` و`623c3d7942` لإصلاحات الموبايل).
- **في القاعدة ومش منشور:** KAUST ماجستير دفعة ٤ — ٣٨٠ سجل (totalAfter **161,489**). لازم dedupe → build → sim → push.
- نقطة الرجوع: tag **`pre-articles`** = `73c07243cc8e1440a8183e879d845390610a6e33` (الحالة قبل نشرة المقالات).

## ٢) أوامر البناء والنشر بالترتيب

كلها من جذر الريبو (`/downloads/al-fihrist`):

```bash
# ١) دمج دفعة جديدة (batch.json من وكيل الحصاد)
node build/ingest.mjs --batch /downloads/BATCH.json --source <key> \
  --university "<اسم الجامعة>" --country "<الدولة>" [--no-verify] --no-build --concurrency 4
# --no-verify لما الملفات متأكد منها من المتصفح السحابي (KAUST/qspace). غير كده سيبها تتحقق.

# ٢) تنقية المكرر (مهم: مش اختياري)
python3 tools/dedupe6.py

# ٣) بناء الموقع (صفحات + فهرس بحث + shards)
node build/build.mjs

# ٤) المقالات المتشابهة (لازم بعد أي dedupe)
python3 tools/sim_inc2.py

# ٥) النشر
tools vault write-file --name "GitHub token (mazazeek deploy)" --key password \
  --return-channel app_chat --json     # بيرجّع path لملف مؤقت فيه التوكن
bash tools/do_push.sh                  # بيعمل git push بالتوكن ويمسح الملف المؤقت بعدها

# ٦) تأكيد الحي (مهم: cache-buster)
curl -s "https://osamafwz.github.io/alfihrist/data/stats.json?cb=$(date +%s%N)"
# GitHub Pages بياخد ٢–٥ دقايق بعد الدفع. لحد ما `total` يساوي العدد الجديد، متقولش نُشر.
```

السكربتات المهمة بقت محفوظة في `tools/` جوه الريبو: `dedupe6.py`، `sim_inc2.py`، `reader.py`، `do_push.sh`، `old_check.py`، `gate.py`. لو رجعت لـ`/tmp` بعد restart، انسخها من `tools/`.

## ٣) التوكن

- الاسم في الـvault: **GitHub token (mazazeek deploy)** (fine-grained، صلاحية Contents RW). المستخدم أنشأه بنفسه.
- `tools vault write-file --name "GitHub token (mazazeek deploy)" --key password --return-channel app_chat --json`
  بيرجّع `/home/sandbox/.vault/github-token-mazazeek-deploy-953122/password`.
- `tools/do_push.sh` بيقرا الملف ده، يعمل push، وبعدين يمسحه. **لازم تعمل write-file قبل كل push** (الملف بيتمسح بعد كل استخدام).
- دفع التاجات محتاج نفس التوكن صريح:
  `git push "https://x-access-token:$(cat <token-file>)@github.com/osamafwz/alfihrist.git" refs/tags/<tag>`

## ٤) بنية الداتا

| المسار | إيه ده |
|---|---|
| `data/theses.json.gz` | القاعدة كلها: `{"meta":{...},"records":[...]}` (~57MB مضغوط، ~1.7GB مفتوح — **كل خطوة لازم تكون streaming**، الرام ~2GB) |
| `data/ingest-state.json` | سجل الدفعات المدخلة |
| `data/removed-duplicates.json` | اللي اتشال في التنقية |
| `data/dead-links.json` | `{"ids":[...]}` سجلات زراير PDF بتاعتها مقفولة |
| `data/down-sources.json` | مصادر مقفولة بالكامل (دلوقتي: `sustech`, `bejaia`) — بيتقري وقت التشغيل، رجوع مصدر = مسح سطره |
| `data/stats.json` | الأرقام اللي الصفحات بتقراها (total/universities/...) |
| `data/rec/<0..255>.json` | بطاقات السجلات للعرض السريع |
| `data/abs/<shard>.json` | الملخصات (lazy، مش في فهرس البحث) |
| `data/sim/<shard>.json.gz` | المقالات/الرسائل المتشابهة |
| `data/index/*.json` | فهرس البحث المقسّم |

## ٥) بنية الصفحات

`index.html` (الرئيسية: صندوقين بحث) · `theses.html` (بحث الرسائل) · `articles.html` + `article.html` + `articles-data.js` (قسم المقالات، ٥٩٩ مقالة من بنك المعرفة) · `magazines.html` (٣٥٩ مجلة بأعدادها) · `topics.html` + `topics-articles.html` (تابين التخصصات) · `universities.html` · `thesis.html` (صفحة الرسالة) · `about/contact/404`.
`experiments/` = موك-أبس للعرض بس (home, articles, structure) — **مش جزء من الموقع الأساسي، متلمسهاش في البناء**.
تعديل الناف بار لازم يتم في مكانين: `build/build.mjs` (ثابت `NAV`) + الصفحات الـstatic.

## ٦) قواعد لازم تتحفظ

1. **بوابة التحقق**: كل سجل جديد لازم يتحقق بطلب حقيقي و`Content-Type: application/pdf` قبل الدمج، **إلا** لو الملفات متأكد منها من المتصفح السحابي (KAUST/qspace — شبكتنا محجوبة بـIncapsula).
2. **بعد النشر**: فحص حي لعيّنة ≥٢٠ سجل (تأكد إن السجل موجود في `data/rec/<hash%256>.json` الحي) + العدد الحي من `stats.json`.
3. **403/429 = محجوب مش ميت**. ممنوع قفل زرار PDF لمصدر على أساس فحص واحد من شبكتنا — لازم دليلين، واحد منهم متصفح سحابي أو شبكة تانية.
4. **فلترة الميت في `old`**: `status=0` (فشل شبكة) أو `200-HTML` **مش دليل موت**. اللي يتقفل بس 404/410/500.
5. **مفيش أرقام مستهدفة على الموقع** (مثلاً «المستهدف ٥١٣ ألف مقالة» ممنوعة للزوار). الأرقام الحقيقية بس.
6. **التصميم مثبّت** بقرار المولى: الألوان والخطوط والهيدر زي ما هي. أي إضافة UI لازم موافقة.
7. **مجاني فقط**: ممنوع أي خدمة بفلوس. ممنوع تواصل مع مؤسسات من غير موافقة المولى.
8. التقارير للوالد: عربي، أرقام أولاً، جداول، بدون حشو، وبدون حسابات تباين.

## ٧) تحقق المقاسات (مطلوب من المولى)

المقاسات: ٣٦٠ · ٣٩٠ · ٤١٤ · ٧٦٨ · ١٠٢٤ · ١٢٨٠ · ١٤٤٠.
الطريقة اللي استُخدمت: `cloud_browser execute-js` بيحقن iframes بالعرض المطلوب على صفحة من نفس الأصل، وبعدين يقيس `documentElement.scrollWidth == clientWidth` لكل صفحة.

حالة آخر قياس (قبل إصلاح `623c3d7942`):
- الرئيسية، الرسائل، المجلات، التخصصات، تخصصات المقالات: **نضيفة** على ٣٦٠/٣٩٠/٤١٤ و٧٦٨+.
- `articles.html` و`article.html`: كان فيهم تجاوز أفقي (٤٦٧ مقابل ٣٤٥) — اتعملهم إصلاح CSS واتدفع، **لسه محتاج إعادة قياس بعد ما Pages ينشر**.

## ٨) مفتوح / محتاج انتباه

- **دفعة KAUST ماجستير ٤ (٣٨٠)** في القاعدة ومش منشورة (totalAfter 161,489).
- إعادة قياس صفحتي المقالات على الموبايل بعد `623c3d7942` + سكرين شوت ٣٦٠/٧٦٨/١٤٤٠ من الحي.
- **اختبار الرجوع** لسه ما اتعملش: `git worktree add /tmp/rb pre-articles` وافتح الصفحات القديمة محليًا، واتأكد إن الرجوع بيمشي فعلاً.
- فحص روابط `old` شغال سجل كل ثانية (١١,٦٥٧ سجل): آخر حالة ٤٬٠٧٧ متفحص، ٣٬٩٤٥ حي، ١ ميت مؤكد (اتقفل)، ٤١ HTML بدل PDF و٩٠ فشل شبكة (متقفلوش). السكربت `tools/old_check.py` بيكتب `/tmp/old_links.jsonl`.
- `ghardaia`: شهادة TLS مكسورة عندنا — متدمجش لحد ما تتصلح.
- مصادر محتاجة تأكيد من متصفح سحابي: `qspace` (٤/٥ HTML).
- قسم المقالات لما يكبر (٥١٣ ألف سجل): الخطة في `experiments/articles.html` (فهرس مقسّم + بطاقات + ملخصات lazy). القرار: نكمل على نفس المستودع لحد ٦٠٠ ميجا.
