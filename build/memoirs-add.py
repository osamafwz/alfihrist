import gzip, json, os, shutil, time

MASTER = 'data/master/books/books.jsonl.gz'
BK = MASTER + '.bak-memoirs-' + time.strftime('%Y%m%d-%H%M%S')

rows = [
    ["kb-20241117_20241117_0715", "مذكرات مارجريت تاتشر", "مارجريت تاتشر", "", "", "", "ar", "1097",
     "مذكرات / سيرة ذاتية", "https://archive.org/details/20241117_20241117_0715",
     "https://archive.org/download/20241117_20241117_0715/%D9%85%D8%A7%D8%B1%D8%AC%D8%B1%D9%8A%D8%AA%20%D8%AA%D8%A7%D8%AA%D8%B4%D8%B1.pdf",
     "", "archive.org", "64731083", ""],
    ["kb-elshandawily5641", "إذا كان هذا إنسانًا", "بريمو ليفي", "", "", "", "ar", "354",
     "مذكرات / سيرة ذاتية", "https://archive.org/details/elshandawily5641",
     "https://archive.org/download/elshandawily5641/%D8%A7%D8%B0%D8%A7%20%D9%83%D8%A7%D9%86%20%D9%87%D8%B0%D8%A7%20%D8%A7%D9%86%D8%B3%D8%A7%D9%86%D8%A7%20-%20%D8%A8%D8%B1%D9%8A%D9%85%D9%88%20%D9%84%D9%8A%D9%81%D9%8A.pdf",
     "", "archive.org", "7108791", ""],
    ["kb-htchamani_gmail_20150728", "قصة حياتي — سيرة ذاتية", "شارلي شابلن", "", "", "", "ar", "450",
     "مذكرات / سيرة ذاتية", "https://archive.org/details/htchamani_gmail_20150728",
     "https://archive.org/download/htchamani_gmail_20150728/%D9%82%D8%B5%D8%A9%20%D8%AD%D9%8A%D8%A7%D8%AA%D9%8A%20%D8%B3%D9%8A%D8%B1%D8%A9%20%D8%B0%D8%A7%D8%AA%D9%8A%D8%A9%20%D9%84%D9%80%20%D8%B4%D8%A7%D8%B1%D9%84%D9%8A%20%D8%B4%D8%A7%D8%A8%D9%84%D9%86.pdf",
     "", "archive.org", "8814446", ""],
    ["kb-20220304_20220304_1259", "خروتشوف بتذكر", "نيكيتا خروتشوف", "", "", "", "ar", "320",
     "مذكرات / سيرة ذاتية", "https://archive.org/details/20220304_20220304_1259",
     "https://archive.org/download/20220304_20220304_1259/%D8%AE%D8%B1%D9%88%D8%B4%D9%88%D9%81%20%D8%A8%D8%AA%D8%B0%D9%83%D8%B1%20-%20%D9%85%D9%82%D8%AF%D9%85%D8%A9%20%D9%88%D8%AA%D8%B9%D9%84%D9%8A%D9%82%20%D9%88%D9%85%D9%84%D8%A7%D8%AD%D8%B8%D8%A7%D8%AA%20%D8%A5%D8%AF%D9%88%D8%A7%D8%B1%20%D9%83%D8%B1%D8%A7%D9%86%D8%B4%D9%83%D9%88.pdf",
     "", "archive.org", "153463679", ""],
    ["kb-kutubypdf-050XJWtaRYaYW1z", "وقفة قبل المنحدر", "علاء الديب", "", "", "", "ar", "95",
     "مذكرات / سيرة ذاتية", "https://file.kutubypdf.com/s/wyDFX2YJs3eCkGz/download/050XJWtaRYaYW1z.pdf",
     "https://file.kutubypdf.com/s/wyDFX2YJs3eCkGz/download/050XJWtaRYaYW1z.pdf",
     "", "kutubypdf", "1793810", ""],
]

# تأكد إن مفيش id مكرر قبل الإضافة
existing = set()
with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        try:
            existing.add(json.loads(line)[0])
        except Exception:
            continue
new = [r for r in rows if r[0] not in existing]
print('rows_to_add', len(new), 'skipped_existing', len(rows) - len(new))

if new:
    shutil.copy2(MASTER, BK)
    tmp = MASTER + '.tmp'
    with gzip.open(MASTER, 'rt', encoding='utf-8') as src, gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as dst:
        for line in src:
            dst.write(line)
        for r in new:
            dst.write(json.dumps(r, ensure_ascii=False) + '\n')
    os.replace(tmp, MASTER)
    print('appended', len(new), 'backup', BK)
    with gzip.open(MASTER, 'rt', encoding='utf-8') as f:
        n = sum(1 for _ in f)
    print('master_rows_now', n)
