#!/usr/bin/env python3
"""يشيل الأسماء المحظورة من نصوص الرسائل (ملخص/عنوان) بدون حذف السجل — استبدال نصي.

يشتغل كتيّار على gzip عشان الملف كبير (٢١٠ ميجا مضغوط).
"""
import gzip, os, re, shutil, sys, time

ROOT = '/downloads/alfihrist2'
PATH = os.path.join(ROOT, 'data', 'master', 'theses.json.gz')
DRY = '--dry' in sys.argv

REPL = [
    (re.compile('نوال[\\s\\u00a0]*السعداو[ىي]?'), 'أحد الكتّاب'),
    (re.compile('نوال[\\s\\u00a0]*سعداو[ىي]?'), 'أحد الكتّاب'),
    (re.compile('فرج[\\s\\u00a0]*فود[ةه]'), 'أحد الكتّاب'),
    (re.compile('سيد[\\s\\u00a0]*القمن[ىي]'), 'أحد الكتّاب'),
    (re.compile('سعد[\\s\\u00a0]*الدين[\\s\\u00a0]*الهلال[ىي]'), 'أحد الكتّاب'),
]

src = gzip.open(PATH, 'rb')
dec_text = src
tmp = PATH + '.tmp'
out = None if DRY else gzip.open(tmp, 'wb', compresslevel=6)
buf = b''
total = 0
n = 0
CH = 1 << 22
while True:
    chunk = src.read(CH)
    if not chunk:
        break
    data = buf + chunk
    # احتفظ بذيل آمن (٤٠٠٠ بايت) لتغطية الأنماط اللي على حدود القطع
    cut = len(data) - 4000
    if cut <= 0:
        buf = data
        continue
    piece = data[:cut]
    buf = data[cut:]
    try:
        text = piece.decode('utf-8', 'surrogateescape')
    except Exception:
        text = piece.decode('utf-8', 'replace')
    new = text
    for rx, rep in REPL:
        new, k = rx.subn(rep, new)
        n += k
    if out:
        out.write(new.encode('utf-8', 'surrogateescape'))
    total += len(piece)
tail = buf.decode('utf-8', 'surrogateescape')
for rx, rep in REPL:
    tail, k = rx.subn(rep, tail)
    n += k
if out:
    out.write(tail.encode('utf-8', 'surrogateescape'))
    out.close()
src.close()
print('replaced', n, 'occurrences in', total, 'bytes', '(dry)' if DRY else '')
if not DRY and n:
    shutil.copy2(PATH, PATH + '.bak-scrub-' + time.strftime('%Y%m%d-%H%M%S'))
    os.replace(tmp, PATH)
    print('written', PATH)
elif not DRY:
    os.remove(tmp)
    print('nothing to replace — master untouched')
