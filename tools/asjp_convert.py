import csv, sys

out = sys.argv[1]
files = sys.argv[2:]
cols = ['doi', 'title', 'authors', 'journal', 'issn', 'volume', 'issue', 'pages', 'year',
        'abstract', 'pdf_url', 'landing_url', 'type', 'citations']
n = 0
with open(out, 'w', encoding='utf-8', newline='') as w:
    wr = csv.DictWriter(w, fieldnames=cols)
    wr.writeheader()
    for f in files:
        for r in csv.DictReader(open(f, encoding='utf-8-sig')):
            wr.writerow({
                'doi': (r.get('doi') or '').strip(),
                'title': r.get('title') or '',
                'authors': r.get('authors') or '',
                'journal': r.get('journal') or '',
                'issn': r.get('issn') or '',
                'volume': r.get('volume') or '',
                'issue': r.get('issue') or '',
                'pages': r.get('pages') or '',
                'year': r.get('year') or '',
                'abstract': r.get('abstract') or '',
                'pdf_url': r.get('pdf_url') or '',
                'landing_url': r.get('url') or '',
                'type': 'journal-article',
                'citations': '',
            })
            n += 1
print('converted_rows', n, '->', out)
