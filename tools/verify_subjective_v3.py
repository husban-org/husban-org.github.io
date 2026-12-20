#!/usr/bin/env python3
"""Verify every subjective v3 source link against the Quran text.

For each link (topic -> verse) that had no explicit editorial decision, this
records evidence and a verdict:
  * title     - the topic title shares a content stem with the verse translation
  * range     - the verse is adjacent to another verse linked to the same topic
  * cross     - the same verse is linked to the same target from the other source
A link with evidence stays; a link with none is flagged for manual review.
Old catalog links are baseline: they stay unless the reviewer drops them.
"""

import json
from collections import Counter, defaultdict
from pathlib import Path
import unicodedata

import build_subjective_v3 as B

OLD = Path('/home/shaan/backup_live_1856')
NEW = Path('/home/shaan/husban-topics-v2-dataset')
OUT = Path('/home/shaan/quran-subjective-dataset-v3')

SUFFIXES = ('গুলোর', 'গুলির', 'গুলো', 'গুলি', 'দের', 'দিগের', 'য়ের', 'ের', 'য়ে', 'য়ে', 'রা', 'তে', 'কে', 'টি', 'টা', 'ই', 'ে', 'র', 'য়')
STOP = {'ও', 'এবং', 'যে', 'যা', 'এই', 'সেই', 'না', 'নেই', 'আবার', 'জন্য', 'থেকে', 'মধ্যে', 'প্রতি', 'সব', 'কোনো', 'কিছু', 'হয়', 'হবে', 'হয়েছে', 'করে', 'কর', 'করেছেন', 'বলেন', 'বলেছেন', 'দিলেন', 'এক', 'একটি', 'একটা', 'তার', 'তিনি', 'আল্লাহর', 'সে', 'তারা', 'আপনি', 'আপনার', 'আমি', 'আমরা', 'তোমরা', 'তোমার', 'কি', 'কী', 'যারা', 'তাতে', 'এতে', 'সেখানে', 'এখানে', 'নিশ্চয়', 'নিশ্চয়ই', 'অবশ্যই', 'যেন', 'কারণ', 'কিন্তু', 'অথবা', 'বা', 'সাথে', 'দিকে', 'উপর', 'নিচে', 'আগে', 'পরে', 'কাছে', 'মতো', 'হিসাবে', 'দ্বারা', 'ছাড়া', 'ব্যতীত', 'অন্তর্ভুক্ত', 'লোকদের', 'লোকেরা', 'মানুষের', 'মানুষ', 'কিতাব', 'আয়াত', 'বিষয়', 'এবং'}


def stem(token):
    token = unicodedata.normalize('NFC', token)
    for suffix in SUFFIXES:
        if token.endswith(suffix) and len(token) - len(suffix) >= 3:
            return token[:-len(suffix)]
    return token


def tokens(text):
    words = []
    for raw in text.lower().split():
        cleaned = ''.join(ch for ch in raw if '\u0980' <= ch <= '\u09ff' or ch.isalnum())
        if not cleaned:
            continue
        if cleaned in STOP:
            continue
        s = stem(cleaned)
        if s in STOP or len(s) < 3:
            continue
        words.append(s)
    return words


def title_tokens(title):
    return {t for t in tokens(title) if len(t) >= 3}


def shared(title_set, verse_set):
    hits = set()
    for t in title_set:
        for v in verse_set:
            if t == v or v.startswith(t) or t.startswith(v):
                if min(len(t), len(v)) >= 3:
                    hits.add(t)
                    break
    return hits


def key_of(ref):
    return f'{ref[0]}:{ref[1]}'


def main():
    corpus = {s: B.load(B.QURAN / f'{s}.json')['t'] for s in range(1, 115)}
    all_verses = {(s, v) for s, rows in corpus.items() for v in range(1, len(rows) + 1)}
    verse_text = {(s, i + 1): ' '.join(str(x) for x in row) if isinstance(row, list) else str(row)
                  for s, rows in corpus.items() for i, row in enumerate(rows)}
    old_catalog = B.load(OLD / 'qtopics.json.bak')
    new_catalog = B.load(NEW / 'topics.json')
    old = B.inventory(old_catalog, B.load(OLD / 'qtreqs.json.bak'), all_verses, 'old')
    new = B.inventory(new_catalog, B.load(NEW / 'refs.json'), all_verses, 'new')
    decisions = B.load(B.TOOLS / 'subjective_v3_review.json')
    editorial = decisions['topics']
    source_notes = decisions['new_source_exclusions']
    source_exclusions = {k: B.parse_refs(n.get('refs', '')) for k, n in source_notes.items()}
    matches = B.proposals(old, new, decisions['aliases'])

    title_cache = {}
    def title_set(name):
        if name not in title_cache:
            title_cache[name] = title_tokens(name)
        return title_cache[name]

    old_links = []   # (topic_key, ref, baseline_verses)
    for key, (topic, verses, _) in old.items():
        entry = editorial.get(key, {})
        decided = set().union(*[B.parse_refs(entry.get(s, '')) for s in B.STATUSES[:-1]]) if entry else set()
        candidates = defaultdict(set)
        old_links.append((key, topic, verses - decided, decided))
    # candidates for old targets come from the new source below
    cand = defaultdict(set)
    cand_type = {}
    for key, (topic, verses, _) in new.items():
        target, match_type = matches[key]
        if target is not None:
            for ref in verses - source_exclusions.get(key, set()):
                cand[target].add(ref)
                cand_type.setdefault((target, ref), set()).add(match_type)
    for target, move in decisions['reassignments'].items():
        for ref in B.parse_refs(move['refs']):
            cand[target].add(ref)
            cand_type.setdefault((target, ref), set()).add('reassignment')

    evidence = []
    for key, topic, baseline, decided in old_links:
        tset = title_set(topic['bn'])
        linked = baseline | cand[key]
        by_surah = defaultdict(set)
        for ref in linked:
            by_surah[ref[0]].add(ref[1])
        def near(ref):
            return ref[1] - 1 in by_surah[ref[0]] or ref[1] + 1 in by_surah[ref[0]]
        for ref in sorted(baseline):
            vset = set(tokens(verse_text[ref]))
            hits = shared(tset, vset)
            evidence.append({'side': 'old', 'topic': key, 'ref': ref, 'kind': 'baseline',
                             'title': bool(hits), 'range': near(ref), 'cross': ref in cand[key],
                             'hits': sorted(hits)[:5]})
        for ref in sorted(cand[key] - baseline):
            vset = set(tokens(verse_text[ref]))
            hits = shared(tset, vset)
            evidence.append({'side': 'new', 'topic': key, 'ref': ref, 'kind': ','.join(sorted(cand_type[(key, ref)])),
                             'title': bool(hits), 'range': near(ref), 'cross': ref in baseline,
                             'hits': sorted(hits)[:5]})
    # unmatched / matched source topics: verify the source's own links
    for key, (topic, verses, invalid) in new.items():
        target, match_type = matches[key]
        if target is not None:
            continue
        tset = title_set(topic['bn'])
        by_surah = defaultdict(set)
        for ref in verses:
            by_surah[ref[0]].add(ref[1])
        for ref in sorted(verses):
            vset = set(tokens(verse_text[ref]))
            hits = shared(tset, vset)
            evidence.append({'side': 'new', 'topic': key, 'ref': ref, 'kind': match_type,
                             'title': bool(hits),
                             'range': ref[1] - 1 in by_surah[ref[0]] or ref[1] + 1 in by_surah[ref[0]],
                             'cross': False, 'hits': sorted(hits)[:5]})

    counts = Counter()
    for e in evidence:
        counts[(e['side'], e['kind'], e['title'], e['range'])] += 1
    print('links checked:', len(evidence))
    for k, n in sorted(counts.items(), key=lambda x: (-x[1], x[0])):
        print(k, n)
    weak = [e for e in evidence if not e['title'] and not e['range'] and not e['cross']]
    print('flagged (no evidence):', len(weak), Counter((e['side'], e['kind']) for e in weak))
    OUT.joinpath('verification-evidence.json').write_text(
        json.dumps({'counts': {str(k): n for k, n in counts.items()}, 'links': [
            {**e, 'ref': list(e['ref'])} for e in evidence]}, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print('written', OUT / 'verification-evidence.json')


if __name__ == '__main__':
    main()
