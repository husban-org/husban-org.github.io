#!/usr/bin/env python3
"""Build the Husban topic-browser assets from the quranbn topics dataset.

Outputs two compact JSON files into quran/<asset-hash>/:
  qtopics.json  - 12 categories + 1856 topics (names, counts, hierarchy)
  qtreqs.json   - topic index -> [[surah, ayah], ...] verse references

Usage:
  python3 tools/build_topics_assets.py [dataset_dir] [output_dir]

dataset_dir defaults to ../quranbn-topics-dataset (or ~/quranbn-topics-dataset)
and must contain topics_catalog.json and quranbn_topics_dataset.json.
"""
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CATS_FILE = os.path.join(HERE, 'topics_categories.json')

# Reviewed additions and exclusions, keyed by the existing catalog topic.
VERSE_CORRECTIONS = {
    'Debts': {
        'add': [(2, 283)],
        'remove': [(4, 11), (4, 12)],  # Already indexed under inheritance.
    },
    'Divorce': {
        'add': [(2, 227)],
        'remove': [(58, 2), (58, 3), (58, 4), (58, 22)],
    },
    'Offspring, He bestows male and female, upon whom He wills': {
        'add': [(42, 50)],  # Continues the discussion in 42:49.
    },
    'Prayer': {
        'remove': [(1, ayah) for ayah in range(1, 8)],
    },
    'The disputing woman': {
        'add': [(58, 3), (58, 4)],  # Zihar and its expiation continue from 58:2.
    },
    'Usury (Riba)': {
        'remove': [(2, 280)],  # Debtor relief remains under Debts.
    },
}


def nfc(s):
    return unicodedata.normalize('NFC', str(s))


def find_dataset():
    for cand in (os.environ.get('QURANBN_DATASET_DIR'),
                 os.path.join(os.path.dirname(ROOT), 'quranbn-topics-dataset'),
                 os.path.expanduser('~/quranbn-topics-dataset')):
        if cand and os.path.isfile(os.path.join(cand, 'topics_catalog.json')):
            return cand
    raise SystemExit('dataset dir not found; pass it as the first argument')


def main():
    ds = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else find_dataset()
    out_dir = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.join(
        ROOT, 'quran', '60d0194731042b0b')

    catalog = json.load(open(os.path.join(ds, 'topics_catalog.json'), encoding='utf-8'))
    dataset = json.load(open(os.path.join(ds, 'quranbn_topics_dataset.json'), encoding='utf-8'))
    cats_src = json.load(open(CATS_FILE, encoding='utf-8'))

    by_key = {}
    for r in dataset:
        k = nfc(r['key'])
        if k in by_key:
            raise SystemExit('duplicate dataset key: ' + k)
        by_key[k] = r
    if len(catalog) != len(dataset):
        raise SystemExit('catalog/dataset size mismatch: %d vs %d' % (len(catalog), len(dataset)))

    topics = []
    index_by_key = {}
    for i, c in enumerate(catalog):
        k = nfc(c['k'])
        if k in index_by_key:
            raise SystemExit('duplicate catalog key: ' + k)
        r = by_key.get(k)
        if r is None:
            raise SystemExit('catalog key missing from dataset: ' + k)
        bn = nfc(c['bn'])
        if bn != nfc(r['topic_bn']) or c['cat'] != r['category']:
            raise SystemExit('catalog/dataset mismatch for %s: %r/%s vs %r/%s' % (
                k, bn, c['cat'], r['topic_bn'], r['category']))
        index_by_key[k] = i
        topics.append({
            'k': k,
            'bn': bn,
            'cat': c['cat'],
            'c': int(c.get('c') or 0),
            'sub': bool(c.get('sub')),
            'p': -1,
            'sc': 0,
        })

    # Parent of a sub-topic is its root key: the part before the first comma.
    # (Some sub-topics carry a different catalog category than their parent,
    # but the key prefix always resolves to a root topic.)
    for i, t in enumerate(topics):
        if not t['sub']:
            continue
        prefix = t['k'].split(',')[0].strip()
        pi = index_by_key.get(nfc(prefix))
        if pi is None or topics[pi]['sub'] or topics[pi]['k'] != prefix:
            raise SystemExit('sub-topic without a root parent: %s' % t['k'])
        t['p'] = pi
        topics[pi]['sc'] += 1
    for i, t in enumerate(topics):
        if not t['sub'] and topics[i]['sc'] != int(next(
                (c.get('sc') or 0) for c in catalog if nfc(c['k']) == t['k'])):
            raise SystemExit('sub-topic count mismatch for %s' % t['k'])

    # Category metadata (Bengali label/description/icon from quranbn.com,
    # English labels maintained in tools/topics_categories.json).
    counts = {}
    for t in topics:
        mc, tc = counts.get(t['cat'], (0, 0))
        counts[t['cat']] = (mc + (0 if t['sub'] else 1), tc + 1)
    cats = []
    for c in cats_src:
        mc, tc = counts.get(c['id'], (0, 0))
        cats.append({
            'id': c['id'], 'bn': nfc(c['bn']), 'en': c['en'],
            'sb': nfc(c['sb']), 'se': c['se'],
            'db': nfc(c['db']), 'de': c['de'],
            'ic': c['ic'], 'mc': mc, 'tc': tc,
        })
    if sorted(c['id'] for c in cats) != sorted(counts):
        raise SystemExit('category id set mismatch: %r vs %r' % (
            [c['id'] for c in cats], list(counts)))

    # Verse references per topic, in catalog order.
    missing_corrections = VERSE_CORRECTIONS.keys() - index_by_key.keys()
    if missing_corrections:
        raise SystemExit('reviewed topic keys missing from catalog: ' + ', '.join(sorted(missing_corrections)))
    refs = []
    total_refs = 0
    for t in topics:
        vs = by_key[t['k']]['verses']
        arr = []
        for v in vs:
            s, a = int(v['surah_id']), int(v['ayah_number'])
            if not (1 <= s <= 114 and 1 <= a <= 286):
                raise SystemExit('bad ref %s:%s in %s' % (s, a, t['k']))
            arr.append([s, a])
        correction = VERSE_CORRECTIONS.get(t['k'])
        if correction:
            reviewed = set(map(tuple, arr))
            reviewed.difference_update(correction.get('remove', ()))
            reviewed.update(correction.get('add', ()))
            arr = [list(ref) for ref in sorted(reviewed)]
            t['c'] = len(arr)
        if not arr:
            raise SystemExit('topic without verses: ' + t['k'])
        total_refs += len(arr)
        refs.append(arr)

    # Strip build-only helper fields from topics.
    for t in topics:
        t['bn'] = t['bn'].replace('মুহাম্মাদ ﷺ', 'মুহাম্মাদ (আ)')
        del t['sub']

    os.makedirs(out_dir, exist_ok=True)
    p1 = os.path.join(out_dir, 'qtopics.json')
    p2 = os.path.join(out_dir, 'qtreqs.json')
    with open(p1, 'w', encoding='utf-8') as f:
        json.dump({'v': 1, 'cats': cats, 'topics': topics}, f, ensure_ascii=False, separators=(',', ':'))
    with open(p2, 'w', encoding='utf-8') as f:
        json.dump(refs, f, ensure_ascii=False, separators=(',', ':'))

    roots = sum(1 for t in topics if t['p'] < 0)
    subs = len(topics) - roots
    print('categories: %d | topics: %d (roots %d, sub-topics %d) | refs: %d' % (
        len(cats), len(topics), roots, subs, total_refs))
    print('%s: %.1f KB' % (p1, os.path.getsize(p1) / 1024))
    print('%s: %.1f KB' % (p2, os.path.getsize(p2) / 1024))


if __name__ == '__main__':
    main()
