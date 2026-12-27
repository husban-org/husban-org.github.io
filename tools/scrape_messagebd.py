#!/usr/bin/env python3
"""Refresh tools/messagebd/adesh_nisedh.json from https://messagebd.net/quranic-adesh-nisedh.

    python3 -I tools/scrape_messagebd.py

The site is an Inertia app. The list page embeds the topic list in its data-page JSON, and each
topic page /quranic-adesh-nisedh/<id> embeds that topic's adesh_list (type 1) and nished_list (type 2).
Only the JSON that the pages already ship is read; nothing else is requested. Run it rarely.
"""
import html
import json
import pathlib
import re
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tools' / 'messagebd' / 'adesh_nisedh.json'
BASE = 'https://messagebd.net/quranic-adesh-nisedh'
UA = 'Mozilla/5.0 (compatible; husban-index-snapshot)'


def page_props(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    raw = urllib.request.urlopen(req, timeout=60).read().decode('utf-8')
    m = re.search(r'data-page="([^"]+)"', raw)
    if not m:
        raise RuntimeError(f'no data-page in {url}')
    return json.loads(html.unescape(m.group(1)))['props']['data']


def main():
    cats = page_props(BASE)['categories']
    out = {}
    for c in cats:
        d = None
        for attempt in range(3):
            try:
                d = page_props(f"{BASE}/{c['id']}")
                break
            except Exception:
                time.sleep(2)
        if d is None:
            raise SystemExit(f"failed: topic {c['id']} {c['name']}")
        out[str(c['id'])] = {
            'category': d['category'],
            'adesh': d.get('adesh_list', []),
            'nished': d.get('nished_list', []),
        }
        time.sleep(0.3)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8')
    print('topics', len(out), 'written', OUT)


if __name__ == '__main__':
    main()
