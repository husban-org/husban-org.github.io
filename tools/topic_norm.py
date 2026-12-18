#!/usr/bin/env python3
"""Shared normalization + fuzzy-candidate diagnostics for topic merging."""
import json, re, unicodedata, difflib, sys

APP = "/home/shaan/Projects/husban-org.github.io/quran/60d0194731042b0b"
QK = "/home/shaan/quranulkarim-subjective-dataset"
MB = "/home/shaan/muslimbangla-topics-dataset"

BN_NUM = "০১২৩৪৫৬৭৮৯"

def nfc(s):
    return unicodedata.normalize("NFC", str(s))

def strip_num(s):
    # remove leading list numbering like "  ১." or "1)" or "(২)" or "3-"
    s = re.sub(r'^[\s\(\[\{]*[(?:ক-য)]*[০-৯0-9]{1,3}[\s\.\)\]\}\-–—:]+', '', s)
    s = re.sub(r'^\s*[০-৯0-9]{1,3}\s*[\.\)\]\-–—:]\s*', '', s)
    return s.strip()

FILLER = [
    "বিষয়", "বিষয়ে", "সম্পর্কে", "প্রসঙ্গে", "সংক্রান্ত", "বিবরণ", "মাধ্যমে",
]

def clean_title(s):
    s = nfc(s)
    s = s.replace("\u200c", "").replace("\u200d", "")
    s = re.sub(r'\s+', ' ', s).strip()
    s = strip_num(s)
    s = s.strip(" \t\n\r-–—:;,./\\|\"'`()[]{}।")
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def norm_key(s):
    """Aggressive key for matching: strip diacritics/zaKhala, punctuation, filler."""
    s = clean_title(s).lower()
    s = s.replace("’", "'").replace("‘", "'").replace("ও", "ও")
    s = re.sub(r'[।\-\–—:,;\.\(\)\[\]\{\}"\'`/\\|]+', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'\b(বিষয়|বিষয়ে|সম্পর্কে|প্রসঙ্গে|সংক্রান্ত)\b', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def load_qk():
    """Load quranulkarim snapshot (roots + children) from the stable /tmp/opencode/qk files."""
    roots = json.load(open("/tmp/opencode/qk/qk_roots_refs.json"))
    ch = json.load(open("/tmp/opencode/final/children_refs.json"))
    fixes = json.load(open("/home/shaan/Projects/husban-org.github.io/tools/topic_aliases.json")).get("qk_title_fixes", {})
    out = []
    for slug, t in roots.items():
        title = fixes.get(t["title_bn"], t["title_bn"])
        out.append({"src": "qk", "title_bn": title, "slug": slug,
                    "declared": t.get("declared"), "refs": [tuple(r) for r in t["refs"]],
                    "parent": None})
    for slug, c in ch.items():
        title = fixes.get(c["title_bn"], c["title_bn"])
        out.append({"src": "qk", "title_bn": title, "slug": slug,
                    "declared": c.get("declared_count"),
                    "refs": [tuple(r) for r in c["refs"]], "parent": c.get("parent")})
    return out

def load_mb():
    raw = json.load(open("/tmp/opencode/mb/mb_topics_raw.json"))
    refs = json.load(open("/tmp/opencode/mb/mb_refs2.json"))
    roots = {1: "আকাঈদ", 2: "ইসলাম ও মুসলিম", 3: "আহ্কাম", 4: "সৃষ্টি ও অবদান",
             5: "ইতিহাস", 6: "আম্বিয়া", 7: "উলুমুল কুরআন"}
    out = []
    for tid_s, v in raw.items():
        tid = int(tid_s)
        parent, title = (v[0], v[1])
        if parent is None:
            roots[tid] = title
            continue
        rr = refs.get(tid_s, {}).get("refs", [])
        out.append({"src": "mb", "title_bn": clean_title(title), "slug": f"mb-{tid}",
                    "declared": len(rr), "refs": [tuple(r) for r in rr],
                    "parent_root": roots.get(parent, f"mb-root-{parent}")})
    return out

def load_existing():
    d = json.load(open(f"{APP}/qtopics.json"))
    r = json.load(open(f"{APP}/qtreqs.json"))
    t = d["topics"]
    for i, x in enumerate(t):
        x["refs"] = [tuple(v) for v in r[i]]
        x["idx"] = i
    return t

if __name__ == "__main__":
    ex = load_existing()
    qk = load_qk()
    mb = load_mb()
    print("existing:", len(ex), "qk:", len(qk), "mb:", len(mb))
    ex_keys = {}
    for x in ex:
        k = norm_key(x["bn"])
        ex_keys.setdefault(k, []).append(x)
    print("existing normalized keys:", len(ex_keys))
    for name, src in (("QK", qk), ("MB", mb)):
        exact, fuzzy = [], []
        for t in src:
            k = norm_key(t["title_bn"])
            if k in ex_keys:
                exact.append((t["title_bn"], [e["bn"] for e in ex_keys[k]]))
                continue
            cand = difflib.get_close_matches(k, list(ex_keys), n=2, cutoff=0.88)
            if cand:
                fuzzy.append((t["title_bn"], [(c, [e["bn"] for e in ex_keys[c]]) for c in cand]))
        print(f"=== {name}: exact={len(exact)} fuzzy={len(fuzzy)} of {len(src)}")
        json.dump({"exact": exact, "fuzzy": fuzzy}, open(f"/tmp/opencode/match_{name}.json", "w"),
                  ensure_ascii=False, indent=1)