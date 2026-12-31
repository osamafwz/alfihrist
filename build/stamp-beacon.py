#!/usr/bin/env python3
# يحقن سكربت Cloudflare Web Analytics (beacon) قبل </body> في كل صفحات HTML الحقيقية.
# لا يمسّ صفحات إعادة التوجيه في thesis/ (stubs) ولا ملفات البيانات.
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = '9fd57f338b1b45b494280feaf9ad9aae'
SNIPPET = ("<!-- Cloudflare Web Analytics --><script type='module' "
           "src='https://static.cloudflareinsights.com/beacon.min.js' "
           "data-cf-beacon='{\"token\": \"" + TOKEN + "\"}'></script>"
           "<!-- End Cloudflare Web Analytics -->")


def targets():
    out = []
    # admin.html ملك المثبّت — ممنوع نضيف فيه أي حاجة
    SKIP = {'admin.html', '_live_q.html', 'topics.html'}
    for f in sorted(os.listdir(ROOT)):
        if f.endswith('.html') and f not in SKIP and not f.startswith(('google', 'preview')):
            out.append(os.path.join(ROOT, f))
    for d in ('rec', 'uni', 'isced'):
        p = os.path.join(ROOT, d)
        if os.path.isdir(p):
            for f in sorted(os.listdir(p)):
                if f.endswith('.html'):
                    out.append(os.path.join(p, f))
    return out


def main():
    stamped = skipped = missing = 0
    for path in targets():
        with open(path, encoding='utf-8') as f:
            html = f.read()
        if 'cloudflareinsights.com' in html:
            # توكن قديم؟ يُستبدل بالجديد بدل تخطيه (وإلا فضل العدّاد القديم للأبد)
            fixed = re.sub(r'"token": "[0-9a-f]+"', '"token": "' + TOKEN + '"', html)
            if fixed != html:
                with open(path, 'w', encoding='utf-8') as f:
                    f.write(fixed)
                stamped += 1
            else:
                skipped += 1
            continue
        i = html.rfind('</body>')
        if i < 0:
            missing += 1
            continue
        html = html[:i] + SNIPPET + html[i:]
        with open(path, 'w', encoding='utf-8') as f:
            f.write(html)
        stamped += 1
    print(f'beacon: stamped={stamped} already={skipped} no_body={missing}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
