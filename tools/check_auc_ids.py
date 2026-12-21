import gzip, json, sys

m = json.load(gzip.open('/downloads/alfihrist/data/books/idmap.json.gz', 'rt'))
keys = list(m.keys())
print('idmap_entries', len(keys))
auc = [k for k in keys if k.startswith('auc') or 'fount' in k]
print('auc_like', len(auc))
print('sample', auc[:10])
