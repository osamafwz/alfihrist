#!/usr/bin/env python3
"""Apply a repository verification batch by exact item/download URLs."""
import collections, gzip, hashlib, json, os, re, sys, tempfile
from urllib.parse import urlsplit


def records(file):
    with gzip.open(file, 'rt', encoding='utf-8') as fh:
        buf = fh.read(1 << 20)
        start = buf.index('[', buf.index('"records"'))
        meta = json.loads(buf[:start].rstrip().removesuffix(':').rsplit(',', 1)[0] + '}')['meta']
        yield meta
        pos = start + 1
        dec = json.JSONDecoder()
        while True:
            while pos < len(buf) and buf[pos] in ' ,\r\n\t': pos += 1
            if pos < len(buf) and buf[pos] == ']': return
            try:
                if pos == len(buf): raise ValueError
                row, pos = dec.raw_decode(buf, pos)
            except ValueError:
                chunk = fh.read(1 << 20)
                if not chunk: raise RuntimeError('truncated master')
                buf, pos = buf[pos:] + chunk, 0
            else:
                yield row


def key(u, host):
    x = urlsplit(u or '')
    if x.hostname == host and x.scheme in ('https', 'http'):
        return x.path.rstrip('/') + (('?' + x.query) if x.query else '')
    return ''


def main(master, *parts):
    options = {
        'ummto': ('dspace.ummto.dz', 'جامعة مولود معمري تيزي وزو', {'full': 13334, 'preview': 5365, 'unverified': 10152}, 3),
        'mostaganem': ('e-biblio.univ-mosta.dz', 'جامعة عبد الحميد بن باديس مستغانم', {'full': 3023, 'preview': 514, 'unverified': 2448}, 1),
    }
    aus = len(parts) == 1 and os.path.basename(parts[0]).startswith('aus_batch8-')
    options['aus'] = ('repository.aus.edu', 'الجامعة الأمريكية في الشارقة', {'full': 101}, 1)
    quds = len(parts) == 1 and os.path.basename(parts[0]).startswith(('quds_batch1-','quds_batch2-','quds_batch3-','quds_new_only2-'))
    tiaret = all(os.path.basename(x).startswith('tiaret_master_part') for x in parts)
    sba = len(parts) == 1 and os.path.basename(parts[0]).startswith('sba_master-')
    options['sba'] = ('dspace.univ-sba.dz', 'جامعة جيلالي ليابس سيدي بلعباس', {'full': 449, 'preview': 93, 'unverified': 2015}, 1)
    toubkal = len(parts) == 1 and os.path.basename(parts[0]).startswith('toubkal_master-')
    options['toubkal'] = ('toubkal.imist.ma', '', {'full': 487, 'preview': 66, 'unverified': 1010}, 1)
    chlef = len(parts) == 1 and os.path.basename(parts[0]).startswith('chlef_master-')
    options['chlef'] = ('dspace.univ-chlef.dz', 'جامعة حسيبة بن بوعلي الشلف', {'full': 747, 'preview': 210, 'unverified': 884}, 1)
    eloued = len(parts) == 1 and os.path.basename(parts[0]).startswith('eloued_master-')
    options['eloued'] = ('archives.univ-eloued.dz', 'جامعة الوادي', {'full': 2376, 'preview': 1309, 'unverified': 1084}, 1)
    djelfa = len(parts) == 1 and os.path.basename(parts[0]).startswith('djelfa_master-')
    options['djelfa'] = ('repository.univ-djelfa.dz', 'جامعة زيان عاشور الجلفة', {'full': 1320, 'preview': 353, 'unverified': 757}, 1)
    guelma = len(parts) == 1 and os.path.basename(parts[0]).startswith('guelma_master-')
    options['guelma'] = ('dspace.univ-guelma.dz', 'جامعة 8 ماي 1945 قالمة', {'full': 998, 'preview': 116, 'unverified': 537}, 1)
    bba = len(parts) == 1 and os.path.basename(parts[0]).startswith('bba_master_part1-')
    options['bba'] = ('dspace.univ-bba.dz', 'جامعة محمد البشير الإبراهيمي برج بوعريريج', {'full': 4637, 'preview': 366, 'unverified': 1900}, 1)
    options['usthb'] = ('dspace.usthb.dz', 'جامعة العلوم والتكنولوجيا هواري بومدين', {'full': 222, 'preview': 120, 'unverified': 1354}, 1)
    options['usto'] = ('dspace.univ-usto.dz', 'جامعة العلوم والتكنولوجيا محمد بوضياف وهران', {'full': 45, 'preview': 26, 'unverified': 52}, 1)
    options['ens_kouba'] = ('dspace.ens-kouba.dz', 'المدرسة العليا للأساتذة القبة', {'full': 1, 'preview': 211, 'unverified': 261}, 1)
    options['oran1'] = ('biblio.univ-oran1.dz', 'جامعة وهران 1 أحمد بن بلة', {'full': 771, 'preview': 817, 'unverified': 986}, 1)
    options['ouargla'] = ('dspace.univ-ouargla.dz', 'جامعة قاصدي مرباح ورقلة', {'unverified': 2388}, 1)
    options['setif2'] = ('dspace.univ-setif2.dz', 'جامعة فرحات عباس سطيف 2', {'full': 758, 'preview': 152, 'unverified': 473}, 1)
    ouargla = len(parts) == 1 and os.path.basename(parts[0]).startswith('ouargla_')
    multi = len(parts) == 1 and os.path.basename(parts[0]).split('_master')[0] in ('usthb', 'usto', 'ens_kouba', 'oran1', 'setif2')
    options['tiaret'] = ('dspace.univ-tiaret.dz', 'جامعة ابن خلدون - تيارت', {'full': 8948, 'preview': 1099, 'unverified': 4426}, 2)
    options['alquds'] = ('dspace.alquds.edu', 'جامعة القدس', {'unverified': 103}, 1)
    source_id = 'ouargla' if ouargla else os.path.basename(parts[0]).split('_master')[0] if multi else 'bba' if bba else 'guelma' if guelma else 'djelfa' if djelfa else 'eloued' if eloued else 'chlef' if chlef else 'toubkal' if toubkal else 'sba' if sba else 'tiaret' if tiaret else 'alquds' if quds else 'aus' if aus else 'mostaganem' if len(parts) == 1 else 'ummto'
    host, default_university, expected, expected_parts = options[source_id]
    assert len(parts) == expected_parts
    def link(u):
        if quds:
            p = key(u, host)
            m = re.search(r'/bitstreams?/([0-9a-fA-F-]{36})(?:/|$)', p)
            if m: return 'bitstream:' + m.group(1).lower()
        if aus:
            x = urlsplit(u or '')
            if x.scheme in ('http','https') and x.hostname in ('hdl.handle.net','handle.net') and re.fullmatch(r'/11073/[^/]+/?', x.path):
                return 'handle:' + x.path.rstrip('/')
        return key(u, host)
    def typ(r):
        if aus: return 'thesis'
        v = str(r.get('degree') or '').strip().casefold()
        if v in ('thesis','master') or (source_id == 'toubkal' and not v): return 'thesis'
        if v in ('technical report','working paper'): return 'document'
        return 'other'
    rows = [r for p in parts for r in json.load(open(p, encoding='utf-8'))]
    if aus:
        for r in rows:
            assert r['pdf_verified'] is True and int(r['pdf_pages']) >= 10 and key(r['pdf'], host)
            r.update(file_type='full', pages=int(r['pdf_pages']), advisor=[], subjects=[], dept=r.get('department') or r.get('college') or '')
    if quds:
        for r in rows:
            assert r['pdf_verified'] is True and int(r['pdf_pages']) > 0 and key(r['pdf'], host)
            r.update(file_type='unverified', pages=int(r['pdf_pages']), advisor=[], subjects=[], dept=r.get('department') or r.get('college') or '')
    by_url = {link(r['record_url']): r for r in rows}
    by_pdf = {link(r['pdf']): r for r in rows}
    if quds:
        expected = {'unverified': len(rows)}
    assert collections.Counter(r['file_type'] for r in rows) == expected
    assert len(by_url) == len(by_pdf) == len(rows) == sum(expected.values()) and '' not in by_url and '' not in by_pdf
    source = records(master)
    meta = next(source)
    seen, existing_ids = set(), set()
    quds_provisional = {'alquds-' + hashlib.sha1(key(r['record_url'],host).encode()).hexdigest()[:20] for r in rows} if quds else set()
    provisional_removed=0
    updated = n = dups = 0
    fd, spool = tempfile.mkstemp(prefix='ummto-records-', dir='/tmp', text=True)
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        def wr(row):
            out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
        for row in source:
            existing_ids.add(row['id']); n += 1
            if row['id'] in quds_provisional:
                provisional_removed += 1
                continue
            a, b = by_url.get(link(row.get('url'))), by_pdf.get(link(row.get('download')))
            if a and b and a is not b: raise RuntimeError('item/download identity mismatch')
            r = a or b
            if r:
                rid = link(r['record_url'])
                dups += rid in seen
                seen.add(rid); updated += 1
                row['file_type'] = r['file_type']
                row.pop('file_type_ar', None)
                row['pages'] = r.get('pages')
                row['download'] = r['pdf']
                row['format'] = 'application/pdf'
                row['source_record_type'] = str(r.get('degree') or '').strip()
                if source_id in ('mostaganem','tiaret','sba','chlef','eloued','djelfa','guelma','bba','usthb','usto','ens_kouba','oran1','setif2','ouargla'):
                    row['record_type'] = typ(r)
                    row['collection'] = {'mostaganem':'مستودع جامعة مستغانم','tiaret':'مستودع جامعة ابن خلدون - تيارت','sba':'مستودع جامعة جيلالي ليابس','chlef':'مستودع جامعة حسيبة بن بوعلي','eloued':'مستودع جامعة الوادي','djelfa':'مستودع جامعة زيان عاشور','guelma':'مستودع جامعة قالمة','bba':'مستودع جامعة برج بوعريريج','usthb':'مستودع جامعة هواري بومدين','usto':'مستودع جامعة وهران للعلوم والتكنولوجيا','ens_kouba':'مستودع المدرسة العليا للأساتذة القبة','oran1':'مستودع جامعة وهران 1','setif2':'مستودع جامعة سطيف 2','ouargla':'مستودع جامعة ورقلة'}[source_id]
                    row['university'] = default_university
            wr(row)
        assert n == meta.get('count'), (n, meta.get('count'))
        unmatched = [r for k, r in by_url.items() if k not in seen]
        fresh = [r for r in unmatched if (r.get('title') or r.get('title_en') or '').strip()]
        missing_title = len(unmatched) - len(fresh)
        for r in fresh:
            rid = source_id + '-' + hashlib.sha1(link(r['record_url']).encode()).hexdigest()[:20]
            assert rid not in existing_ids
            yr = str(r.get('year') or '').strip()
            wr(dict(id=rid, title=(r.get('title') or r.get('title_en') or '').strip(), title_en=r.get('title_en') or '', author=r.get('author') or '', supervisors=r['advisor'], year=int(yr) if re.fullmatch(r'\d{4}', yr) else None, degree=('phd' if re.search(r'(phd|doctor)',str(r.get('degree') or ''),re.I) else 'ma') if aus else '', language=r.get('language') or '', university=(default_university or (r.get('publisher') or '')), country='الجزائر' if (chlef or eloued or djelfa or guelma or bba or multi) else 'المغرب' if toubkal else 'الجزائر' if (tiaret or sba) else 'فلسطين' if quds else 'الإمارات' if aus else 'الجزائر', college=r.get('dept') or '', subjects=r['subjects'], url=r['record_url'], download=r['pdf'], format='application/pdf', size_kb=0, source=source_id, topic='other', pages=r.get('pages'), file_type=r['file_type'], abstract=r.get('abstract') or '', source_record_type=str(r.get('degree') or '').strip(), **({'record_type':typ(r), 'collection':{'mostaganem':'مستودع جامعة مستغانم','tiaret':'مستودع جامعة ابن خلدون - تيارت','sba':'مستودع جامعة جيلالي ليابس','chlef':'مستودع جامعة حسيبة بن بوعلي','eloued':'مستودع جامعة الوادي','djelfa':'مستودع جامعة زيان عاشور','guelma':'مستودع جامعة قالمة','bba':'مستودع جامعة برج بوعريريج','usthb':'مستودع جامعة هواري بومدين','usto':'مستودع جامعة وهران للعلوم والتكنولوجيا','ens_kouba':'مستودع المدرسة العليا للأساتذة القبة','oran1':'مستودع جامعة وهران 1','setif2':'مستودع جامعة سطيف 2','ouargla':'مستودع جامعة ورقلة'}[source_id]} if source_id in ('mostaganem','tiaret','sba','chlef','eloued','djelfa','guelma','bba','usthb','usto','ens_kouba','oran1','setif2','ouargla') else {})))
    meta['count'] = n - provisional_removed + len(fresh)
    fd, stage = tempfile.mkstemp(prefix='theses.ummto-', suffix='.stage', dir=os.path.dirname(master))
    os.close(fd)
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as out, open(spool, encoding='utf-8') as src:
        out.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(src): out.write((',' if i else '') + line.rstrip('\n'))
        assert i + 1 == meta['count']
        out.write(']}')
    with gzip.open(stage,'rt',encoding='utf-8') as check:
        assert str(meta['count']) in check.read(150)
    os.replace(stage, master)
    os.unlink(spool)
    print(json.dumps(dict(before=n, matched=len(seen), updated_records=updated, duplicate_matches=dups, added=len(fresh), provisional_removed=provisional_removed, missing_title=missing_title, after=meta['count'], incoming_types=expected, incoming_record_types=dict(collections.Counter(typ(r) for r in rows)))))


if __name__ == '__main__':
    main(*sys.argv[1:])
