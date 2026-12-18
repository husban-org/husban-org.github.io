#!/usr/bin/env python3
"""Auto-correct alias keys/targets to the exact source/existing titles, then rewrite the JSON.
Every correction is printed for review."""
import json, sys, difflib
sys.path.insert(0, "/home/shaan/Projects/husban-org.github.io/tools")
import topic_norm as T

ALIASES = "/home/shaan/Projects/husban-org.github.io/tools/topic_aliases.json"
aliases = json.load(open(ALIASES))
qk_titles = [t["title_bn"] for t in T.load_qk()]
mb_titles = [t["title_bn"] for t in T.load_mb()]
ex_titles = [x["bn"] for x in T.load_existing()]

def best(want, pool):
    if want in pool:
        return want, None
    m = difflib.get_close_matches(want, pool, n=1, cutoff=0.75)
    if m:
        return m[0], want
    return None, want

changes = []
for src, titles in (("qk", qk_titles), ("mb", mb_titles)):
    fixed = {}
    for k, v in aliases[src].items():
        nk, bad_k = best(k, titles)
        nv, bad_v = best(v, ex_titles)
        if nk is None:
            print(f"!! cannot resolve key in {src}: {k!r}")
            continue
        if nv is None:
            print(f"!! cannot resolve target: {k!r} -> {v!r}")
            continue
        if bad_k or bad_v:
            changes.append((src, k, nk, v, nv, bad_k, bad_v))
        fixed[nk] = nv
    aliases[src] = fixed

# batch aliases: keys are new-batch titles
fixed = {}
for k, v in aliases.get("batch_aliases", {}).items():
    nk, _ = best(k, qk_titles)
    nv, _ = best(v, qk_titles)
    if nk and nv:
        fixed[nk] = nv
    else:
        print(f"!! cannot resolve batch alias: {k!r} -> {v!r}")
aliases["batch_aliases"] = fixed
fixes = {}
for k, v in aliases.get("qk_title_fixes", {}).items():
    nk, _ = best(k, qk_titles)
    if nk:
        fixes[nk] = v
aliases["qk_title_fixes"] = fixes

for c in changes:
    print("FIX:", c)
json.dump(aliases, open(ALIASES, "w"), ensure_ascii=False, indent=1)
print(f"rewrote {ALIASES}: qk={len(aliases['qk'])} mb={len(aliases['mb'])} batch={len(aliases['batch_aliases'])}")