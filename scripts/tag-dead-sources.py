#!/usr/bin/env python3
"""Tag records from sources proven dead so the build can keep them out of the site."""
import gzip, json, os, tempfile

DEAD = json.load(open('data/dead-sources.json'))['sources']


def main():
    import importlib.util
    spec = importlib.util.spec_from_file_location('m', 'scripts/merge-ummto-final.py')
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    it = m.records('data/master/theses.json.gz'); meta = next(it)
    fd, spool = tempfile.mkstemp(prefix='dead-', dir='/tmp', text=True)
    tagged = 0; n = 0
    with os.fdopen(fd, 'w', encoding='utf-8') as out:
        for r in it:
            n += 1
            if (r.get('source') or '') in DEAD:
                r['dead_source'] = True
                tagged += 1
            out.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
    fd, stage = tempfile.mkstemp(prefix='theses.dead-', suffix='.stage', dir='data/master')
    os.close(fd)
    with gzip.open(stage, 'wt', encoding='utf-8', compresslevel=5) as out, open(spool, encoding='utf-8') as s:
        out.write('{"meta":' + json.dumps(meta, ensure_ascii=False) + ',"records":[')
        for i, line in enumerate(s):
            out.write((',' if i else '') + line.rstrip('\n'))
        assert i + 1 == n == meta['count']
        out.write(']}')
    os.replace(stage, 'data/master/theses.json.gz'); os.unlink(spool)
    print(json.dumps({'records': n, 'tagged_dead_source': tagged}))


if __name__ == '__main__':
    main()
