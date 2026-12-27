import gzip

def iter_records(path, spool=None):
    """Yield each object of the top-level "records" array as text."""
    out = open(spool, 'w', encoding='utf-8') if spool else None
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        buf = ''
        started = False
        while True:
            chunk = f.read(1 << 20)
            eof = not chunk
            if chunk:
                buf += chunk
            if not started:
                i = buf.find('"records"')
                if i < 0:
                    if eof: return
                    continue
                j = buf.find('[', i)
                if j < 0:
                    if eof: return
                    continue
                buf = buf[j + 1:]
                started = True
            k = 0; n = len(buf); depth = 0; instr = False; esc = False; start = None
            done = []
            while k < n:
                c = buf[k]
                if instr:
                    if esc: esc = False
                    elif c == '\\': esc = True
                    elif c == '"': instr = False
                else:
                    if c == '"': instr = True
                    elif c == '{':
                        if depth == 0: start = k
                        depth += 1
                    elif c == '}':
                        depth -= 1
                        if depth == 0 and start is not None:
                            done.append(buf[start:k + 1]); start = None
                    elif c == ']' and depth == 0:
                        buf = ''
                        for o in done:
                            if out: out.write(o + '\n')
                            yield o
                        if out: out.close()
                        return
                k += 1
            for o in done:
                if out: out.write(o + '\n')
                yield o
            buf = buf[start:] if start is not None else ''
            if eof:
                if out: out.close()
                return

