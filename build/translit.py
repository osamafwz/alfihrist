#!/usr/bin/env python3
"""تحويل تقريبي من الرومنة (ALA-LC) للعربي — محافظ: بيحوّل اللي عليه علامات عربية واضحة بس.

القاعدة الحاكمة: ما نخترعش. أي كلمة فيها حروف أجنبية (v p g c e o) أو مفيش عليها
علامة عربية ( ḥ ṣ ṭ ẓ ḍ ā ī ū ʿ ʾ أو ثنائيات kh sh th dh gh ) بترجع None = غير مؤكدة.
"""
import re, unicodedata

# خريطة أطول-تطابق أولًا
MAP = [
    ('kh', 'خ'), ('sh', 'ش'), ('th', 'ث'), ('dh', 'ذ'), ('gh', 'غ'), ('ch', 'تش'),
    ('ā', 'ا'), ('ī', 'ي'), ('ū', 'و'), ('á', 'ا'), ('í', 'ي'), ('ú', 'و'),
    ('ḥ', 'ح'), ('ṣ', 'ص'), ('ṭ', 'ط'), ('ẓ', 'ظ'), ('ḍ', 'ض'), ('ġ', 'غ'), ('ṯ', 'ث'), ('ḏ', 'ذ'),
    ("ʿ", 'ع'), ("\u02bb", 'ع'), ("\u02bc", 'ء'), ("ʾ", 'ء'), ("‘", 'ع'), ("’", 'ء'), ("ʼ", 'ء'), ("'", 'ء'),
    ('b', 'ب'), ('t', 'ت'), ('j', 'ج'), ('ḥ', 'ح'), ('d', 'د'), ('r', 'ر'), ('z', 'ز'),
    ('s', 'س'), ('f', 'ف'), ('q', 'ق'), ('k', 'ك'), ('l', 'ل'), ('m', 'م'), ('n', 'ن'),
    ('h', 'ه'), ('w', 'و'), ('y', 'ي'),
]
VOWEL_SHORT = {'a', 'i', 'u'}
ARABIC_MARKERS = re.compile('[ḥṣṭẓḍġṯḏāīūʿʾ\u02bb\u02bc\u2018\u2019]|kh|sh|th|dh|gh')
FOREIGN = re.compile('[vpgcoe]')
AR = re.compile('[\u0600-\u06FF]')


def decomb(s):
    n = unicodedata.normalize('NFD', s)
    return ''.join(c for c in n if not unicodedata.combining(c))




_DECOMP_MAP = {
    ('s', '\u0323'): 'ṣ', ('h', '\u0323'): 'ḥ', ('t', '\u0323'): 'ṭ',
    ('d', '\u0323'): 'ḍ', ('z', '\u0323'): 'ẓ', ('k', '\u0331'): 'ḵ',
    ('g', '\u0331'): 'ġ', ('t', '\u0331'): 'ṯ', ('d', '\u0331'): 'ḏ',
    ('s', '\u0331'): 'š', ('s', '\u032f'): 'ṣ', ('k', '\u0332'): 'ḵ', ('d', '\u032f'): 'ḍ', ('t', '\u032f'): 'ṭ', ('h', '\u032f'): 'ḥ', ('a', '\u0304'): 'ā', ('i', '\u0304'): 'ī',
    ('u', '\u0304'): 'ū',
}


def pre(w):
    w = unicodedata.normalize('NFD', str(w or ''))
    out, i = [], 0
    while i < len(w):
        base = w[i]
        if i + 1 < len(w) and unicodedata.combining(w[i+1]):
            key = (base.lower(), w[i+1])
            if key in _DECOMP_MAP:
                out.append(_DECOMP_MAP[key]); i += 2; continue
            if w[i+1] in ('\u0323', '\u0331', '\u032f', '\u0332'):
                i += 1; continue
        out.append(base); i += 1
    return unicodedata.normalize('NFC', ''.join(out))


def word(w):
    """يرجع (عربي, ثقة) أو (None, سبب)."""
    w = pre(w)
    low = w.lower()
    if not re.search('[a-zāīūḥṣṭẓḍġṯḏʿʾ]', low):
        return None, 'لاتيني'
    has_marker = bool(ARABIC_MARKERS.search(w))
    if FOREIGN.search(decomb(low)):
        return None, 'حروف أجنبية'
    if not has_marker:
        return None, 'بدون علامات عربية'
    out, i = [], 0
    if w.lower().startswith('al-') and len(w) > 3:
        r2, st2 = word(w[3:])
        return (('ال' + r2) if r2 else None), ('high' if r2 else 'low')
    while i < len(w):
        for src, dst in MAP:
            if w[i:i+len(src)].lower() == src:
                out.append(dst); i += len(src); break
        else:
            ch = w[i]
            if ch.lower() in VOWEL_SHORT:
                i += 1; continue
            return None, 'حرف غير معروف: ' + ch
    collapsed = []
    for ch in out:
        if collapsed and collapsed[-1] == ch and ch not in ('ا', 'و', 'ي'):
            continue
        collapsed.append(ch)
    if w[:1].lower() in VOWEL_SHORT and collapsed:
        collapsed.insert(0, 'ا')
    res = ''.join(collapsed)
    # تاء مربوطة: نهاية ah/ih/uh -> ة
    if re.search('(ah|ih|uh)$', w.lower()) and res.endswith('ه'):
        res = res[:-1] + 'ة'
    if re.search('at$', w.lower()) and res.endswith('ت'):
        res = res[:-1] + 'ة'
    # يي -> ي (عربي/عربية)
    res = res.replace('يي', 'ي')
    if re.search('(īyah|iyah|īya|iya)$', w.lower()) and res.endswith('يه'):
        res = res[:-2] + 'ية'
    if not res or not AR.search(res):
        return None, 'نتيجة فارغة'
    # ثقة عالية لو الكلمة كلها اتحولت وطولها معقول
    return res, ('high' if len(res) >= 3 else 'low')


def phrase(text):
    """يحوّل عبارة كلمة-كلمة؛ يرجع (نتيجة, عدد المحوّل, عدد المتروك)."""
    out, conv, left = [], 0, 0
    for tok in re.split(r'(\s+)', str(text or '')):
        if not tok.strip():
            out.append(tok); continue
        core = re.sub(r'[^\w\u0600-\u06FF\u0300-\u036f\u2018\u2019\'\u02bb\u02bcʿʾāīūḥṣṭẓḍġ]', '', tok)
        ar, st = word(core) if core else (None, 'فاضي')
        if ar:
            out.append(ar); conv += 1
        else:
            out.append(tok); left += 1
    return ''.join(out), conv, left


# أسماء مدن/بلدان جاية بالإنجليزي المباشر (مش رومنة) — قاموس صريح
CITIES = {
    'cairo': 'القاهرة', 'beirut': 'بيروت', 'baghdad': 'بغداد', 'damascus': 'دمشق',
    'alexandria': 'الإسكندرية', 'jerusalem': 'القدس', 'tehran': 'طهران', 'qum': 'قم',
    'najaf': 'النجف', 'karbala': 'كربلاء', 'tunis': 'تونس', 'algiers': 'الجزائر',
    'rabat': 'الرباط', 'casablanca': 'الدار البيضاء', 'amman': 'عمّان', 'riyadh': 'الرياض',
    'jeddah': 'جدة', 'mecca': 'مكة', 'medina': 'المدينة المنورة', 'kuwait': 'الكويت',
    'doha': 'الدوحة', 'dubai': 'دبي', 'muscat': 'مسقط', 'sanaa': 'صنعاء',
    'khartoum': 'الخرطوم', 'tripoli': 'طرابلس', 'benghazi': 'بنغازي', 'istanbul': 'إسطنبول',
    'ankara': 'أنقرة', 'london': 'لندن', 'paris': 'باريس', 'leipzig': 'لايبزيغ',
    'berlin': 'برلين', 'vienna': 'فيينا', 'leiden': 'لايدن', 'new york': 'نيويورك',
}


def city(text):
    key = re.sub(r'[^a-z ]', '', str(text or '').lower()).strip()
    return CITIES.get(key)


PUBLEX = {
 'dar': 'دار', 'maktabat': 'مكتبة', 'maktab': 'مكتب', 'maktabah': 'مكتبة',
 'matbaat': 'مطبعة', 'matbaah': 'مطبعة', 'matba': 'مطبعة',
 'hayah': 'هيئة', 'muassasat': 'مؤسسة', 'muassasah': 'مؤسسة', 'sharikat': 'شركة',
 'wizarat': 'وزارة', 'manshurat': 'منشورات', 'majma': 'مجمع', 'idarat': 'إدارة',
 'lajnat': 'لجنة', 'lajnah': 'لجنة', 'jamiat': 'جامعة', 'markaz': 'مركز',
 'bayt': 'بيت', 'kutub': 'كتب', 'kitab': 'كتاب', 'fikr': 'فكر', 'nashr': 'نشر',
 'tawzi': 'توزيع', 'arabi': 'عربي', 'arabiyah': 'عربية', 'islami': 'إسلامي',
 'islamiyah': 'إسلامية', 'misri': 'مصري', 'misriyah': 'مصرية', 'ilmi': 'علمي',
 'ilmiyah': 'علمية', 'adabi': 'أدبي', 'adabiyah': 'أدبية', 'thaqafah': 'ثقافة',
 'nahdah': 'نهضة', 'ulum': 'علوم', 'funun': 'فنون', 'tarikh': 'تاريخ', 'turath': 'تراث',
 'qalam': 'قلم', 'shuruq': 'شروق', 'sadir': 'صادر', 'andalus': 'أندلس', 'maghrib': 'مغرب',
 'lubnan': 'لبنان', 'bayrut': 'بيروت', 'qahirah': 'قاهرة', 'press': 'صحافة',
 'university': 'جامعة', 'general': 'عامة', 'books': 'كتب', 'publishing': 'نشر',
 'house': 'دار', 'quran': 'القرآن', 'ayat': 'آية', 'allah': 'الله', 'uzma': 'العظمى', 'muthanna': 'المثنى', 'amiriyah': 'أميرية', 'adab': 'أدب', 'for': '', 'and': '', 'of': '', 'the': '', 'al': '',
}


_FOLD = str.maketrans({'ā':'a','ī':'i','ū':'u','ḥ':'h','ṣ':'s','ṭ':'t','ẓ':'z','ḍ':'d','ġ':'g','ṯ':'t','ḏ':'d','á':'a','í':'i','ú':'u','ē':'e','š':'s','ḵ':'k'})


def pub_word(w):
    k = pre(w).lower().translate(_FOLD).replace('\u02bb', '').replace('\u02bf', '').replace('\u02bc', '').replace("'", '')
    k = re.sub(r'[^a-z\u0600-\u06ff-]', '', k)
    for key in (k, k.replace('-', ''), k[3:] if k.startswith('al-') else k, 'al-' + k if k.startswith('al-') else k):
        if key in PUBLEX:
            return PUBLEX[key]
    return None


def _fix_madda(t):
    return t.replace('ءا', 'آ')


def pub_phrase(text):
    out, conv, left = [], 0, 0
    for tok in re.split(r'(\s+)', str(text or '')):
        if not tok.strip():
            out.append(' '); continue
        low = pre(tok).lower()
        if low.startswith('al-') and len(low) > 3:
            rest = tok[3:]
            pw = pub_word(rest)
            if pw:
                out.append(pw if pw.startswith('ال') else 'ال' + pw); conv += 1
                continue
        pw = pub_word(tok)
        if pw is not None:
            if pw:
                out.append(pw); conv += 1
            continue
        core = re.sub(r'[^\w\u0600-\u06FF\u0300-\u036f\u2018\u2019\u02bb\u02bc\u02bf\u02be\'ʿʾāīūḥṣṭẓḍġ]', '', tok)
        ar, st = word(core) if core else (None, '')
        if ar:
            out.append(ar); conv += 1
        else:
            out.append(tok); left += 1
    txt = ''.join(out).strip().replace('ءا', 'آ')
    return txt, conv, left
