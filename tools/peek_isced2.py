import json

BASE = '/downloads/alfihrist'
d = json.load(open(BASE + '/data/isced.json', encoding='utf-8'))
tax = d['taxonomy']
counts = d['counts']
print('taxonomy levels:', {k: len(v) for k, v in tax.items()})
print('counts families:', {k: len(v) for k, v in counts.items()})
k0 = 'theses'
sample = list(counts[k0].items())[:5]
print('sample counts[theses]:', sample)
print('broad sample:', list(tax['broad'].items())[:5] if isinstance(tax['broad'], dict) else str(tax['broad'])[:200])
