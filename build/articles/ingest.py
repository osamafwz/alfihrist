#!/usr/bin/env python3
"""Merge article CSVs (key = doi) into the article store + shards.

Store:  data/art/articles.jsonl.gz   (one JSON array per line, sorted by doi)
Shards: data/art/meta/<3hex>.json    (positional records, ~124 per shard)
        data/art/abs/<3hex>.json     ({doi: abstract}, lazy)
        data/art/manifest.json       (counts, facets, latest)

Usage: python3 build/articles/ingest.py --csv f1.csv f2.csv ... [--rebuild]
"""
import argparse, csv, gzip, html, json, os, re, sys, hashlib, unicodedata, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ART = os.path.join(ROOT, 'data', 'art')
MASTER = os.path.join(ART, 'articles.jsonl.gz')
NSHARD = 4096

AR = re.compile(r'[\u0600-\u06FF]')
LAT = re.compile(r'[A-Za-z]')
WS = re.compile(r'\s+')

def clean(s, n=0):
    if not s:
        return ''
    s = html.unescape(str(s))
    s = s.replace('\u0640', '').replace('\u200c', '').replace('\u200d', '')
    s = WS.sub(' ', s).strip()
    if n and len(s) > n:
        s = s[:n].rstrip()
    return s

MATH_RE = re.compile(r'\\(mathcal|mathbb|mathrm|mathbf|mathit|text|operatorname)\s*\{([^{}]*)\}')
CMD_RE = re.compile(r'\\[a-zA-Z]+')


GREEK = {'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'epsilon': 'ε', 'varepsilon': 'ε',
         'zeta': 'ζ', 'eta': 'η', 'theta': 'θ', 'lambda': 'λ', 'mu': 'μ', 'nu': 'ν', 'xi': 'ξ',
         'pi': 'π', 'rho': 'ρ', 'sigma': 'σ', 'tau': 'τ', 'phi': 'φ', 'varphi': 'φ', 'chi': 'χ',
         'psi': 'ψ', 'omega': 'ω', 'Gamma': 'Γ', 'Delta': 'Δ', 'Theta': 'Θ', 'Lambda': 'Λ',
         'Pi': 'Π', 'Sigma': 'Σ', 'Phi': 'Φ', 'Psi': 'Ψ', 'Omega': 'Ω',
         'times': '×', 'cdot': '·', 'pm': '±', 'leq': '≤', 'le': '≤', 'geq': '≥', 'ge': '≥',
         'neq': '≠', 'approx': '≈', 'infty': '∞', 'sum': '∑', 'prod': '∏', 'in': '∈',
         'rightarrow': '→', 'to': '→', 'ldots': '…', 'dots': '…', 'percent': '%'}


def cmd_repl(m):
    name = m.group(0)[1:]
    return GREEK.get(name, ' ')


def clean_abs(s):
    """Strip raw LaTeX so the abstract reads as plain text."""
    if not s:
        return ''
    t = html.unescape(str(s))
    for _ in range(3):
        t = MATH_RE.sub(lambda m: m.group(2), t)
    t = t.replace('\\_', '_').replace('\\%', '%').replace('\\&', '&').replace('\\$', '$')
    t = CMD_RE.sub(cmd_repl, t)
    t = t.replace('$', '').replace('{', '').replace('}', '')
    t = re.sub(r'\s+', ' ', t).strip()
    return t


def lang_of(title, given=''):
    t = title or ''
    a = len(AR.findall(t)); l = len(LAT.findall(t))
    if a == 0 and l == 0:
        return 'other'
    if a >= l:
        return 'ar'
    return 'en'

def shard_of(doi):
    return hashlib.md5(doi.encode('utf-8')).hexdigest()[:3]

def doi_key(s):
    return clean(s).lower()


def fix_year(v):
    """سنة المقال: 1900–2026 بس. أي حاجة خارجها (أو مش رقم) = غير محددة — قرار المالك."""
    t = clean(v)[:4]
    if not t.isdigit():
        return ''
    y = int(t)
    return t if 1900 <= y <= 2026 else ''

def make_rec(doi, title, authors, journal, issn, volume, issue, pages, year,
             lang, pdf, landing, typ, citations, has_abs):
    return [doi, title, authors, journal, issn, volume, issue, pages, year, lang,
            pdf, landing, typ, citations, 1 if has_abs else 0]

def load_master():
    recs = {}
    if os.path.exists(MASTER):
        with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                r = json.loads(line)
                recs[r[0]] = r
    abd = os.path.join(ART, 'abs')
    if os.path.isdir(abd):
        for name in os.listdir(abd):
            if not name.endswith('.json'):
                continue
            try:
                ABS.update(json.load(open(os.path.join(abd, name), encoding='utf-8')))
            except Exception:
                pass
    return recs

def load_legacy(recs):
    """The 599 hand-picked articles already live in articles-data.js (with abstracts)."""
    p = os.path.join(ROOT, 'articles-data.js')
    if not os.path.exists(p):
        return 0
    raw = open(p, encoding='utf-8').read()
    m = re.search(r'window\.ARTICLES=(\[.*?\]);', raw, re.S)
    if not m:
        return 0
    added = 0
    for a in json.loads(m.group(1)):
        doi = doi_key(a.get('doi') or '')
        if not doi or doi in recs:
            continue
        ab = clean(a.get('ab') or '', 0)
        recs[doi] = make_rec(
            doi, clean(a.get('t'), 600), clean(a.get('a'), 600), clean(a.get('j'), 300),
            clean(a.get('issn')), clean(a.get('vol')), clean(a.get('iss')), clean(a.get('pp')),
            clean(a.get('y'))[:4], (a.get('lang') or lang_of(a.get('t'))),
            clean(a.get('pdf')), clean(a.get('land')), clean(a.get('type') or 'journal-article'),
            clean(a.get('cit')), bool(ab))
        if ab:
            ABS[doi] = ab
        added += 1
    return added

ABS = {}
JNAMES = {}


def load_jnames():
    p = os.path.join(ART, 'jnames.json')
    if os.path.exists(p):
        try:
            JNAMES.update(json.load(open(p, encoding='utf-8')))
        except Exception:
            pass


def fix_journal(doi, journal):
    """Replace a source-truncated container name with Crossref's full title."""
    if ('...' in journal or '…' in journal) and doi in JNAMES:
        return JNAMES[doi]
    return journal

def add_csv(path, recs, stats):
    rows = dup = 0
    with open(path, encoding='utf-8', newline='') as fh:
        for r in csv.DictReader(fh):
            rows += 1
            doi = doi_key(r.get('doi'))
            if not doi:
                # مفتاح بديل للمقالات بلا DOI: sha1(عنوان مطبَّع + مجلة + سنة)
                t = clean(r.get('title') or '')
                if not t:
                    # مفيش عنوان؟ المفتاح من رابط الملف/السجل نفسه (قاعدة المولى: الشرط إن PDF يفتح)
                    import hashlib as _hl2
                    base = clean(r.get('pdf_url') or '') or clean(r.get('landing_url') or '') or clean(r.get('record_url') or '')
                    if base:
                        t = clean(r.get('title') or '') or ('عدد ' + (clean(r.get('journal') or '') or 'دورية') + ' — ' + clean(r.get('year') or '')[:4]).strip(' —')
                        doi = 'u:' + _hl2.sha1(base.encode('utf-8')).hexdigest()[:16]
                        stats['url_key'] = stats.get('url_key', 0) + 1
                    if not t:
                        stats['no_doi'] += 1
                        continue
                if not doi:
                    import hashlib as _hl, re as _re
                    norm = _re.sub(r'[^\w\u0600-\u06ff]+', ' ', t.lower()).strip()
                    j = clean(r.get('journal') or '')
                    y = clean(r.get('year') or '')[:4]
                    doi = 'h:' + _hl.sha1((norm + '|' + j + '|' + y).encode('utf-8')).hexdigest()[:16]
                    stats['hash_key'] = stats.get('hash_key', 0) + 1
            if doi in recs:
                dup += 1
                fresh = clean_abs(r.get('abstract'))
                if fresh:
                    ABS[doi] = fresh
                    # علّم السجل إن عنده ملخص، وإلا عدّاد withAbs يفضل غلط
                    _r = recs[doi]
                    while len(_r) < 15:
                        _r.append('')
                    _r[14] = '1'
                continue
            title = clean(r.get('title'), 600)
            ab = clean_abs(r.get('abstract'))
            recs[doi] = make_rec(
                doi, title, clean(r.get('authors'), 600), fix_journal(doi, clean(r.get('journal'), 300)),
                clean(r.get('issn')), clean(r.get('volume')), clean(r.get('issue')),
                clean(r.get('pages')), fix_year(r.get('year')), lang_of(title, r.get('authors')),
                clean(r.get('pdf_url')), clean(r.get('landing_url')),
                clean(r.get('type')), clean(r.get('citations')), bool(ab))
            if ab:
                ABS[doi] = ab
    stats['rows'] += rows
    stats['dup'] += dup
    return rows, dup

def write_master(recs):
    os.makedirs(ART, exist_ok=True)
    tmp = MASTER + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as f:
        for doi in sorted(recs):
            f.write(json.dumps(recs[doi], ensure_ascii=False, separators=(',', ':')))
            f.write('\n')
    os.replace(tmp, MASTER)


def write_all(recs):
    os.makedirs(ART, exist_ok=True)
    shards = {}
    for doi in sorted(recs):
        shards.setdefault(shard_of(doi), []).append(recs[doi])
    META = os.path.join(ART, 'meta')
    META_NEW = META + '.new'
    META_OLD = META + '.old'
    os.makedirs(os.path.join(ART, 'abs'), exist_ok=True)
    # كتابة آمنة: نبني المجلد الجديد كامل في meta.new ثم نبدّله مع meta.
    # أي مقاطعة بتسيب meta القديم سليم أو meta.new كامل — مفيش مجلد ناقص.
    if os.path.exists(META_NEW):
        shutil.rmtree(META_NEW)
    if os.path.exists(META_OLD):
        shutil.rmtree(META_OLD)
    os.makedirs(META_NEW, exist_ok=True)
    for s, rows in shards.items():
        with open(os.path.join(META_NEW, s + '.json'), 'w', encoding='utf-8') as f:
            json.dump(rows, f, ensure_ascii=False, separators=(',', ':'))
        # دمج مع الشارد الموجود: الدفعات السابقة (EKB) بتحمل ملخصات مش في السجل نفسه
        ap = os.path.join(ART, 'abs', s + '.json.gz')
        cur = {}
        if os.path.exists(ap):
            try:
                with gzip.open(ap, 'rt', encoding='utf-8') as f:
                    cur = json.load(f)
            except Exception:
                cur = {}
        for r in rows:
            if r[0] in ABS:
                cur[r[0]] = ABS[r[0]]
        if cur:
            with gzip.open(ap + '.tmp', 'wt', encoding='utf-8', compresslevel=6) as f:
                json.dump(cur, f, ensure_ascii=False, separators=(',', ':'))
            os.replace(ap + '.tmp', ap)
    if os.path.exists(META):
        os.rename(META, META_OLD)
    os.rename(META_NEW, META)
    if os.path.exists(META_OLD):
        shutil.rmtree(META_OLD)
    return shards

FACETS = {}


def build_facets(recs):
    jf, yf = {}, {}
    # لازم نفس ترتيب write_all (sorted(recs)) وإلا رقم السجل في f/ يخالف موضعه في meta/
    for doi in sorted(recs):
        r = recs[doi]
        s = shard_of(doi)
        idx = FACETS.setdefault(s, 0)
        FACETS[s] = idx + 1
        if r[3]:
            jf.setdefault(r[3], []).append([s, idx])
        if r[8]:
            yf.setdefault('y:' + r[8], []).append([s, idx])
    return jf, yf


def write_facets(jf, yf):
    import hashlib
    fd = os.path.join(ART, 'f')
    os.makedirs(fd, exist_ok=True)
    for name in os.listdir(fd):
        os.remove(os.path.join(fd, name))
    files = {}
    for key, refs in list(jf.items()) + list(yf.items()):
        h = hashlib.md5(('f|' + key).encode('utf-8')).hexdigest()[:2]
        files.setdefault(h, {})[key] = refs
    for h, obj in files.items():
        with open(os.path.join(fd, h + '.json'), 'w', encoding='utf-8') as f:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    return len(files)


def manifest(recs, shards, stats):
    years, journals, langs = {}, {}, {}
    with_pdf = with_abs = 0
    for r in recs.values():
        y = r[8] or ''
        years[y] = years.get(y, 0) + 1
        journals[r[3]] = journals.get(r[3], 0) + 1
        langs[r[9]] = langs.get(r[9], 0) + 1
        if r[10]:
            with_pdf += 1
        if r[14]:
            with_abs += 1
    top = sorted(journals.items(), key=lambda kv: -kv[1])[:600]
    latest = sorted(recs.values(), key=lambda r: (r[8] or '', r[0]), reverse=True)[:240]
    snapshot_path = os.path.join(ART,'egyptian-pdf-verification.json')
    egyptian = {}
    if os.path.isfile(snapshot_path):
        with open(snapshot_path, encoding='utf-8') as f:
            v = json.load(f)
        egyptian = {k: v[k] for k in ('verified_range', 'verified_headers_only', 'catalog_pending_metadata')}
    ojs = {}
    ojs_path = os.path.join(ART, 'ojs-verification.json')
    if os.path.isfile(ojs_path):
        with open(ojs_path, encoding='utf-8') as f:
            v = json.load(f)
        ojs = {k: v[k] for k in ('count','hasDoi','hashId')}
    return {
        'count': len(recs),
        'updated': '2026-12-14',
        'shards': NSHARD,
        'withPdf': with_pdf,
        'egyptianPdfVerification': egyptian,
        'ojsVerification': ojs,
        'withAbs': with_abs,
        'languages': langs,
        'years': dict(sorted(years.items())),
        'journals': [[k, v] for k, v in top],
        'journalCount': (len(json.load(open(os.path.join(ART, 'journals.json'), encoding='utf-8')))
                          if os.path.exists(os.path.join(ART, 'journals.json')) else len(journals)),
        'latest': [[r[0], r[1], r[2], r[3], r[8], 1 if r[10] else 0, shard_of(r[0]), r[10]] for r in latest],
        'batches': stats.get('batches', []),
    }

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', nargs='*', default=[])
    ap.add_argument('--no-legacy', action='store_true')
    a = ap.parse_args()
    stats = {'rows': 0, 'dup': 0, 'no_doi': 0, 'batches': []}
    load_jnames()
    recs = load_master()
    before = len(recs)
    if not a.no_legacy:
        load_legacy(recs)
    for p in a.csv:
        rows, dup = add_csv(p, recs, stats)
        stats['batches'].append({'file': os.path.basename(p), 'rows': rows, 'dup': dup})
        print(f'{os.path.basename(p)}: rows={rows} dup={dup}', flush=True)
    for _doi, _r in recs.items():
        if '...' in _r[3] or '…' in _r[3]:
            _r[3] = fix_journal(_doi, _r[3])
    shards = write_all(recs)
    write_master(recs)
    jf, yf = build_facets(recs)
    nf = write_facets(jf, yf)
    print('facet files:', nf, flush=True)
    mf = manifest(recs, shards, stats)
    with open(os.path.join(ART, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(mf, f, ensure_ascii=False, separators=(',', ':'))
    print(json.dumps({'before': before, 'after': len(recs), 'added': len(recs) - before,
                      'shards': len(shards), 'withPdf': mf['withPdf'], 'withAbs': mf['withAbs'],
                      'journals': mf['journalCount'], 'dup': stats['dup'], 'no_doi': stats['no_doi']},
                     ensure_ascii=False))

if __name__ == '__main__':
    main()
