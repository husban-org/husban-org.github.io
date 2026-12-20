#!/usr/bin/env python3
"""Merge quranulkarim + muslimbangla topic->verse mappings into the Husban qtopics dataset.

Merge ladder (per source topic, in this order):
  A. exact/semantic match (normalized title, curated alias, prophet honorific rule)
     -> union refs into the EXISTING topic; its index, key and array position stay
     untouched so the UI and any stored state remain stable.
  B. new topic that fits one of the 12 existing categories -> new root topic.
  C. new niche topic (a sub-topic of a source parent) -> child of that parent root.

The pristine quranbn base is always rebuilt first (tools/build_topics_assets.py),
so the merge is fully re-runnable and idempotent.

Usage:
  python3 tools/merge_topics.py [--dry-run]
"""
import json, os, re, subprocess, sys, tempfile
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import topic_norm as T

OUT_DIR = os.path.join(ROOT, "quran", "60d0194731042b0b")
ALIAS_FILE = os.path.join(HERE, "topic_aliases.json")

# ---------------------------------------------------------------- classification
# Rule order matters: the first keyword hit wins, most specific categories first.
# Short (<=4 Bangla chars) keywords match on word boundaries, so "কর" no longer
# fires inside "করেছেন" and "মার" no longer fires inside "মারুত".
BN = "ঀ-৿"

def kw_hit(keyword, text):
    if len(keyword) <= 4 and re.search("[" + BN + "]", keyword):
        pat = (r"(?:^|[^" + BN + r"\u2019'\-])(" + re.escape(keyword) +
               r")(?:[^" + BN + r"]|$)")
        return re.search(pat, text) is not None
    return keyword in text

CATEGORY_RULES = [
    ("ibadah", ["সালাত", "নামাজ", "সওম", "রোজা", "রোযা", "সিয়াম", "যাকাত", "হজ্জ", "দুআ", "দোয়া",
                "জিকির", "যিকির", "যিকর", "তাসবীহ", "সিজদা", "ওযু", "কুরবানী", "কোরবানী",
                "তাহাজ্জুদ", "ইতিকাফ", "আযান", "মেহের", "নফল", "সুন্নাত", "মোনাজাত", "দরুদ",
                "প্রার্থনা"]),
    ("akhirah", ["জান্নাত", "জাহান্নাম", "জাহন্নাম", "কিয়ামত", "কিয়ামত", "পুনরুত্থান",
                 "পুনরুজ্জীবিত", "হাশর", "সিজ্জীন", "ইল্লিয়্যীন", "ইল্লীয়ীন", "মীযান", "মিযান",
                 "হিসাব", "আমলনামা", "পুলসিরাত", "সিরাত", "বারযাখ", "বারজাখ", "কবর", "মৃত্যু",
                 "মউত", "মৌত", "শহীদ", "শাহাদাত", "রিযী", "ইন্তাকিয়া", "এন্তাকিয়া", "হুতামা",
                 "কাওসার", "হুর", "দাল মাউত"]),
    ("quran", ["কুরআন", "ওহী", "আয়াত", "সূরা", "তিলাওয়াত", "নাসখ", "মুহকাম", "মুতশাবিহ",
               "তাওরাত", "ইন্জীল", "কিতাব", "লাওহে", "জাবরুল", "যাজুজ", "জাদুকর"]),
    ("prophets", ["নবী", "আম্বিয়া", "হযরত", "আদম", "নূহ", "ইব্রাহীম", "ইব্রাহিম", "মূসা", "ঈসা",
                  "মুহাম্মাদ", "ইউসুফ", "সালেহ", "লূত", "শুয়াইব", "ইসমাঈল", "ইসহাক", "যাকারিয়া",
                  "ইয়াহীয়া", "হারুন", "দাউদ", "সুলাইমান", "আয়ূব", "যুলকিফল", "ইদরীস", "যূনুস",
                  "খিজির", "উজাইর", "হারুত", "বিলকীস", "হাওয়ারী", "উযাইর", "ইয়াসা", "ইলয়াস"]),
    ("law", ["আইন", "বিধি", "বিধান", "হারাম", "হালাল", "কিসাস", "হুদুদ", "দণ্ড", "শাস্তি",
             "বিচার", "শরীয়ত", "শরীয়ত", "নিষিদ্ধ", "জিহাদ", "মিরাস", "সাক্ষ্য", "পোশাক",
             "বস্ত্র", "মাদক", "নেশা", "কুসংস্কার", "অভিবাদন", "সালাম", "মুক্ত", "পরদা",
             "হিজাব", "শরীর"]),
    ("family", ["বিবাহ", "স্ত্রী", "স্বামী", "দাম্পত্য", "সন্তান", "দুধ", "ইদ্দত", "তালাক", "মাতা",
                "পিতা", "পরিবার", "মাহর", "ঈলা", "যিহার", "লিআন", "গর্ভ", "প্রসব"]),
    ("economy", ["অর্থ", "অর্থনীতি", "অর্থনৈতিক", "ব্যবসা", "বাণিজ্য", "বাণিজ", "ঋণ", "সুদ",
                 "রিবা", "সম্পদ", "বণ্টন", "মূল্য", "খরচ", "বিনিয়োগ", "লাভ", "দেনা", "ধার",
                 "করদাতা"]),
    ("ethics", ["আখলাক", "চরিত্র", "নম্রতা", "হিংসা", "অহংকার", "দাম্ভিকতা", "ধৈর্য", "সবর",
                "ক্ষমা", "সন্তুষ্টি", "বিনয়", "রাগ", "ক্রোধ", "প্রতারণা", "ধোঁকা", "বিশ্বাসঘাতকতা",
                "খিয়ানত", "ব্যভিচার", "যেনা", "চুরি", "খুন", "মিথ্যা", "রক্ত", "নিআমত", "শ্লীলতা",
                "ভালবাসা", "দুর্নীতি", "ডালিম", "বান্দার"]),
    ("nature", ["পৃথিবী", "পৃথিবী", "যমীন", "সূর্য", "চাঁদ", "তারা", "নক্ষত্র", "পানি", "বায়ু",
                "বাতাস", "প্রাণী", "গাছ", "বৃক্ষ", "পাহাড়", "সমুদ্র", "দরিয়া", "নদী", "সাগর",
                "বৃষ্টি", "মৌমাছি", "পিঁপড়া", "পিঁপড়া", "মাকড়সা", "গরু", "উট", "পশু", "পাখি",
                "জীববিদ্যা", "ভ্রুনবিদ্যা", "পদার্থবিদ্যা", "জ্যোতির্বিদ্যা", "বিজ্ঞান", "নিদর্শন",
                "ভূমিকম্প", "ভূকম্প", "আকাশ", "আসমান", "ঝড়", "নূর", "আলো", "সৃষ্টি", "সৃষ্ট",
                "জাহাজ", "নৌযান", "ফল", "সিদরাতুল", "বায়তুল", "উদ্ভিদ", "রাত", "পরমাণু",
                "পানিচক্র"]),
    ("history", ["জাতি", "সম্প্রদায়", "সম্প্রদায়", "ফেরাউন", "ফিরআওন", "কুরাইশ", "আরব", "যুদ্ধ",
                 "আবু লাহাব", "মক্কা", "মদিনা", "ঐতিহাসিক", "প্রত্নতত্ত্ব", "খিলাফত", "মিরাজ",
                 "বস্রা", "কাওমে", "মিসর", "বাবিল", "রোম", "আবিসিনিয়া", "হিজরত", "জমজম",
                 "ইহুুদিদের", "ইয়াজুজ"]),
    ("aqeedah", ["তাওহীদ", "তাওহিদ", "ঈমান", "শিরক", "ফেরেশতা", "ফিরিশতা", "জিন", "জ্বিন",
                 "ইলাহ", "উপাসনা", "কালিমা", "মুশরিক", "কাফের", "কাফির", "মুনাফিক", "ধর্মত্যাগ",
                 "মুরতাদ", "নরক", "দেবতা", "পূজা", "মালাক", "স্রষ্টা", "শায়তান", "শায়তান",
                 "তাওয়াক্কুল", "তাওয়াক্কুল", "অস্তিত্ব", "কিরামান", "ত্রিত্ব", "বোঝা বহন"]),
    ("general", ["ইসলাম", "মুসলিম", "উম্মাহ", "দাওয়াত", "দাওয়াহ", "হেদায়েত", "হিদায়াত",
                 "পার্থিব", "দুনিয়া", "জাহান"]),
]

# Hand placement for single quranulkarim topics the keyword rules cannot place.
QK_CATEGORY_OVERRIDES = {
    "আত্মীয়র হক্ক": "family",
    "দরবেশ ও সন্নাসী": "history",
    "দাওয়াহ": "prophets",
    "দায়িত্ব": "law",
    "কুসংস্কার": "law",
    "ইসলামিক শাসনতন্ত্র": "law",
    "প্রকৃতিবাদ": "nature",
    "আল্লাহ তা'আলার পরিচয়": "aqeedah",
    "আল্লাহ তায়ালা যাদের জন্য \"ধ্বংস\" বলেছেন": "history",
}

def classify(title, default):
    s = T.clean_title(title)
    for cat, kws in CATEGORY_RULES:
        for kw in kws:
            if kw_hit(kw, s):
                return cat
    return default

MB_ROOT_CATEGORY = {
    "আকাঈদ": "aqeedah",
    "ইসলাম ও মুসলিম": "general",
    "আহ্কাম": "law",
    "সৃষ্টি": "nature",
    "ইতিহাস": "history",
    "আম্বিয়া আলাইহিমুস সালাম": "prophets",
    "উলুমুল কুরআনের বিভিন্ন দিক তথা কুরআনে উল্লেখিত যাবতীয় বিষয়াদি": "quran",
}

HONORIFICS = ["হযরত ", "হজরত "]
SUFFIXES = [" (আ.)", " আঃ", " আ.", " আলাইহিস সালাম", " আ.আ.", " (আ)"]

def prophet_core(title):
    s = T.clean_title(title)
    for h in HONORIFICS:
        if s.startswith(h):
            s = s[len(h):]
    for suf in SUFFIXES:
        if s.endswith(suf):
            s = s[: -len(suf)]
    return re.sub(r"\s+", " ", s).strip(" -–—,;")

def refset(refs):
    return set((int(r[0]), int(r[1])) for r in refs)

def pristine_base():
    """Rebuild the unmerged quranbn assets into a temp dir and load them."""
    tmp = tempfile.mkdtemp(prefix="qtopics-pristine-")
    subprocess.run([sys.executable, os.path.join(HERE, "build_topics_assets.py"),
                    os.path.expanduser("~/quranbn-topics-dataset"), tmp],
                   check=True, capture_output=True)
    d = json.load(open(os.path.join(tmp, "qtopics.json"), encoding="utf-8"))
    rq = json.load(open(os.path.join(tmp, "qtreqs.json"), encoding="utf-8"))
    return d, list(rq)

def main(dry=False):
    ALIASES = json.load(open(ALIAS_FILE, encoding="utf-8"))
    d, reqs0 = pristine_base()
    topics, reqs = d["topics"], list(reqs0)
    assert len(topics) == len(reqs)

    by_bn, by_norm = {}, {}
    for i, t in enumerate(topics):
        by_bn[T.nfc(t["bn"])] = i
        by_norm.setdefault(T.norm_key(t["bn"]), []).append(i)

    report = {
        "before": {"topics": len(topics), "refs": sum(len(x) for x in reqs)},
        "merged": [], "added_roots": [], "added_children": [], "dropped": [],
        "declared_mismatch": [], "category_map": {"qk": {}, "mb": {}}, "alias_hits": {},
    }

    work = [dict(t) for t in topics]
    wreqs = [sorted(refset(x)) for x in reqs]

    def merge_into(idx, src_title, src_name, refs):
        before = len(wreqs[idx])
        wreqs[idx] = sorted(refset(wreqs[idx]) | refset(refs))
        work[idx]["c"] = len(wreqs[idx])
        report["merged"].append({"source": src_name, "title": src_title,
                                 "into": work[idx]["bn"], "target_was_new": idx >= len(topics),
                                 "added_refs": len(wreqs[idx]) - before})

    def resolve_existing(title):
        """Existing-or-added topic index for a title, or None."""
        k = T.norm_key(title)
        if k in by_norm:
            return by_norm[k][0]
        core = prophet_core(title)
        if core and core != T.clean_title(title):
            ck = T.norm_key(core)
            if ck in by_norm:
                return by_norm[ck][0]
            for bn, i in list(by_bn.items()):
                if T.norm_key(prophet_core(bn)) == ck:
                    return i
        return None

    def add_root(title, cat, refs, src_name, key, child_count=0):
        idx = len(work)
        work.append({"k": key, "bn": title, "cat": cat, "c": len(refset(refs)),
                     "p": -1, "sc": child_count})
        wreqs.append(sorted(refset(refs)))
        by_bn[T.nfc(title)] = idx
        by_norm.setdefault(T.norm_key(title), []).append(idx)
        return idx

    def add_child(title, parent_idx, refs, src_name, key):
        idx = len(work)
        work.append({"k": key, "bn": title, "cat": work[parent_idx]["cat"],
                     "c": len(refset(refs)), "p": parent_idx, "sc": 0})
        wreqs.append(sorted(refset(refs)))
        work[parent_idx]["sc"] = work[parent_idx].get("sc", 0) + 1
        by_bn[T.nfc(title)] = idx
        by_norm.setdefault(T.norm_key(title), []).append(idx)
        return idx

    # ---- batch 1: quranulkarim roots (parents first so children can attach) --
    qk_all = T.load_qk()
    qk_roots = [t for t in qk_all if not t.get("parent")]
    qk_children = [t for t in qk_all if t.get("parent")]
    qk_parent_idx = {}                      # qk parent title -> final topic index
    batch_pending = defaultdict(list)       # target title -> refs folded from a batch alias
    batch_alias_keys = set(ALIASES.get("batch_aliases", {}))

    for t in qk_roots:
        title, slug, refs = T.clean_title(t["title_bn"]), t["slug"], t["refs"]
        if title in batch_alias_keys:
            batch_pending[ALIASES["batch_aliases"][title]] += list(refs)
            report["alias_hits"]["qk-batch:" + title] = ALIASES["batch_aliases"][title]
            continue
        alias = ALIASES["qk"].get(title)
        idx = by_bn.get(T.nfc(alias)) if alias else None
        if idx is not None:
            report["alias_hits"]["qk:" + title] = topics[idx]["bn"]
        else:
            idx = resolve_existing(t["title_bn"])
        if t.get("declared") is not None and t["declared"] != len(refs):
            report["declared_mismatch"].append(
                {"source": "qk", "title": title, "declared": t["declared"], "scraped": len(refs)})
        if idx is not None:
            merge_into(idx, title, "qk", refs)
            qk_parent_idx[t["title_bn"]] = idx
            continue
        kids = [c for c in qk_children if c.get("parent") == t["title_bn"]]
        if not refs:                     # parent page lists its children's verses
            refs = [r for c in kids for r in c["refs"]]
        refs = list(refs) + list(batch_pending.pop(title, []))
        cat = QK_CATEGORY_OVERRIDES.get(title) or classify(title, "general")
        report["category_map"]["qk"][title] = cat
        idx = add_root(title, cat, refs, "qk", "qk-" + slug, len(kids))
        report["added_roots"].append({"source": "qk", "title": title, "cat": cat,
                                      "refs": len(refset(refs)), "children": len(kids)})
        qk_parent_idx[t["title_bn"]] = idx

    # ---- batch 2: quranulkarim children attach under their parent ------------
    for t in qk_children:
        title, refs = T.clean_title(t["title_bn"]), t["refs"]
        alias = ALIASES["qk"].get(title)
        if alias and T.nfc(alias) in by_bn:
            idx = by_bn[T.nfc(alias)]
            report["alias_hits"]["qk-child:" + title] = topics[idx]["bn"]
            merge_into(idx, title, "qk", refs)
            continue
        idx = resolve_existing(t["title_bn"])
        if idx is not None:
            merge_into(idx, title, "qk", refs)
            continue
        parent_idx = qk_parent_idx.get(t.get("parent"))
        if parent_idx is None:
            pt = T.norm_key(t.get("parent") or "")
            for j, w in enumerate(work):
                if T.norm_key(w["bn"]) == pt:
                    parent_idx = j
                    break
        if parent_idx is None:
            cat = QK_CATEGORY_OVERRIDES.get(title) or classify(title, "general")
            idx = add_root(title, cat, refs, "qk", "qk-" + t["slug"], 0)
            report["added_roots"].append({"source": "qk", "title": title, "cat": cat,
                                          "refs": len(refset(refs)), "children": 0})
        else:
            idx = add_child(title, parent_idx, refs, "qk", "qk-" + t["slug"])
            report["added_children"].append({"source": "qk", "title": title,
                                             "parent": work[parent_idx]["bn"],
                                             "refs": len(refset(refs))})

    # ---- batch 3: muslimbangla ----------------------------------------------
    for t in T.load_mb():
        title, refs = T.clean_title(t["title_bn"]), t["refs"]
        if not title or not re.search("[" + BN + "]", title):
            report["dropped"].append({"source": "mb", "title": repr(t["title_bn"]),
                                      "reason": "empty/no-bangla"})
            continue
        if not refs:
            report["dropped"].append({"source": "mb", "title": title, "reason": "no verse refs"})
            continue
        if t.get("declared") is not None and t["declared"] != len(refs):
            report["declared_mismatch"].append(
                {"source": "mb", "title": title, "declared": t["declared"], "scraped": len(refs)})
        alias = ALIASES["mb"].get(title) or ALIASES["mb"].get(t["title_bn"])
        idx = None
        if alias:
            n = T.nfc(alias)
            idx = by_bn.get(n)
            if idx is not None:
                report["alias_hits"]["mb:" + title] = topics[idx]["bn"] if idx < len(topics) else work[idx]["bn"]
        if idx is None:
            idx = resolve_existing(t["title_bn"])
        if idx is not None:
            merge_into(idx, title, "mb", refs)
            continue
        default_cat = MB_ROOT_CATEGORY.get(t.get("parent_root"), "general")
        cat = classify(title, default_cat)
        report["category_map"]["mb"][title] = cat
        idx = add_root(title, cat, refs, "mb", t["slug"], 0)
        report["added_roots"].append({"source": "mb", "title": title, "cat": cat,
                                      "refs": len(refset(refs)),
                                      "mb_root": t.get("parent_root")})

    # ---- finalize ------------------------------------------------------------
    cats = d["cats"]
    counts = defaultdict(int)
    for t in work:
        counts[t["cat"]] += 1
    for c in cats:
        c["mc"] = sum(1 for t in work if t["cat"] == c["id"] and t["p"] < 0)
        c["tc"] = counts[c["id"]]
    out = {"v": d.get("v", 1) + 1, "cats": cats, "topics": work}

    report["after"] = {"topics": len(work), "refs": sum(len(x) for x in wreqs)}
    report["totals"] = {"added_roots": len(report["added_roots"]),
                        "added_children": len(report["added_children"]),
                        "merged": len(report["merged"]),
                        "dropped": len(report["dropped"]),
                        "alias_hits": len(report["alias_hits"])}

    summary = {"before": report["before"], "after": report["after"], "totals": report["totals"]}
    if dry:
        print(json.dumps(summary, ensure_ascii=False, indent=1))
        return
    json.dump(out, open(os.path.join(OUT_DIR, "qtopics.json"), "w"), ensure_ascii=False)
    json.dump(wreqs, open(os.path.join(OUT_DIR, "qtreqs.json"), "w"), ensure_ascii=False)
    json.dump(report, open(os.path.join(OUT_DIR, "merge_report.json"), "w"),
              ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main("--dry-run" in sys.argv)