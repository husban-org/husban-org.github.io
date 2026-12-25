#!/usr/bin/env python3
"""Build assets/amr-nahi.json: verse index for আদেশ, নিষেধ, করনীয়, বর্জনীয়, উপদেশ.

    python3 -I tools/build_amr_nahi.py

Source: quran/60d0194731042b0b/<surah>.json (Arabic with harakat per word, Bangla per verse).

Tags
  নিষেধ (nahi, direct prohibition)  : لا + verb in jussive (ends in sukun or -وا), not indicative.
  আদেশ (amr, direct command)        : imperative form, detected from harakat and wasl alif.
                                      Heuristic: noisy, every hit is marked method "auto".
  উপদেশ (advice)                    : curated, from the source verses named in ADVICE below.
  করনীয় / বর্জনীয় (indirect)        : not produced yet. Needs a human-reviewed pass.

Every automatic tag carries method "auto" so the UI can say it is not reviewed.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
QURAN_DIR = ROOT / 'quran' / '60d0194731042b0b'
OUT = ROOT / 'assets' / 'amr-nahi.json'

# Luqman's advice to his son: 31:13 introduces it, 31:13-19 is the counsel.
ADVICE = {
    (31, n): 'লুকমানের পুত্রকে উপদেশ'
    for n in range(13, 20)
}

HARAKAT = re.compile(r'[\u064B-\u065F\u0670\u06D6-\u06ED\u0653]')
ARABIC = re.compile(r'[\u0600-\u06FF]')
TATWEEL = '\u0640'
SUKUN = '\u0652'
WASL = '\u0671'


def base(word):
    """Letters only: no harakat, no tatweel, alif wasl folded into alif."""
    w = HARAKAT.sub('', word).replace(TATWEEL, '')
    return w.replace(WASL, '\u0627').replace('\u0622', '\u0627')


def ends_sukun(word):
    return word.rstrip().endswith(SUKUN)


def ends_waw_alif(word):
    b = base(word)
    return b.endswith('وا')


def verse_words(flat):
    """The chunk stores Arabic and Bangla in one flat list. Keep only Arabic tokens."""
    return [t for t in flat if isinstance(t, str) and ARABIC.search(t) and not re.search(r'[\u0980-\u09FF]', t)]


def is_nahi(words):
    hits = []
    for i in range(len(words) - 1):
        w, nxt = words[i], words[i + 1]
        b = base(w)
        if b not in ('لا', 'ولا', 'فلا'):
            continue
        nb = base(nxt)
        if not nb or nb[0] not in ('ت', 'ي'):
            continue
        # indicative verbs end in a vowel with nun (تَفْعَلُونَ), jussive has sukun or -وا
        if ends_waw_alif(nxt) or ends_sukun(nxt):
            hits.append(i)
    return hits


IMPERATIVE_BLOCK = {'الم', 'ان', 'لن', 'لم', 'ام', 'اما'}


RELATIVE_BEFORE = {'الذين', 'الذي', 'التي', 'من', 'ما', 'ان', 'لن', 'لم'}


def is_amr(words):
    hits = []
    for i, w in enumerate(words):
        b = base(w)
        if b == 'قل' and w.rstrip().endswith('ْ'):
            hits.append(i)
            continue
        core = b[1:] if b[:1] in ('و', 'ف') else b
        if not core or core[0] != 'ا':
            continue
        if core in IMPERATIVE_BLOCK or len(core) <= 2:
            continue
        # definite nouns (ٱلۡمَلَؤُاْ) and perfect verbs after a relative pronoun (ٱلَّذِينَ ٱتَّخَذُواْ)
        if core.startswith('ال') or (i > 0 and base(words[i - 1]) in RELATIVE_BEFORE):
            continue
        # imperative plural: ...وا with no alif after the first letter (اعْبُدُوا, أَقِيمُوا)
        if ends_waw_alif(w) and 'ا' not in core[1:-2]:
            hits.append(i)
            continue
        # imperative singular with sukun (ٱعْبُدْ, ٱسْمَعْ)
        if ends_sukun(w) and not core.endswith('ال'):
            hits.append(i)
    return hits


TOPICS_DIR = QURAN_DIR
CATEGORIES = ['আদেশ', 'নিষেধ', 'উপদেশ']  # করনীয় / বর্জনীয় হবে পর্যালোচনার পর


def build_groups(rows):
    """Group each category's verses under a topic heading.

    Topic sources: quran/60d0194731042b0b/qtopics.json (title, `bn`) and qtreqs.json
    (direct verse refs per topic, same index). Each verse is put under ONE primary topic,
    the topic that matches the most verses of that category. Topics with 2+ verses get a
    heading; the rest are collected under "অন্যান্য" (t = None).
    """
    topics = json.loads((TOPICS_DIR / 'qtopics.json').read_text(encoding='utf-8'))['topics']
    reqs = json.loads((TOPICS_DIR / 'qtreqs.json').read_text(encoding='utf-8'))
    direct = {}
    for i, r in enumerate(reqs):
        for s, n in r.get('direct', []):
            direct.setdefault((s, n), []).append(i)
    result = {}
    for cat in CATEGORIES:
        members = [r for r in rows if cat in r['tags']]
        if not members:
            result[cat] = []
            continue
        topic_count = {}
        for r in members:
            for i in set(direct.get((r['s'], r['n']), [])):
                topic_count[i] = topic_count.get(i, 0) + 1
        by_topic = {}
        other = []
        for r in members:
            cands = direct.get((r['s'], r['n']), [])
            if not cands:
                other.append((r['s'], r['n']))
                continue
            best = max(cands, key=lambda i: (topic_count[i], -i))
            by_topic.setdefault(best, []).append((r['s'], r['n']))
        blocks = []
        for i, refs in by_topic.items():
            if len(refs) < 2:
                other.extend(refs)
                continue
            blocks.append({'t': topics[i]['bn'], 'v': sorted(refs)})
        blocks.sort(key=lambda b: (-len(b['v']), b['t']))
        if other:
            blocks.append({'t': None, 'v': sorted(other)})
        result[cat] = [{'t': b['t'], 'v': [f'{s}:{n}' for s, n in b['v']]} for b in blocks]
    return result


def main():
    out = []
    for s in range(1, 115):
        path = QURAN_DIR / f'{s}.json'
        if not path.exists():
            sys.exit(f'missing {path}')
        d = json.loads(path.read_text(encoding='utf-8'))
        verses_ar = d['x']
        verses_bn = d['t']
        if len(verses_ar) != len(verses_bn):
            sys.exit(f'surah {s}: verse count differs')
        for n, (ar_plain, bn) in enumerate(zip(verses_ar, verses_bn), start=1):
            words = verse_words(d['w'][n - 1]) if d.get('w') else []
            tags = {}
            if words:
                if is_nahi(words):
                    tags['নিষেধ'] = 'auto'
                if is_amr(words):
                    tags['আদেশ'] = 'auto'
            if (s, n) in ADVICE:
                tags['উপদেশ'] = 'reviewed'
            if not tags:
                continue
            out.append({
                's': s,
                'n': n,
                'ar': ' '.join(words) if words else ar_plain,
                'bn': bn,
                'tags': tags,
            })
    counts = {}
    for row in out:
        for t in row['tags']:
            counts[t] = counts.get(t, 0) + 1
    groups = build_groups(out)
    payload = {
        'source': 'quran/60d0194731042b0b',
        'categories': CATEGORIES,
        'counts': counts,
        'groups': groups,
        'verses': out,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('written', OUT, 'verses', len(out), 'counts', counts)


if __name__ == '__main__':
    main()
