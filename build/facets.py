#!/usr/bin/env python3
# يبني data/facets.json: قاموس توسيع البحث (تخصصات + جامعات) لكل العائلات.
import json, re

STOP = set('في من على عن الي الى مع هذا هذه ذلك التي الذي ان انه أو او ثم قد كان كانت بين عند كل بعد قبل كما منذ حتي حتى اذا لم لن هل ما لا هو هي هم هن غير حول خلال ضمن عبر وفق حسب'.split())
def norm(s):
    if not s: return ''
    t = re.sub(r'[\u064B-\u0652\u0670\u0640]', '', str(s))
    t = re.sub(r'[أإآٱ]', 'ا', t).replace('ة','ه').replace('ى','ي').replace('ئ','ي').replace('ؤ','و')
    return t.lower()
def tokenize(s):
    return [w for w in re.split(r'[^\w\u0600-\u06FF]+', norm(s)) if len(w) >= 2 and w not in STOP]

FIELDS = [
 ("الجغرافيا", ["جغرافي","جغرافيا"], ["geograph","geospatial","gis","cartograph"]),
 ("التاريخ", ["تاريخ"], ["history","historic","historical"]),
 ("الفيزياء", ["فيزياء","فيزيائي"], ["physics","physical"]),
 ("الكيمياء", ["كيمياء","كيميائي"], ["chemistry","chemical"]),
 ("الرياضيات", ["رياضيات","رياضي"], ["mathematic","math"]),
 ("الأحياء", ["أحياء","حيوي","بيولوجي"], ["biology","biological"]),
 ("الطب", ["طبي","طب"], ["medic","clinical","health"]),
 ("الهندسة", ["هندسي","هندسة"], ["engineering","engineer"]),
 ("الحاسوب", ["حاسوب","حاسب","حوسبة"], ["computer","computing","informatics","software"]),
 ("القانون", ["قانون"], ["law","legal","juridic"]),
 ("الاقتصاد", ["اقتصاد"], ["econom","economic"]),
 ("الإدارة", ["إداري","إدارة"], ["management","administration","business"]),
 ("التربية والتعليم", ["تربوي","تعليم"], ["education","educational","pedagog","learning"]),
 ("علم النفس", ["نفسي","نفسية"], ["psycholog"]),
 ("علم الاجتماع", ["اجتماعي"], ["social","sociolog"]),
 ("اللغات واللسانيات", ["لغوي","لساني"], ["linguistic","language","philolog"]),
 ("الأدب", ["أدبي","أدب"], ["literature","literary"]),
 ("الشريعة والدراسات الإسلامية", ["شريعة","فقهي","إسلامي"], ["islamic","fiqh","sharia","quran"]),
 ("الزراعة", ["زراعي","زراعة"], ["agricultur","agronom","crop"]),
 ("البيئة", ["بيئي","بيئة"], ["environment","ecolog","climate"]),
 ("الطاقة", ["طاقة"], ["energy","renewable","solar"]),
 ("الاتصالات", ["اتصالات","اتصال"], ["telecommunication","communicat","network"]),
 ("الإلكترونيات", ["إلكتروني","إلكترون"], ["electronic","circuit","semiconductor"]),
 ("المحاسبة", ["محاسبي","محاسبة"], ["accounting","audit"]),
 ("التمويل والمالية", ["تمويل","مالي"], ["finance","financial","banking"]),
 ("الإحصاء", ["إحصائي","إحصاء"], ["statistic"]),
 ("الفنون والتصميم", ["فني","تصميم"], ["art","design","visual"]),
 ("التربية الرياضية", ["رياضي","بدني"], ["sport","athletic","physical education"]),
 ("الإعلام والصحافة", ["إعلامي","صحافة"], ["media","journalism","press"]),
 ("الآثار والحضارة", ["أثري","آثار"], ["archaeolog","heritage","antiquit"]),
]

UNI_STOP = {"جامعة","كلية","معهد","الجامعة","الكليات","university","college","institute"}

def main():
    man = json.load(open('search/manifest.json', encoding='utf-8'))
    fields = [{"label": l, "ar": [norm(x) for x in ar], "en": [norm(x) for x in en]} for l, ar, en in FIELDS]
    unis = []
    for row in man.get('unis') or []:
        name = row[0]; count = row[1]; url = row[2]
        toks = [t for t in tokenize(name) if t not in UNI_STOP and len(t) >= 3]
        if not toks:
            continue
        unis.append({"name": name, "count": count, "url": url, "terms": toks})
    topics = [{"name": t["name"], "slug": t.get("slug", ""), "terms": [t2 for t2 in tokenize(t["name"]) if t2 not in UNI_STOP]} for t in man.get('topics') or []]
    out = {"generated": "2026-12-14", "fields": fields, "unis": unis, "topics": topics}
    json.dump(out, open('data/facets.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('fields', len(fields), 'unis', len(unis), 'topics', len(topics))

main()
