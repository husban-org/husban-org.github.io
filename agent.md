# Agent notes: হুসবান (husban.org)

এই ফাইল পড়ে কাজ শুরু করুন। ব্যবহারকারীর সাথে সব উত্তর বাংলায় দিন।

## সম্পাদনার নিয়ম (split-এর পর)

- `index.html` এখন নিজে থেকে CSS/JS/ডেটা ধারণ করে না। এগুলো `assets/`-এ আছে:
  - `assets/app.css`, `assets/ask.css` (স্টাইল)
  - `assets/app.js`, `assets/ask.js` (স্ক্রিপ্ট)
  - `assets/ask-data.json` (জিজ্ঞাসা পেজের ডেটা, প্রথমবার পেজ খুললে আসে)
  - `assets/fonts/*.woff2`
- পরিবর্তন করুন সরাসরি `assets/`-এর ফাইলে।
- `assets/`-এর কোনো ফাইল বদলালে চালান: `python3 -I tools/stamp_assets.py`। এটি `index.html`-এর URL-এ `?v=<hash>` বসায়, যাতে ব্রাউজার ও service worker নতুন ফাইল নেয়।
- **`build_merge.py` আর চালাবেন না।** এটি পুরোনো inline `index.html` আবার বানিয়ে split-করা ফাইলগুলো নষ্ট করবে। এর আগের সব পরিবর্তন এখন `assets/`-এ আছে।
- `assets/app.css`-এর ভেতরের আপেক্ষিক `url(...)` path (যেমন `../images/...`) `assets/`-এর সাপেক্ষে লেখা হয়।

## Service worker

- `sw.js`: install-এ `index.html`-এর `assets/` ফাইল, fonts ও CSS-এর ছবি precache হয়।
- `assets/ask-data.json` precache হয় না, runtime-এ ক্যাশ হয়। এটি বড় (৮.৭ MB)।
- Release-এ `sw.js`-এর `SHELL` নাম বদলান, যাতে পুরোনো ক্যাশ পরিষ্কার হয়।

## v3 বিষয়-ডেটা (subjective dataset)

- v3 তৈরি হয় শুধু `tools/build_subjective_v3.py` দিয়ে, `--strict-review` সহ একটি temp ডিরেক্টরিতে।
- এরপর `qtopics.json` ও `qtreqs.json` কপি হয় `quran/60d0194731042b0b/`-এ।
- Review সিদ্ধান্ত থাকে `tools/subjective_v3_review.json`-এ। সরাসরি `qtopics.json`/`qtreqs.json` হাতে বদলাবেন না।
- Rubric: 2 = সরাসরি বিষয়ের, 1 = সংশ্লিষ্ট, 0 = ভুল।
- Regression টেস্ট বদলাবেন না, ডেটা টেস্টের সাথে মেলাতে হবে: `tools/test_subjective_review.py`, `tools/test_subjective_search.js`।
- "সেরা" বা "সর্বোত্তম" দাবি প্রকাশ করবেন না, যতক্ষণ মানুষ বিশেষজ্ঞের পর্যালোচনা না হয়।

## Git ও প্রকাশ

- Commit বা push-এর আগে ব্যবহারকারীর স্পষ্ট অনুমতি নিন। Push লাইভ সাইট (husban.org) বদলায়।
- `tools/__pycache__/` কখনো commit করবেন না। `publish.sh` `git add -A` চালায়, তাই push-এর আগে এটি বাদ দিন।
- `publish.sh` দুটি remote-এ push করে: `origin` (public) ও `private`।

## যাচাই

- পরিবর্তনের পর browser-এ `localhost:8080` (বা স্থানীয় সার্ভার) দিয়ে যাচাই করুন: `#/`, `#/ask`, `#/topics`, `#/ilm/qw`, `#/dhikr/hamd`, `#/quran/2/255`।
- কনসোলে নতুন error না থাকা, এবং কোনো ৪০৪ না থাকা নিশ্চিত করুন।
- ঘড়ির সময় বা এক-সেকেন্ডের প্রগ্রেস বারের পার্থক্য তুলনায় উপেক্ষা করুন।
