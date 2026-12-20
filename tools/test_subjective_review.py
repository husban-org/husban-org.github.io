#!/usr/bin/env python3
"""Check a strict-review preview without treating defaults as decisions."""
import json
import subprocess
import sys
from pathlib import Path

import build_subjective_v3 as build

root = Path(sys.argv[1])
catalog = json.loads((root / 'qtopics.json').read_text())
rows = json.loads((root / 'qtreqs.json').read_text())
audit = json.loads((root / 'review-audit.json').read_text())
by_key = {topic['k']: row for topic, row in zip(catalog['topics'], rows)}
assert catalog['review'] == 'reviewed'
assert audit['defaults'] == {}
assert audit['pending_source_links'] == 0
assert [5, 20] not in sum(by_key['Gambling'].values(), [])
assert [96, 4] not in sum(by_key['Idris'].values(), [])
assert [48, 18] not in sum(by_key['Tree Zaqqum'].values(), [])
assert [17, 60] in by_key['Tree Zaqqum']['context']
assert [37, 63] in by_key['Tree Zaqqum']['context']
assert [4, 35] in by_key['Reconciliation, between man and wife']['direct']
assert [49, 9] not in sum(by_key['Reconciliation, between man and wife'].values(), [])
assert [79, 10] not in sum(by_key['Worm'].values(), [])
assert [34, 14] in by_key['Worm']['direct']
assert [5, 8] in by_key['Contract Law']['context']
assert [25, 72] not in sum(by_key['Contract Law'].values(), [])
assert [4, 10] not in sum(by_key['Greeting,'].values(), [])
assert [4, 86] in by_key['Greeting,']['direct']
assert [21, 97] in by_key['Gog Magog']['context']
assert [2, 214] in by_key['Poverty']['context']
assert [56, 15] in by_key['Gold']['direct']
assert [83, 6] in by_key['Fraud']['context']
assert [5, 60] in by_key['Swine']['context']
assert [58, 16] not in sum(by_key['Cloak'].values(), [])
assert [63, 2] not in sum(by_key['Cloak'].values(), [])
assert [55, 54] in by_key['Brocade']['context']
assert [104, 9] not in sum(by_key['Columns'].values(), [])
assert [89, 7] in by_key['Columns']['direct']
assert [8, 12] in by_key['Finger']['direct']
assert [22, 45] not in sum(by_key['Well'].values(), [])
assert [23, 20] in by_key['Olive']['context']
assert [16, 64] in by_key['Revelation, a Guidance and a Mercy']['direct']
assert [68, 26] not in sum(by_key['Hour, The knowledge of the Hour is with Allah only'].values(), [])
assert [35, 16] not in sum(by_key['Creation, A new Creation'].values(), [])
assert [2, 61] in by_key['Egypt']['context']
assert [9, 30] in by_key['Jesus, they have disbelieved who say']['context']
new_audit = {row['key']: row for row in audit['inputs']['new']['topics']}
assert new_audit['v2-pomegranate']['direct'] == [[6, 99], [6, 141], [55, 68]]
assert new_audit['v2-lawh-mahfuz']['direct'] == [[85, 22]]
assert new_audit['v2-lawh-mahfuz']['context'] == [[85, 21]]
assert new_audit['v2-lukman-hakim-s-advice-to-the-child']['exclude'] == [[31, 31]]
assert 'v2-pomegranate' not in by_key  # Source-only reviews do not create preview topics.
# Source-only decisions must be linked, disjoint, and never override alias decisions.
fixture_old = {'old': ({}, {(1, 1)}, set())}
fixture_new = {'new': ({}, {(1, 1), (1, 2)}, set())}
fixture_matches = {'new': (None, 'unmatched-title')}
fixture = {'topics': {}, 'new_source_exclusions': {}, 'reassignments': {},
           'new_source_reviews': {'new': {'direct': '1:2'}}}
groups, excluded = build.review_rows(fixture_old, fixture_new, fixture_matches, fixture, {(1, 1), (1, 2)})
assert groups['old']['pending'] == {(1, 1)}
for invalid in (
    {'new': {'direct': '1:3'}},
    {'new': {'direct': '1:2', 'context': '1:2'}},
):
    try:
        build.review_rows(fixture_old, fixture_new, fixture_matches,
                          {**fixture, 'new_source_reviews': invalid}, {(1, 1), (1, 2), (1, 3)})
    except ValueError:
        pass
    else:
        raise AssertionError('Invalid source-only review was accepted')
try:
    build.review_rows(fixture_old, fixture_new, {'new': ('old', 'reviewed-alias')},
                      fixture, {(1, 1), (1, 2)})
except ValueError:
    pass
else:
    raise AssertionError('Source-only review overrode a reviewed alias')
evidence = json.loads(subprocess.check_output(
    [sys.executable, str(Path(__file__).with_name('audit_subjective_v3_evidence.py'))],
    text=True))
for source in ('old', 'new'):
    assert evidence['source_links'][source]['no_explicit_decision_recorded'] == (
        audit['inputs'][source]['totals']['pending'])
print('Strict review preview tests passed:', root)
