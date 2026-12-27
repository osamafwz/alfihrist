import gzip, json, glob, os

fs = sorted(glob.glob('/downloads/alfihrist/data/isced/*.json.gz'))
print('files', len(fs))
if not fs:
    raise SystemExit
with gzip.open(fs[0], 'rt', encoding='utf-8') as f:
    d = json.load(f)
print('type', type(d).__name__)
s = json.dumps(d, ensure_ascii=False)
print(s[:500])
