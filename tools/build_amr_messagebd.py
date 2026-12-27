#!/usr/bin/env python3
"""Build assets/amr-nahi.json from the messagebd.net snapshot (আদেশ-নিষেধ তালিকা).

    python3 -I tools/build_amr_messagebd.py

Inputs
  tools/messagebd/adesh_nisedh.json   snapshot made by tools/scrape_messagebd.py
                                      (90 topics; each has adesh_list and nished_list)
  quran/60d0194731042b0b/<surah>.json  Arabic and Bangla text of each verse (the app's own)

Rules
  type 1 in the snapshot  -> আদেশ
  type 2 in the snapshot  -> নিষেধ
  every verse key used by a rule (e.g. "17:23") becomes one index row
  উপদেশ: curated tag on Luqman's advice (31:13-19). Each advice verse also sits in আদেশ or নিষেধ
         by its own wording, under the heading ADVICE_HEADING.
  Each rule title is shown as our own rewording (tools/messagebd/titles_bn.json), not the source text.
  Rules listed together in title_merges.json say the same thing: a verse shows that title once,
  using the first rule of the group.

Groups (two levels): 12 headings (tools/messagebd/topic_groups_bn.json), and under each heading
the messagebd topics that map to it as subgroups. A verse appears once per category, under ONE
subgroup: the heading most of its topics map to (ties: the heading listed first), then the topic
under that heading that lists it most (ties: snapshot order). Verses keep Quran order.
The verse text and the Bangla translation come from the app's own Quran data, not from
messagebd, so the reader shows one consistent translation.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
QURAN_DIR = ROOT / 'quran' / '60d0194731042b0b'
SNAPSHOT = ROOT / 'tools' / 'messagebd' / 'adesh_nisedh.json'
TITLES = ROOT / 'tools' / 'messagebd' / 'titles_bn.json'   # our own Bangla rewording of each rule title
TOPIC_GROUPS = ROOT / 'tools' / 'messagebd' / 'topic_groups_bn.json'  # 90 messagebd topics -> 12 headings
TITLE_MERGES = ROOT / 'tools' / 'messagebd' / 'title_merges.json'     # rules that say the same thing
OUT = ROOT / 'assets' / 'amr-nahi.json'

SOURCE_TAG = 'messagebd'
TYPE_CAT = {1: 'আদেশ', 2: 'নিষেধ'}
CATEGORIES = ['আদেশ', 'নিষেধ']  # উপদেশ is not a tab: Luqman's advice sits in আদেশ / নিষেধ, tagged উপদেশ

# Luqman's advice to his son: 31:13 introduces it, 31:13-19 is the counsel.
ADVICE = {(31, n): 'লুকমানের পুত্রকে উপদেশ' for n in range(13, 20)}
ADVICE_HEADING = 'লুকমানের উপদেশ'

# প্রত্যক্ষ / পরোক্ষ: a label is প্রত্যক্ষ when the verse's own Bangla wording gives that command or
# prohibition to the listener (imperative or negative imperative). Otherwise it is পরোক্ষ (stated as a
# description, promise, warning, narrative or fact). Checked by pattern on the Bangla translation.
_B = r'(?<![\u0980-\u09FF])'
_E = r'(?=[\s,।॥!?ঃ:;.\'"’)\]\-]|$)'   # the word must end: space, punctuation or end of text
COMMAND = re.compile(_B + r'(কর|করো|করুন|কোরো|কোর|থাক|থাকো|থাকুন|বল|বলো|বলুন|দাও|দিন|নাও|চল|চলো|হও|যাও|খাও|ডাক|ডাকো|ডাকুন|আনো|দেখ|দেখো|শোন|শোনো|রাখো|রাখ|বেঁচে থাক|বেঁচে থাকো|দাঁড়াও|ধারণ কর|পূর্ণ কর|পূরণ কর|ব্যয় কর|পালন কর|মান্য কর|মেনে চল|অনুসরণ কর|অনুসরণ করো|অনুসরণ করুন|প্রতিষ্ঠা কর|প্রত্যর্পণ কর|হত্যা কর|মেনে নাও|তুলে নাও|নিয়ে নাও|করে নাও|করে দাও|দিয়ে দাও|পৌঁছে দাও|পৌছে দাও|ছেড়ে দাও|বের করে দাও|স্মরণ কর|স্মরণ করো|স্মরণ করুন|ভয় কর|ভয় করো|ভয় করুন|আদায় কর|আদায় করো|ধৈর্য ধর|ধৈর্য ধরো|নির্দেশ দিলাম|নির্দেশ দিয়েছি|নির্দেশ দিয়েছেন|নির্দেশ দিলেন|নির্দেশ দেবে|নির্দেশ দেন|নির্দেশ করা হয়েছে|নির্দেশ করা হয়নি|আদেশ দিলাম|আদেশ দিয়েছি|আদেশ দিয়েছেন|আদেশ দিলেন|আদেশ দেবে|আদেশ দেন|আশ্রয় দেবে|হোন|ফেরাও|ফিরাও|সবর করবেন|সাক্ষ্য দিবে|বেত্রাঘাত করবে)(?!\s+না)' + _E)
PROHIBIT = re.compile(_B + r'(করো না|করোনা|কর না|করবে না|করবেনা|করিও না|করিয়ো না|হয়ো না|হয়োনা|যেয়ো না|যেও না|যেওনা|থেকো না|থেক না|দিও না|দিয়ো না|বলো না|বল না|খেয়ো না|খেও না|ধরো না|বানিও না|বানিয়ো না|আনিও না|ভুলো না|যাবে না|যাবেনা|মেশাও না|মিশিও না|মিশিয়ো না|বিরত থাক|বিরত থেক|বিরত থাকবে|ভয় করো না|ভয় কোরো না|ফেলো না|হারাম করো না|যাইও না|বেঁধো না|বাড়াবাড়ি করো না|ভক্ষণ করো না|বানাবে না|ডেকো না|ডেক না|করবেন না|নেবেন না|হবেন না)' + _E)
ARABIC = re.compile(r'[\u0600-\u06FF]')
BANGLA = re.compile(r'[\u0980-\u09FF]')
BANGLA_DIGITS = str.maketrans('০১২৩৪৫৬৭৮৯', '0123456789')


def parse_key(key):
    """'04:23', '২:১৮৫' or '2:185' -> (2, 185)."""
    s, n = key.translate(BANGLA_DIGITS).split(':')
    return int(s), int(n)


def verse_words(flat):
    """The chunk stores Arabic and Bangla in one flat list. Keep only Arabic tokens."""
    return [t for t in flat if isinstance(t, str) and ARABIC.search(t) and not BANGLA.search(t)]


_surah_cache = {}


def load_surah(s):
    if s not in _surah_cache:
        path = QURAN_DIR / f'{s}.json'
        if not path.exists():
            sys.exit(f'missing {path}')
        _surah_cache[s] = json.loads(path.read_text(encoding='utf-8'))
    return _surah_cache[s]


def verse_text(s, n):
    d = load_surah(s)
    if n < 1 or n > len(d['t']):
        sys.exit(f'{s}:{n} is not in the Quran data')
    words = verse_words(d['w'][n - 1]) if d.get('w') else []
    return (' '.join(words) if words else d['x'][n - 1]), d['t'][n - 1]


def main():
    snap = json.loads(SNAPSHOT.read_text(encoding='utf-8'))
    titles = json.loads(TITLES.read_text(encoding='utf-8'))
    tg = json.loads(TOPIC_GROUPS.read_text(encoding='utf-8'))
    heading_order = {h: i for i, h in enumerate(tg['headings'])}
    topic_heading = tg['topics']
    topic_order = {}
    merge = {}
    for grp in json.loads(TITLE_MERGES.read_text(encoding='utf-8')):
        for rid in grp:
            merge[str(rid)] = str(grp[0])
    rows = {}      # (s, n) -> row
    votes = {c: {} for c in CATEGORIES}   # cat -> (s, n) -> {heading: count}
    rule_count = {c: 0 for c in CATEGORIES}

    for cid, topic in snap.items():
        if cid not in topic_heading:
            sys.exit(f'topic {cid} ({topic["category"]["name"]}) has no heading in topic_groups_bn.json')
        heading = topic_heading[cid]
        topic_name = topic['category']['name']
        topic_order.setdefault(topic_name, len(topic_order))
        for rule_list in ('adesh', 'nished'):
            for rule in topic[rule_list]:
                cat = TYPE_CAT.get(rule['type'])
                if cat is None:
                    sys.exit(f'unknown rule type {rule["type"]} in topic {cid}')
                rule_count[cat] += 1
                if str(rule['id']) not in titles:
                    sys.exit(f'rule {rule["id"]} has no Bangla title in titles_bn.json')
                title = titles[merge.get(str(rule['id']), str(rule['id']))]
                for a in rule['ayah_list']:
                    s, n = parse_key(a['key'])
                    if (s, n) not in rows:
                        ar, bn = verse_text(s, n)
                        rows[(s, n)] = {'s': s, 'n': n, 'ar': ar, 'bn': bn, 'tags': {}, 'r': {}}
                    rows[(s, n)]['tags'][cat] = SOURCE_TAG
                    rule_titles = rows[(s, n)]['r'].setdefault(cat, [])
                    if title not in rule_titles:
                        rule_titles.append(title)
                    if (s, n) not in ADVICE:   # advice verses are grouped under ADVICE_HEADING
                        v = votes[cat].setdefault((s, n), {})
                        v[(heading, topic_name)] = v.get((heading, topic_name), 0) + 1

    # Category follows the verse's own Bangla wording, not only messagebd's list:
    #   a command in the wording (outside a prohibition) -> আদেশ, so an আদেশ tab only holds commands
    #   a prohibition in the wording, or messagebd's নিষেধ list -> নিষেধ
    # A verse filed under আদেশ by messagebd with no command in its wording is moved (or dropped).
    all_votes = {}
    for cat in CATEGORIES:
        for ref, tv in votes[cat].items():
            acc = all_votes.setdefault(ref, {})
            for k, c in tv.items():
                acc[k] = acc.get(k, 0) + c
    new_votes = {c: {} for c in CATEGORIES}
    for ref, row in rows.items():
        if ref in ADVICE:
            continue
        bn = row['bn']
        has_cmd = bool(COMMAND.search(PROHIBIT.sub(' ', bn)))
        has_prohib = bool(PROHIBIT.search(bn)) or ref in votes['নিষেধ']
        wanted = (['আদেশ'] if has_cmd else []) + (['নিষেধ'] if has_prohib else [])
        new_tags, new_r = {}, {}
        for cat in wanted:
            new_votes[cat][ref] = all_votes[ref]
            new_tags[cat] = SOURCE_TAG
            new_r[cat] = row['r'].get(cat) or [t for lst in row['r'].values() for t in lst]
        row['tags'], row['r'] = new_tags, new_r
    votes = new_votes

    for (s, n), heading in ADVICE.items():
        ar, bn = verse_text(s, n)
        row = rows.setdefault((s, n), {'s': s, 'n': n, 'ar': ar, 'bn': bn, 'tags': {}, 'r': {}})
        row['tags']['উপদেশ'] = 'curated'
        # which tab(s): a command in the wording -> আদেশ, a prohibition -> নিষেধ, neither -> আদেশ
        if PROHIBIT.search(bn):
            row['tags'].setdefault('নিষেধ', 'x')
        if COMMAND.search(bn) or not PROHIBIT.search(bn):
            row['tags'].setdefault('আদেশ', 'x')

    # label each rule-verse as প্রত্যক্ষ or পরোক্ষ (see COMMAND / PROHIBIT above)
    for row in rows.values():
        for cat in ('আদেশ', 'নিষেধ'):
            if cat in row['tags']:
                hit = COMMAND.search(row['bn']) if cat == 'আদেশ' else PROHIBIT.search(row['bn'])
                row['tags'][cat] = 'প্রত্যক্ষ' if hit else 'পরোক্ষ'
    out = [rows[k] for k in sorted(rows) if rows[k]['tags']]
    counts = {}
    for row in out:
        for t in row['tags']:
            counts[t] = counts.get(t, 0) + 1

    group_out = {}
    for cat in CATEGORIES:
        tree = {}   # heading -> topic -> [refs]
        for ref, tv in votes[cat].items():
            head_count = {}
            for (h, _), c in tv.items():
                head_count[h] = head_count.get(h, 0) + c
            h = min(head_count, key=lambda x: (-head_count[x], heading_order[x]))
            topic = min((t for (hh, t) in tv if hh == h), key=lambda t: (-tv[(h, t)], topic_order[t]))
            tree.setdefault(h, {}).setdefault(topic, []).append(ref)
        blocks = []
        for h in tg['headings']:
            if h not in tree:
                continue
            subs = [{'t': t, 'v': [f'{s}:{n}' for s, n in sorted(refs)]} for t, refs in tree[h].items()]
            subs.sort(key=lambda b: (-len(b['v']), topic_order[b['t']]))
            blocks.append({'t': h, 's': subs})
        group_out[cat] = blocks
    # Luqman's advice: one extra heading at the end of each tab it appears in
    for cat in CATEGORIES:
        refs = sorted((k for k, r in rows.items() if k in ADVICE and cat in r['tags']))
        if refs:
            group_out[cat].append({'t': ADVICE_HEADING, 's': [{'t': ADVICE[(31, 13)], 'v': [f'{s}:{n}' for s, n in refs]}]})

    payload = {
        'source': 'messagebd.net/quranic-adesh-nisedh',
        'categories': CATEGORIES,
        'counts': counts,
        'groups': group_out,
        'verses': out,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('rules', rule_count, 'verses', len(out), 'counts', counts)
    print('written', OUT)


if __name__ == '__main__':
    main()
