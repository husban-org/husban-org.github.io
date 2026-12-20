#!/usr/bin/env python3
"""Report recorded editorial decisions separately from automated evidence.

Counts are source-topic/verse links, not unique verses. An explicit decision is
evidence of a recorded decision, not proof that the decision is correct.
This script only reads files and does not alter the dataset.
"""
import json
from collections import Counter
from pathlib import Path

import build_subjective_v3 as build


def main():
    root = Path('/home/shaan/quran-subjective-dataset-v3')
    audit = build.load(root / 'review-audit.json')
    decisions = build.load(build.TOOLS / 'subjective_v3_review.json')
    matches = {}
    for row in audit['inputs']['new']['topics']:
        matches[row['key']] = (row['target'], row['match'])
    counts = {}
    for side in ('old', 'new'):
        totals = Counter()
        for row in audit['inputs'][side]['topics']:
            # A same-title proposal is not a reviewed mapping. Do not transfer
            # a target decision to that source link until its mapping is reviewed.
            target = (row['key'] if side == 'old' else
                      matches[row['key']][0] if matches[row['key']][1] == 'reviewed-alias'
                      else None)
            editorial = decisions['topics'].get(target, {})
            decided = set().union(*(build.parse_refs(editorial.get(s, ''))
                                    for s in ('direct', 'context', 'exclude')))
            excluded = build.parse_refs(decisions['new_source_exclusions'].get(
                row['key'], {}).get('refs', '')) if side == 'new' else set()
            source_review = decisions.get('new_source_reviews', {}).get(row['key'], {}) if side == 'new' else {}
            source_decided = set().union(*(build.parse_refs(source_review.get(s, ''))
                                           for s in ('direct', 'context', 'exclude')))
            refs = set().union(*(set(map(tuple, row.get(s, []))) for s in
                                 ('direct', 'context', 'exclude', 'pending', 'unmerged')))
            explicit = refs & (decided | excluded | source_decided)
            totals['source_links'] += len(refs)
            totals['explicit_decision_recorded'] += len(explicit)
            totals['no_explicit_decision_recorded'] += len(refs - explicit)
        counts[side] = dict(totals)
    evidence = build.load(root / 'verification-evidence.json')['links']
    print(json.dumps({
        'unit': 'source-topic/verse link; sources may overlap',
        'source_links': counts,
        'automated_evidence_records': len(evidence),
        'no_title_range_or_cross_signal': sum(
            not (row['title'] or row['range'] or row['cross']) for row in evidence),
        'warning': 'Automated signals and defaults do not establish semantic review.',
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
