#!/usr/bin/env python3
"""Cache-bust the assets/ files referenced by index.html.

Run after editing anything in assets/ (CSS, JS, Ask data):

    python3 tools/stamp_assets.py

Every `assets/...` reference in index.html gets `?v=<hash>`, where <hash> is the first 10
hex digits of the file's SHA-256. A changed file gets a new URL, so browsers and CDNs
fetch it again, while unchanged files keep their cached copy.

assets/ask.js also loads assets/ask-data.json. It reads its own query string to version
that data file, so its hash covers both files.
"""
import hashlib
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
INDEX = ROOT / 'index.html'

# files whose content changes the URL of another file
DEPENDS = {
    'assets/ask.js': ['assets/ask.js', 'assets/ask-data.json'],
}


def digest(paths):
    h = hashlib.sha256()
    for p in paths:
        h.update((ROOT / p).read_bytes())
    return h.hexdigest()[:10]


def main():
    html = INDEX.read_text(encoding='utf-8')
    refs = []

    def repl(m):
        path = m.group(2)
        assert (ROOT / path).is_file(), f'missing asset: {path}'
        v = digest(DEPENDS.get(path, [path]))
        refs.append(f'{path}?v={v}')
        return f'{m.group(1)}{path}?v={v}{m.group(3)}'

    new = re.sub(r'((?:src|href)=")(assets/[^"?]+)(?:\?v=[^"]*)?(")', repl, html)
    if new != html:
        INDEX.write_text(new, encoding='utf-8')
        print('updated index.html')
    else:
        print('index.html already up to date')
    for r in refs:
        print('  ', r)


if __name__ == '__main__':
    main()
