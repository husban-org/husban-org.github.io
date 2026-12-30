#!/usr/bin/env python3
"""Cache-bust the assets/ files referenced by index.html.

Run after editing anything in assets/ (CSS, JS, Ask data):

    python3 tools/stamp_assets.py

Every `assets/...` reference in index.html gets `?v=<hash>`, where <hash> is the first 10
hex digits of the file's SHA-256. A changed file gets a new URL, so browsers and CDNs
fetch it again, while unchanged files keep their cached copy.

assets/ask.js also loads assets/ask-data.json. It reads its own query string to version
that data file, so its hash covers both files.

It also sets the service worker's cache name in sw.js (`const SHELL = 'husban-shell-<hash>'`)
from the hash of all stamped assets. The service worker serves a cached copy of an assets/
URL, so a changed file must come with a new cache name, or old copies stay in use.
"""
import hashlib
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
INDEX = ROOT / 'index.html'

# files whose content changes the URL of another file
DEPENDS = {
    'assets/ask.js': ['assets/ask.js', 'assets/ask-data.json', 'assets/ask-manifest.json'],
    'assets/qva.js': ['assets/qva.js', 'assets/qva-data.json'],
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
    stamp_shell()


def stamp_shell():
    # One cache name for the whole set of stamped assets; it changes only when one of them changes.
    paths = sorted({p for deps in DEPENDS.values() for p in deps} | {p for p in refs_paths()})
    h = hashlib.sha256()
    for p in paths:
        h.update((ROOT / p).read_bytes())
    name = f"husban-shell-{h.hexdigest()[:10]}"
    sw = ROOT / 'sw.js'
    text = sw.read_text(encoding='utf-8')
    new, n = re.subn(r"const SHELL = '[^']*';", f"const SHELL = '{name}';", text)
    assert n == 1, 'sw.js: const SHELL line not found'
    if new != text:
        sw.write_text(new, encoding='utf-8')
        print('updated sw.js SHELL:', name)
    else:
        print('sw.js SHELL already:', name)


def refs_paths():
    html = INDEX.read_text(encoding='utf-8')
    return sorted(set(re.findall(r'(?:src|href)="(assets/[^"?]+)(?:\?[^"]*)?"', html)))


if __name__ == '__main__':
    main()
