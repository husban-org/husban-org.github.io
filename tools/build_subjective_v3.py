#!/usr/bin/env python3
"""Build a reviewable Quran Subjective Dataset v3 draft from both inventories.

Pass the directory containing the old backup, the source-only v2 directory,
and a separate output directory. Pending links never count as editorial matches.

Defaults (from the `defaults` block of subjective_v3_review.json) resolve links
that have no explicit editorial decision:
  old_refs          - status for the old catalog's own live references
  reviewed-alias    - status for new-source refs merged through a reviewed alias
  same-title-candidate - status for new-source refs merged by identical title
  reassignment      - status for refs moved between old topics
  unmatched_topic   - status recorded for new-source topics that map to no old topic
"""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import unicodedata


TOOLS = Path(__file__).resolve().parent
QURAN = TOOLS.parent / 'quran' / '60d0194731042b0b'
STATUSES = ('direct', 'context', 'exclude', 'pending')
NAME = 'Quran Subjective Dataset v3'


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


def normalized(title):
    return ' '.join(unicodedata.normalize('NFC', title).split())


def parse_refs(value):
    result = set()
    for item in value.split():
        surah, span = item.split(':')
        start, _, end = span.partition('-')
        result.update((int(surah), ayah) for ayah in range(int(start), int(end or start) + 1))
    return result


def inventory(catalog, refs, all_verses, label):
    topics = catalog['topics']
    if len(topics) != len(refs) or len(set(t['k'] for t in topics)) != len(topics):
        raise ValueError(f'{label}: verse rows and topic keys must align uniquely')
    cats = {c['id']: {s['id'] for s in c.get('subs', [])} for c in catalog['cats']}
    rows = {}
    for idx, (topic, source_refs) in enumerate(zip(topics, refs)):
        parent = topic['p']
        if parent != -1 and (not 0 <= parent < len(topics) or topics[parent]['p'] != -1):
            raise ValueError(f"{label}: invalid parent for {topic['k']}")
        if topic['cat'] not in cats or ('sub' in topic and topic['sub'] not in cats[topic['cat']]):
            raise ValueError(f"{label}: unknown category or subgroup for {topic['k']}")
        verse_set = set(map(tuple, source_refs))
        rows[topic['k']] = (topic, verse_set & all_verses, verse_set - all_verses)
    return rows


def proposals(old, new, aliases):
    by_title = defaultdict(list)
    for key, (topic, _, _) in old.items():
        by_title[normalized(topic['bn'])].append(key)
    if aliases.keys() - new.keys() or set(aliases.values()) - old.keys():
        raise ValueError('An alias refers to an unknown topic key')
    possible = {}
    for key, (topic, _, _) in new.items():
        matches = by_title[normalized(topic['bn'])]
        if key in aliases:
            possible[key] = (aliases[key], 'reviewed-alias')
        elif len(matches) == 1:
            possible[key] = (matches[0], 'same-title-candidate')
        else:
            possible[key] = (None, 'ambiguous-title' if matches else 'unmatched-title')
    return possible


def review_rows(old, new, matches, decisions, all_verses):
    editorial = decisions['topics']
    source_notes = decisions['new_source_exclusions']
    source_reviews = decisions.get('new_source_reviews', {})
    defaults = decisions.get('defaults', {})
    if editorial.keys() - old.keys() or (source_notes.keys() | source_reviews.keys()) - new.keys():
        raise ValueError('An editorial decision refers to an unknown topic')
    source_exclusions = {key: parse_refs(note.get('refs', '')) for key, note in source_notes.items()}
    for key, entry in source_reviews.items():
        if matches[key][1] == 'reviewed-alias':
            raise ValueError(f'{key}: source-only review cannot override a reviewed alias')
        groups = [parse_refs(entry.get(status, '')) for status in ('direct', 'context', 'exclude')]
        decided = set().union(*groups)
        if (sum(map(len, groups)) != len(decided) or not decided <= new[key][1]
                or decided & source_exclusions.get(key, set())):
            raise ValueError(f'{key}: conflicting or unlinked source-only review')
    candidates = defaultdict(dict)
    for key, (_, verses, _) in new.items():
        if not source_exclusions.get(key, set()) <= verses:
            raise ValueError(f'{key}: an excluded source reference is missing')
        target, match_type = matches[key]
        if target is not None:
            for ref in verses - source_exclusions.get(key, set()):
                candidates[target].setdefault(ref, match_type)

    for target, move in decisions['reassignments'].items():
        refs = parse_refs(move['refs'])
        source = move['from']
        if target not in old or source not in old or not refs <= old[source][1]:
            raise ValueError(f'{target}: reassignment must reference an existing topic and its verses')
        if not refs <= parse_refs(editorial.get(source, {}).get('exclude', '')):
            raise ValueError(f'{source}: reassigned references must be excluded from the original topic')
        for ref in refs:
            candidates[target][ref] = 'reassignment'

    reviewed = {}
    for key, (_, verses, _) in old.items():
        entry = editorial.get(key, {})
        groups = {status: parse_refs(entry.get(status, '')) for status in STATUSES[:-1]}
        decided = set().union(*groups.values())
        if sum(map(len, groups.values())) != len(decided) or not decided <= all_verses:
            raise ValueError(f'{key}: conflicting or invalid editorial references')
        linked = verses | set(candidates[key])
        # 'added' holds references brought in by reviewed range expansions. They must be valid verses
        # and must be decided; they are the only decided references allowed outside the source links.
        added = parse_refs(entry.get('added', '')) if (entry := editorial.get(key, {})) else set()
        if not added <= decided or not added <= all_verses:
            raise ValueError(f'{key}: added references must be decided and valid')
        if decided - linked - added:
            raise ValueError(f'{key}: review contains unlinked references: {sorted(decided - linked - added)}')
        for ref in sorted(verses - decided):
            status = defaults.get('old_refs')
            if status:
                groups[status].add(ref)
                decided.add(ref)
        for ref, match_type in candidates[key].items():
            if ref in decided:
                continue
            status = defaults.get(match_type)
            if status:
                groups[status].add(ref)
                decided.add(ref)
        groups['pending'] = linked - decided
        reviewed[key] = groups
    return reviewed, source_exclusions


def source_audit(rows, target_for, reviewed, source_exclusions, source_notes, all_verses,
                 unmatched_status='pending', source_reviews=None):
    source_reviews = source_reviews or {}
    status_counts = Counter()
    category_counts = defaultdict(Counter)
    subgroup_counts = defaultdict(Counter)
    covered = set()
    result = []
    for key, (topic, valid, invalid) in rows.items():
        target, match_type = target_for(key)
        reliable_match = match_type in ('canonical', 'reviewed-alias')
        groups = reviewed[target] if reliable_match else {}
        by_status = {status: valid & groups.get(status, set()) for status in STATUSES}
        for status in ('direct', 'context', 'exclude'):
            by_status[status].update(parse_refs(source_reviews.get(key, {}).get(status, '')))
        excluded = source_exclusions.get(key, set())
        for status in STATUSES:
            by_status[status] -= excluded
        by_status['exclude'].update(excluded)
        by_status['pending'] |= valid - set().union(*by_status.values())
        if not reliable_match and unmatched_status != 'pending':
            by_status[unmatched_status] = by_status.get(unmatched_status, set()) | by_status['pending']
            by_status['pending'] = set()
        by_status['invalid'] = invalid
        counts = {status: len(refs) for status, refs in by_status.items()}
        status_counts.update(counts)
        category_counts[topic['cat']].update(counts)
        if topic.get('sub'):
            subgroup_counts[topic['sub']].update(counts)
        covered.update(valid)
        result.append({
            'key': key, 'category': topic['cat'], 'subgroup': topic.get('sub'),
            'target': target, 'match': match_type,
            **{status: sorted(refs) for status, refs in by_status.items() if refs},
            **({'note': source_notes[key]['note']} if key in source_notes else {}),
            **({'source_review_note': source_reviews[key]['note']}
               if key in source_reviews and 'note' in source_reviews[key] else {}),
        })
    return {
        'totals': dict(status_counts), 'categories': category_counts, 'subgroups': subgroup_counts,
        'unique_valid_verses': len(covered), 'verses_without_links': sorted(all_verses - covered),
        'topics': result,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('old_backup', type=Path)
    parser.add_argument('new_source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--strict-review', action='store_true',
                        help='Leave links without an explicit decision pending')
    args = parser.parse_args()
    destination = args.output.resolve()
    if destination in (QURAN.resolve(), args.old_backup.resolve(), args.new_source.resolve()):
        parser.error('Use a separate directory for v3 review output')

    corpus = {surah: load(QURAN / f'{surah}.json')['t'] for surah in range(1, 115)}
    all_verses = {(surah, verse) for surah, rows in corpus.items() for verse in range(1, len(rows) + 1)}
    old_catalog_path = args.old_backup / 'qtopics.json.bak'
    old_catalog = load(old_catalog_path)
    new_catalog = load(args.new_source / 'topics.json')
    old = inventory(old_catalog, load(args.old_backup / 'qtreqs.json.bak'), all_verses, 'old')
    new = inventory(new_catalog, load(args.new_source / 'refs.json'), all_verses, 'new')
    decisions = load(TOOLS / 'subjective_v3_review.json')
    if args.strict_review:
        decisions['defaults'] = {}
    defaults = decisions.get('defaults', {})
    matches = proposals(old, new, decisions['aliases'])
    groups, excluded = review_rows(old, new, matches, decisions, all_verses)
    old_audit = source_audit(old, lambda key: (key, 'canonical'), groups, {}, {}, all_verses)
    new_audit = source_audit(new, matches.__getitem__, groups, excluded, decisions['new_source_exclusions'], all_verses,
                             defaults.get('unmatched_topic', 'pending'), decisions.get('new_source_reviews', {}))
    audits = {'old': old_audit, 'new': new_audit}
    pending = sum(audit['totals'].get('pending', 0) for audit in audits.values())

    # Defaults assign a display status, not an editorial semantic decision.
    # Keep default-based or incomplete builds as drafts.
    catalog = {
        **old_catalog, 'name': NAME, 'v': 3, 'review': 'draft' if pending or defaults else 'reviewed',
        'topics': [dict(topic) for topic in old_catalog['topics']],
    }
    # Display-name overrides for existing topics (the catalog itself comes from the old backup).
    names = decisions.get('catalog_names', {})
    unknown_names = set(names) - {topic['k'] for topic in catalog['topics']}
    if unknown_names:
        raise SystemExit(f'catalog_names refers to unknown topics: {sorted(unknown_names)}')

    rows = []
    for topic in catalog['topics']:
        key = topic['k']
        topic.update(names.get(key, {}))
        group = groups[key]
        row = {status: sorted(group[status]) for status in ('direct', 'context')}
        row['pending'] = sorted(group['pending'] & old[key][1])
        topic['c'] = sum(map(len, row.values()))
        rows.append((topic, row))

    # Topics left with no direct/context verse are dropped from the catalog.
    # Parent indices are remapped, and category counts are recomputed from the kept topics.
    keep = [i for i, (topic, _) in enumerate(rows) if topic['c'] > 0]
    dropped = [rows[i][0]['k'] for i in range(len(rows)) if i not in set(keep)]
    remap = {old_index: new_index for new_index, old_index in enumerate(keep)}
    kept_topics, preview = [], []
    for i in keep:
        topic, row = rows[i]
        if topic['p'] != -1:
            if topic['p'] not in remap:
                raise SystemExit(f"{topic['k']}: parent topic was dropped as empty")
            topic['p'] = remap[topic['p']]
        kept_topics.append(topic)
        preview.append(row)
    # New root topics that do not come from the old catalog. Each one lists its own direct/context refs.
    # They are appended after the kept topics, so no parent index needs remapping.
    for key, spec in decisions.get('added_topics', {}).items():
        if key in {topic['k'] for topic in kept_topics}:
            raise SystemExit(f'added topic already exists: {key}')
        direct, context = parse_refs(spec.get('direct', '')), parse_refs(spec.get('context', ''))
        if not (direct | context) or direct & context or not (direct | context) <= all_verses:
            raise SystemExit(f'{key}: added topic refs must be non-empty, disjoint and valid')
        row = {'direct': sorted(direct), 'context': sorted(context), 'pending': []}
        kept_topics.append({'k': key, 'bn': spec['bn'], 'cat': spec['cat'],
                            'c': len(direct) + len(context), 'p': -1, 'sc': 0})
        preview.append(row)
    catalog['topics'] = kept_topics
    tallies = defaultdict(lambda: [0, 0])
    for topic in kept_topics:
        tallies[topic['cat']][0] += 1 if topic['p'] == -1 else 0  # mc counts root topics
        tallies[topic['cat']][1] += 1
    catalog['cats'] = [{**cat, 'mc': tallies[cat['id']][0], 'tc': tallies[cat['id']][1]}
                       for cat in catalog['cats']]

    destination.mkdir(parents=True, exist_ok=True)
    write(destination / 'qtopics.json', catalog)
    write(destination / 'qtreqs.json', preview)
    write(destination / 'review-audit.json', {
        'name': NAME, 'review': catalog['review'], 'canonical_verse_count': len(all_verses),
        'source_catalogs': {'old': old_catalog, 'new': new_catalog},
        'defaults': defaults,
        'editorial_notes': {key: entry['note'] for key, entry in decisions['topics'].items() if 'note' in entry},
        'pending_source_links': pending,
        'dropped_empty_topics': dropped,
        'inputs': audits,
    })
    print(f'{NAME}: {catalog["review"]}; {len(all_verses)} canonical verses')
    print(f'topics kept {len(kept_topics)}; dropped empty: {dropped}')
    for label, audit in audits.items():
        print(f"{label}: {len(audit['topics'])} topics; {audit['totals']}")


if __name__ == '__main__':
    main()
