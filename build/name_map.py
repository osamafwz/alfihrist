#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""قاعدة v2: وحدة اسمها بيقول مجال صريح تبقى دليل، والكود من الاسم نفسه مش من تصويت الموديل.

يقرأ أقسام الرسائل وأسماء المجلات، يطابق الاسم على قاموس مصطلحات (عربي/إنجليزي/فرنسي)،
ويكتب build/name_dept.json و build/name_journal.json + تقرير تغطية لكل كود.
"""
import json, gzip, os, re, glob, unicodedata
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def rd(p):
    p = p[:-3] if p.endswith('.gz') else p
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    return json.load(open(p, encoding='utf-8'))


DIA = re.compile(r'[\u064B-\u0652\u0670\u0640]')


def norm(t):
    t = str(t or '').lower()
    t = unicodedata.normalize('NFKD', t)
    t = ''.join(ch for ch in t if not unicodedata.combining(ch))
    t = DIA.sub('', t)
    for a, b in (('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        t = t.replace(a, b)
    t = re.sub(r'[^\w\u0621-\u064A]+', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


# (الكود، المصطلحات) — الأخص أولًا. المصطلح يطابق بحدود الكلمة.
NAME_RULES = [
    ('0911', ['طب الاسنان', 'اسنان', 'dental', 'dentaire', 'odontologie', 'orthodont']),
    ('0912', ['طب بشري', 'طب و جراحه', 'جراحه', 'medicine', 'medical sciences', 'medecine', 'chirurgie', 'faculte de medecine', 'public health', 'صحة عامه']),
    ('0916', ['صيدله', 'صيدلاني', 'صيدلانيات', 'فارماسي', 'pharmacy', 'pharmaceutic', 'pharmacie', 'pharmacognosy', 'pharmacology']),
    ('0917', ['طب تقليدي', 'طب تكميلي', 'علاج طبيعي بديل', 'traditional medicine', 'complementary medicine']),
    ('0913', ['تمريض', 'قباله', 'nursing', 'midwifery', 'infirmier', 'sage femme']),
    ('0915', ['علاج طبيعي', 'تاهيل', 'وظيفي', 'physiotherapy', 'physical therapy', 'rehabilitation', 'reeducation']),
    ('0914', ['تقنيات طبيه', 'اشعه', 'تحاليل طبيه', 'مختبرات طبيه', 'medical laboratory', 'radiolog', 'medical technology', 'imagerie medicale']),
    ('0921', ['مسنين', 'اعاقه', 'gerontolog', 'elderly', 'disability']),
    ('0922', ['طفوله', 'رياض اطفال', 'early childhood', 'child care', 'رعايه الطفل']),
    ('0923', ['خدمه اجتماعيه', 'عمل اجتماعي', 'social work', 'social service']),
    ('0531', ['كيمياء', 'chemistry', 'chimie']),
    ('0532', ['جيولوجيا', 'علوم الارض', 'geology', 'earth science', 'geographie physique', 'geosciences']),
    ('0533', ['فيزياء', 'physics', 'physique']),
    ('0541', ['رياضيات', 'mathematics', 'mathematiques', 'maths']),
    ('0542', ['احصاء', 'statistics', 'statistique']),
    ('0512', ['كيمياء حيويه', 'biochemistry', 'biochimie']),
    ('0511', ['احياء', 'علوم بيولوجيه', 'biolog', 'biologie', 'life sciences', 'botany', 'zoology', 'microbiolog', 'entomolog']),
    ('0521', ['علوم بيئيه', 'بيئه', 'environment', 'ecolog']),
    ('0522', ['حياه بريه', 'wildlife', 'natural habitats']),
    ('0711', ['هندسه كيميائيه', 'chemical engineering', 'genie des procedes', 'genie chimique']),
    ('0712', ['حمايه البيئه', 'environmental engineering', 'genie de l environnement']),
    ('0713', ['كهرباء', 'قوى كهربائيه', 'electrical', 'electrique', 'power engineering', 'energetique']),
    ('0714', ['الكترونيات', 'اتمتت', 'electronics', 'automatique', 'automation', 'instrumentation', 'controle']),
    ('0715', ['ميكانيكا', 'ميكانيكيه', 'mechanic', 'mecanique', 'metallurg']),
    ('0716', ['سيارات', 'مركبات', 'سفن', 'طيران', 'automotive', 'aerospace', 'aeronautique', 'naval']),
    ('0721', ['تصنيع غذائي', 'علوم الاغذيه', 'food science', 'food technology', 'genie alimentaire']),
    ('0722', ['علوم المواد', 'مواد', 'materials science', 'genie des materiaux', 'polymer']),
    ('0723', ['نسيج', 'منسوجات', 'textile', 'genie textile']),
    ('0724', ['تعدين', 'مناجم', 'mining', 'mines']),
    ('0731', ['عماره', 'تخطيط عمراني', 'architecture', 'urbanism', 'urbanisme', 'decor']),
    ('0732', ['مدني', 'انشاءات', 'civil engineering', 'construction', 'genie civil', 'btp']),
    ('071', ['engineering', 'هندسه', 'engineering sciences']),
    ('0811', ['محاصيل', 'انتاج نباتي', 'انتاج حيواني', 'agronom', 'crop', 'plant production', 'animal production', 'sciences agronomiques']),
    ('0812', ['بستنه', 'horticulture', 'arboriculture']),
    ('0821', ['غابات', 'حراجه', 'forestry', 'foret', 'forest']),
    ('0831', ['اسماك', 'مصايد', 'استزراع سمكي', 'fisheries', 'aquaculture', 'halieutique']),
    ('0841', ['بيطري', 'veterinar', 'veterinaire']),
    ('0611', ['استخدام الحاسوب', 'computer literacy', 'informatique generale']),
    ('0612', ['شبكات', 'قواعد بيانات', 'network', 'database', 'reseaux', 'systemes d information', 'information systems']),
    ('0613', ['علوم الحاسب', 'حاسبات', 'برمجيات', 'computer science', 'software', 'informatique', 'artificial intelligence', 'data science']),
    ('0321', ['صحافه', 'اعلام', 'اتصال', 'journalism', 'media', 'communication', 'information et communication']),
    ('0322', ['مكتبات', 'ارشيف', 'information science', 'library', 'archivistique', 'bibliotheconomie']),
    ('0311', ['اقتصاد', 'economics', 'economie', 'economique']),
    ('0312', ['علوم سياسيه', 'سياسه', 'political science', 'sciences politiques']),
    ('0313', ['علم النفس', 'psycholog', 'psychologie']),
    ('0314', ['اجتماع', 'انثروبولوجيا', 'sociolog', 'anthropolog', 'sciences sociales', 'cultural studies']),
    ('0411', ['محاسبه', 'ضرائب', 'accounting', 'comptabilite', 'audit', 'fiscalite']),
    ('0412', ['ماليه', 'مصارف', 'تامين', 'finance', 'banking', 'assurance', 'banque']),
    ('0414', ['تسويق', 'marketing', 'commerce international']),
    ('0415', ['سكرتاريه', 'secretarial']),
    ('0416', ['تجزئه', 'بيع', 'retail', 'wholesale']),
    ('0417', ['مهارات العمل', 'employability']),
    ('1041', ['النقل البحري', 'النقل الجوي', 'السكك الحديدية', 'حركة المرور', 'شبكة الطرق', 'الميناء البحري', 'شحن بحري', 'transport geography', 'transportation research', 'transport policy', 'transport reviews']),
    ('1031', ['عسكري', 'عسكريه', 'حربيه', 'دفاع', 'military', 'defence', 'defense', 'strategic studies']),
    ('0413', ['اداره اعمال', 'اداره', 'تنظيم', 'management', 'gestion', 'business administration', 'sciences de gestion', 'sciences commerciales', 'leadership']),
    ('0421', ['قانون', 'حقوق', 'law', 'droit', 'juridique', 'sciences juridiques']),
    ('0111', ['تربيه', 'تعليم', 'مناهج', 'طرق تدريس', 'education', 'sciences de l education', 'pedagog', 'didactique', 'teacher']),
    ('0112', ['رياض اطفال معلمين', 'preschool teacher']),
    ('0114', ['اعداد المعلمين', 'teacher training']),
    ('0211', ['سمعي بصري', 'انتاج اعلامي', 'audiovisual', 'cinema', 'سينما']),
    ('0212', ['تصميم', 'ازياء', 'داخلي', 'design', 'fashion', 'stylisme']),
    ('0213', ['فنون جميله', 'فنون', 'fine arts', 'arts plastiques', 'peinture', 'graphique']),
    ('0214', ['حرف يدويه', 'crafts', 'artisanat']),
    ('0215', ['موسيقى', 'فنون ادائيه', 'music', 'musique', 'theatre', 'مسرح']),
    ('0221', ['دين', 'لاهوت', 'شريعه', 'فقه', 'اسلامي', 'قران', 'حديث', 'تفسير', 'religion', 'theolog', 'islamic', 'sharia', 'fiqh']),
    ('0222', ['تاريخ', 'اثار', 'حضاره', 'history', 'archaeolog', 'civilisation', 'patrimoine']),
    ('0223', ['فلسفه', 'اخلاق', 'منطق', 'philosoph', 'ethique', 'logic']),
    ('0231', ['اكتساب اللغه', 'language acquisition']),
    ('0232', ['ادب', 'لغه', 'لسانيات', 'literature', 'linguistic', 'langue', 'lettres', 'language', 'نحو', 'بلاغه']),
    ('1011', ['اقتصاد منزلي', 'home economics']),
    ('1012', ['تجميل', 'حلاقه', 'beauty', 'cosmetolog', 'coiffure']),
    ('1013', ['فندق', 'فنادق', 'مطعم', 'ضيافه', 'hotel', 'hospitality', 'restaurant', 'tourisme hotellerie']),
    ('1014', ['رياضه', 'تربيه رياضيه', 'sport', 'physical education', 'staps']),
    ('1015', ['سياحه', 'سفر', 'tourism', 'tourisme', 'voyage']),
    ('1021', ['صحه مجتمعيه', 'صحه بيئيه', 'environmental health', 'sanitation']),
    ('1022', ['سلامه مهنيه', 'صحة وسلامة', 'occupational health', 'hygiene et securite', 'securite industrielle']),
    ('1032', ['شرطه', 'امن', 'حمايه مدنيه', 'police', 'security', 'securite']),
    ('1041', ['النقل البحري', 'النقل الجوي', 'السكك الحديدية', 'حركة المرور', 'شبكة الطرق', 'الميناء البحري', 'شحن بحري', 'transport geography', 'transportation research', 'transport policy', 'transport reviews']),
    ('0031', ['مهارات شخصيه', 'personal skills']),
]


PLACES = ['port said', 'portsaid', 'al azhar', 'ain shams', 'king saud', 'king abdulaziz', 'benha',
          'tanta', 'zagazig', 'assiut', 'asyut', 'mansoura', 'menoufia', 'suez', 'aswan', 'sohag',
          'kafrelsheikh', 'damanhour', 'beni suef', 'fayoum', 'helwan', 'azhar', 'cairo', 'alexandria',
          'rabat', 'fes', 'marrakech', 'tlemcen', 'bejaia', 'sidi bel abbes', 'oran', 'constantine']
TECH = re.compile(r'technolog|circuit|signal|network|telecommunication|engineering|electronic|informatique|comput')
GEN = re.compile(r'^(sciences?|science|lettres|arts?|etudes|studies|general|recherche|research)$')
# مجالات عامة: وحدة اسمها كده بتغطي مجالات كتير، فمش دليل
GENERIC_FIELD = {'اداب', 'ادب عام', 'علوم', 'تجاره', 'حقوق', 'شريعه',
                 'arts', 'sciences', 'commerce', 'law', 'lettres', 'etudes', 'studies'}
MED = re.compile(r'(medecine|medicine|طب)')
PHARM = re.compile(r'(pharmac|صيدل)')


def strip_places(t):
    for _p in PLACES:
        t = re.sub(r'(?<!\w)' + re.escape(_p) + r'(?!\w)', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def match_name(name):
    """(code, keyword): الأخص أولًا بترتيب القواعد، ومفيش دليل لو الاسم متعدد المجالات."""
    t = strip_places(norm(name))
    if not t:
        return None, None
    if MED.search(t) and PHARM.search(t):
        return '0912', 'medicine+pharmacy'
    found = []
    for code, kws in NAME_RULES:
        for kw in kws:
            k = norm(kw)
            if not k or GEN.match(k):
                continue
            if not re.search(r'(?<!\w)(?:ال)?' + re.escape(k) + r'(?!\w)', t):
                continue
            if k == 'communication' and TECH.search(t):
                continue
            if k in GENERIC_FIELD:
                continue
            found.append((code, kw))
            break
    if not found:
        return None, None
    if len({c for c, _ in found}) > 2:
        return None, None
    return found[0]


def main():
    dept = Counter()
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/rec/*.json*'))):
        for rid, d in rd(f).items():
            dept[str(d[4]) if len(d) > 4 else ''] += 1
    jour = Counter()
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/art/meta/*.json*'))):
        for r in rd(f):
            jour[str(r[3] if len(r) > 3 else '')] += 1

    ML = rd(os.path.join(ROOT, 'data/isced/ml_out.json')) or {}
    dist = defaultdict(Counter)
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/rec/*.json*'))):
        for rid, d in rd(f).items():
            e = ML.get('t' + str(rid))
            if e and e[0]:
                dist[('dept', str(d[4]) if len(d) > 4 else '')][e[0]] += 1
    for f in sorted(set(x[:-3] if x.endswith('.gz') else x for x in glob.glob(ROOT + '/data/art/meta/*.json*'))):
        for r in rd(f):
            e = ML.get('a' + str(r[0]))
            if e and e[0]:
                dist[('journal', str(r[3]) if len(r) > 3 else '')][e[0]] += 1

    def coherent(kind, name):
        c = dist.get((kind, name))
        if not c or sum(c.values()) < 20:
            return True, 0.0
        two = Counter()
        for k, v in c.items():
            two[k[:2]] += v
        share = two.most_common(1)[0][1] / sum(c.values())
        return share >= 0.5, round(share, 2)

    out = {}
    for kind, src in (('dept', dept), ('journal', jour)):
        m = {}
        cover = Counter()
        dropped = 0
        for name, n in src.items():
            if not name:
                continue
            code, kw = match_name(name)
            if not code:
                continue
            ok, share = coherent(kind, name)
            if not ok:
                dropped += 1
                continue
            m[name] = code
            cover[code] += n
        print(kind, 'dropped by breadth test:', dropped, flush=True)
        out[kind] = m
        print(kind, 'values', len(src), 'matched', len(m), 'records covered', sum(cover.values()), flush=True)
        json.dump(m, open(os.path.join(ROOT, 'build', f'name_{kind}.json'), 'w', encoding='utf-8'),
                  ensure_ascii=False, indent=0)
        out[kind + '_cover'] = dict(cover)
    json.dump(out.get('dept_cover', {}), open(ROOT + '/tmp_name_dept_cover.json', 'w'), ensure_ascii=False)
    allc = Counter()
    for k in ('dept_cover', 'journal_cover'):
        for c, n in out[k].items():
            allc[c] += n
    print('codes with name evidence:', len(allc))
    for c, n in sorted(allc.items(), key=lambda x: -x[1]):
        print(f'  {c}\t{n}')


if __name__ == '__main__':
    main()
