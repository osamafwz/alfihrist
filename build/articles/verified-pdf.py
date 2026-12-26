#!/usr/bin/env python3
"""Replace the Egyptian journal PDF verification snapshot, preserving catalog metadata."""
import csv, json, os, re, sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit
import ingest

STATES = {'verified_range': ('206', 'range_bytes_0_3'), 'verified_headers_only': ('200', 'pdf_headers_only')}


def read_batch(path):
    batch = {}
    with open(path, encoding='utf-8-sig', newline='') as fh:
        for row in csv.DictReader(fh):
            doi = ingest.doi_key(row['DOI'])
            status = row['verification_status']
            url = row['pdf_url'].strip()
            parsed = urlsplit(url)
            if not (re.fullmatch(r'10\.\d{4,9}/\S+', doi) and doi not in batch
                    and STATES[status] == (row['http'], row['method'])
                    and row['content_type'].split(';', 1)[0].strip() == 'application/pdf'
                    and parsed.scheme == 'https' and parsed.hostname in ('link.springer.com','journals.plos.org')
                    and not (parsed.username or parsed.password)
                    and row['journal'].strip() and row['article_type'].strip()):
                raise ValueError(f'invalid verification row at CSV line {len(batch)+2}')
            batch[doi] = {k: row[k].strip() for k in ('journal','article_type','pdf_url','verification_status','method')}
            for k in ('title','authors','year','page_metadata_crossref'):
                batch[doi][k] = (row.get(k) or '').strip()
    return batch


def main(path):
    batch = read_batch(path)
    summary = Counter(v['verification_status'] for v in batch.values())
    recs = ingest.load_master()
    matched = added = 0
    for doi, row in batch.items():
        title = ingest.clean(row['title'],600)
        authors = ingest.clean(row['authors'],600)
        year = row['year'] if re.fullmatch(r'\d{4}', row['year']) else ''
        if doi not in recs:
            if not title:
                continue  # Preserve proof, not a blank card.
            recs[doi] = ingest.make_rec(doi,title,authors,row['journal'],'','','',row['page_metadata_crossref'],year,ingest.lang_of(title,authors),row['pdf_url'],'https://doi.org/'+doi,row['article_type'],'',False)
            added += 1
        r = recs[doi]
        if title:
            r[1] = title
            r[9] = ingest.lang_of(title,authors)
        if authors: r[2] = authors
        if year: r[8] = year
        if row['page_metadata_crossref'] and not r[7]: r[7] = row['page_metadata_crossref']
        r[3] = row['journal']
        r[10] = row['pdf_url']
        r[12] = row['article_type']
        matched += 1
    p = Path(ingest.ART) / 'egyptian-pdf-verification.json'
    result = { 'verified_range': summary['verified_range'], 'verified_headers_only': summary['verified_headers_only'],
               'catalog_matched': matched, 'catalog_added': added, 'catalog_pending_metadata': len(batch)-matched, 'records': batch }
    tmp = p.with_suffix('.stage')
    tmp.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    ingest.write_master(recs)
    os.replace(tmp, p)
    print(json.dumps({k:v for k,v in result.items() if k!='records'}))


if __name__ == '__main__':
    main(sys.argv[1])
