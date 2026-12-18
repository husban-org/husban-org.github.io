#!/usr/bin/env python3
"""Validate alias targets/keys against the existing dataset and source titles."""
import json, sys
sys.path.insert(0, "/home/shaan/Projects/husban-org.github.io/tools")
import topic_norm as T

existing = set(T.clean_title(x["bn"]) for x in T.load_existing())
qk_titles = set(T.clean_title(t["title_bn"]) for t in T.load_qk())
mb_titles = set(T.clean_title(t["title_bn"]) for t in T.load_mb())
aliases = json.load(open("/home/shaan/Projects/husban-org.github.io/tools/topic_aliases.json"))

problems = 0
for src, titles in (("qk", qk_titles), ("mb", mb_titles)):
    for k, v in aliases[src].items():
        if k not in titles:
            print(f"[KEY MISSING in {src}] {k!r}")
            problems += 1
        if v not in existing:
            print(f"[TARGET MISSING] {src}: {k!r} -> {v!r}")
            problems += 1
for k, v in aliases.get("batch_aliases", {}).items():
    if k not in qk_titles:
        print(f"[BATCH KEY MISSING] {k!r}")
        problems += 1
    if v not in qk_titles:
        print(f"[BATCH TARGET MISSING] {v!r} (not a new-batch topic)")
        problems += 1
print("problems:", problems)
print("qk aliases:", len(aliases["qk"]), "mb aliases:", len(aliases["mb"]))