#!/usr/bin/env python3
"""قانون المولى الدائم: قائمة حظر أسماء — تُطبَّق في كل بناء وعلى كل إدخال جديد.

المصدر: data/blocklist.json  (name_regex + ids + urls)
المحظور: «نوال السعداوي» و«سعد الدين الهلالي» فقط. اللقب لوحده (الهلالي/السعداوي) مش محظور.
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, 'data', 'blocklist.json')
_cache = {}


def load():
    if _cache:
        return _cache
    try:
        d = json.load(open(PATH, encoding='utf-8'))
    except Exception:
        d = {}
    pats = d.get('name_regex') or []
    _cache['re'] = re.compile('|'.join(pats)) if pats else None
    _cache['ids_by_family'] = {k: set(v) for k, v in (d.get('ids_by_family') or {}).items()}
    _cache['ids'] = set().union(*_cache['ids_by_family'].values()) if _cache['ids_by_family'] else set()
    _cache['urls'] = set(d.get('urls') or [])
    hosts = set(str(h).lower() for h in (d.get('hosts') or []) if h)
    _cache['hosts_only'] = re.compile('|'.join(re.escape(h) for h in hosts)) if hosts else None
    for u in _cache['urls']:
        p = u.split('/')
        if len(p) > 2:
            hosts.add(p[2].lower())
    _cache['hostre'] = re.compile('|'.join(re.escape(h) for h in hosts)) if hosts else None
    return _cache


def blocked_text(*vals):
    b = load()
    if not b['re']:
        return False
    return any(v and b['re'].search(str(v)) for v in vals)


def blocked_id(i):
    return str(i or '').strip() in load()['ids']


def blocked_url(*vals):
    b = load()
    return any(v and str(v).strip() in b['urls'] for v in vals)


def blocked_host(*vals):
    """حجب على مستوى المضيف: الدومينات المكتوبة صريح في hosts (luxor.gov.eg …) بس."""
    b = load()
    if not b.get('hosts_only'):
        return False
    return any(v and b['hosts_only'].search(str(v)) for v in vals)


def blocked_line(line):
    """فحص سريع لسطر JSON خام: اسم محظور أو رابط محظور أو id محظور."""
    b = load()
    if b['re'] and b['re'].search(line):
        return 'name'
    if b['hostre'] and b['hostre'].search(line):
        for u in b['urls']:
            if u in line:
                return 'url'
    if b['ids']:
        head = line[:140]
        for i in b['ids']:
            if '"%s"' % i in head:
                return 'id'
    return ''
