#!/usr/bin/env python3
"""Replace imports from the old OJS deliveries without touching independent records."""
import argparse, csv, gzip, hashlib, json, re, subprocess
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit
import ingest


def items(path):
    with open(path, encoding='utf-8-sig', newline='') as file:
        yield from csv.DictReader(file)


def id_for(row):
    doi = ingest.doi_key(row.get('doi') or '')
    if doi:
        return doi
    title = ingest.clean(row.get('title') or '')
    if not title:
        return ''
    norm = re.sub(r'[^\w\u0600-\u06ff]+', ' ', title.lower()).strip()
    journal = ingest.clean(row.get('journal_name') or row.get('journal') or '')
    year = ingest.clean(row.get('date') or '')[:4]
    return 'h:' + hashlib.sha1((norm+'|'+journal+'|'+year).encode()).hexdigest()[:16]


def url_key(s):
    u = urlsplit((s or '').strip())
    if u.scheme not in ('http','https') or not u.hostname or u.username or u.password:
        return ''
    return u.netloc.lower().removeprefix('www.') + u.path.rstrip('/') + (('?'+u.query) if u.query else '')


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('--new', nargs='+', required=True)
    cli.add_argument('--old', nargs='+', required=True)
    cli.add_argument('--baseline', required=True)
    cli.add_argument('--apply', action='store_true')
    a = cli.parse_args()
    # Existing pre-OJS DOI/ID keys are not removable just because a later harvest contains them.
    proc = subprocess.Popen(['git','show',a.baseline + ':data/art/articles.jsonl.gz'], stdout=subprocess.PIPE)
    with gzip.GzipFile(fileobj=proc.stdout) as gz:
        baseline = {json.loads(line)[0] for line in gz}
    assert proc.wait() == 0
    old_pairs = set()
    for label in a.old:
        old_pairs |= {(id_for(r), url_key(r.get('article_url')), url_key(r.get('download_url'))) for r in items(label)}
    recs = ingest.load_master()
    cohort = {}
    route = {}
    for r in (r for f in a.new for r in items(f)):
        k = id_for(r); src = url_key(r.get('article_url')); pdf = url_key(r.get('download_url'))
        if not (k and src and pdf and r['title'].strip() and r['pdf_pages'].isdigit() and int(r['pdf_pages'])>0):
            raise ValueError('incomplete new row')
        if k in cohort or src in route:
            raise ValueError('duplicate identity in corrected batch')
        cohort[k] = r
        route[src] = k
    old_manifest = Path(ingest.ART)/'ojs-verification.json'
    aliases = {k:v for k,v in json.loads(old_manifest.read_text()).get('aliases',{}).items() if v in cohort and k not in recs} if old_manifest.is_file() else {}
    retired = 0
    before = len(recs)
    ingest.load_jnames()
    for k,src,pdf in sorted(old_pairs):
        current = recs.get(k)
        if not current or k in baseline or k in cohort:
            continue
        if src and pdf and src == url_key(current[11]) and pdf == url_key(current[10]):
            if src in route and route[src] != k:
                aliases[k] = route[src]
            del recs[k]
            retired += 1
    updated = added = 0
    for k,r in cohort.items():
        old = recs.get(k)
        title = ingest.clean(r['title'],600); authors = ingest.clean(r['authors'],600)
        journal = ingest.fix_journal(k, ingest.clean(r['journal_name'] or r['journal'],300))
        year = r['date'].strip()[:4]
        if old:
            old[1] = title
            old[2] = authors or old[2]
            old[3] = journal
            old[7] = old[7] if k in baseline and old[7] else r['pdf_pages']
            old[8] = year or old[8]
            old[10],old[11] = r['download_url'],r['article_url']
            updated += 1
        else:
            recs[k] = ingest.make_rec(k,title,authors,journal,'','','',r['pdf_pages'],year,ingest.lang_of(title,authors),r['download_url'],r['article_url'],'journal-article','',False)
            added += 1
    assert len(recs) == before - retired + added
    counts = dict(count=len(cohort), hasDoi=sum(not k.startswith('h:') for k in cohort), hashId=sum(k.startswith('h:') for k in cohort))
    print(json.dumps(dict(before=before, after=len(recs), retired_old=retired, updated=updated, added=added, aliases=len(aliases), **counts)))
    if a.apply:
        p = Path(ingest.ART)/'ojs-verification.json'
        tmp = p.with_suffix('.stage')
        tmp.write_text(json.dumps({**counts, 'aliases':aliases, 'ids':sorted(cohort)},separators=(',', ':')), encoding='utf-8')
        ingest.write_master(recs)
        tmp.replace(p)


if __name__ == '__main__': main()
