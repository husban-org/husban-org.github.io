/* কুরআন বনাম নাস্তিকতা: route #/qva, #/qva/c/<category>, #/qva/a/<answer>.
   Content comes from assets/qva-data.json (published answers only). Verses are read from the app's own Quran data.
   Inside text fields:  [words](https://...)  = outside source,  {words|52:35-36} = verse that opens in the bottom sheet. */
(function () {
  'use strict';
  // Put the "report a mistake" contact link here (mailto: or https:). Empty = the button says the link is not set yet.
  const REPORT_URL = '';
  const SAVE_KEY = 'qva_saved_v1', SCROLL_KEY = 'qva_return_v1';
  const SELF = document.currentScript && document.currentScript.src;
  const VER = (SELF && (SELF.match(/[?&]v=([\w-]+)/) || [])[1]) || '';
  const DATA_URL = 'assets/qva-data.json' + (VER ? '?v=' + VER : '');
  let data = null, loading = null, failed = false;

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bn = n => (typeof toBn === 'function' ? toBn(n) : String(n));
  const ic = (name, cls) => `<span class="ms ${cls || 'ms-sm'}" aria-hidden="true">${name}</span>`;

  function load() {
    if (data) return Promise.resolve(data);
    if (!loading) loading = fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('qva'); return r.json(); })
      .then(j => { data = j; failed = false; return j; })
      .catch(() => { failed = true; loading = null; return null; });
    return loading;
  }
  const saved = () => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '[]'); } catch (e) { return []; } };
  const setSaved = a => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(a)); } catch (e) {} };
  const answerById = id => data && data.answers.find(a => a.id === id);
  const catById = id => data && data.categories.find(c => c.id === id);
  const inCat = id => data.answers.filter(a => a.category === id).sort((a, b) => (a.lesson || 0) - (b.lesson || 0));
  const hashOf = a => '#/qva/a/' + a.id;
  const plain = t => String(t || '').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/\{([^{}|]+)\|[^{}]+\}/g, '$1');

  /* ---------- text: paragraphs + inline links (escape first, then turn the markers into tags) ---------- */
  function rich(t) {
    return String(t || '').split(/\n{2,}/).map(p => '<p>' + esc(p)
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_, w, u) => `<a class="src" href="${u}" target="_blank" rel="noopener noreferrer">${w}</a>`)
      .replace(/\{([^{}|]+)\|(\d{1,3}:\d{1,3}(?:-\d{1,3})?)\}/g, (_, w, r) => `<button type="button" class="ayah" data-ref="${r}">${w}</button>`)
      + '</p>').join('');
  }

  /* ---------- views ---------- */
  function itemBtn(a, showCat) {
    const c = showCat ? catById(a.category) : null;
    return `<button type="button" class="qva-item" onclick="location.hash='${hashOf(a)}'">` +
      (c ? `<span class="qva-tag">${esc(c.title)}</span>` : '') +
      `<strong>${a.lesson ? `<span class="qva-les">পাঠ ${bn(a.lesson)}</span> ` : ''}${esc(a.question)}</strong>` +
      `<span class="qva-one">${esc(a.short_answer)}</span></button>`;
  }
  function homeView() {
    const n = data.answers.length;
    const startId = data.start[0], startA = startId && answerById(startId);
    const course = inCat('existence');
    const sv = saved().map(answerById).filter(Boolean);
    return `<p class="amr-intro">আপনার মনে প্রশ্ন এলে ঘাবড়াবেন না। কুরআন নিজেই জ্ঞান, যুক্তি ও সুন্দর কথার মাধ্যমে বোঝাতে বলে (১৬:১২৫, ২৯:৪৬)। এখানে সাধারণ প্রশ্নগুলোর উত্তর কুরআন ও যুক্তি দিয়ে সাজানো আছে। কোথাও বিষয়টা আলিমদের মধ্যেও মতভেদের, সেটা খোলাখুলি বলা আছে।</p>
      <label class="search-box qva-search">${ic('search')}<input type="search" id="qvaSearch" placeholder="প্রশ্ন বা শব্দ লিখে খুঁজুন" aria-label="খুঁজুন" oninput="qvaFind()" autocomplete="off" /></label>
      <div id="qvaFound" hidden></div>
      <div id="qvaMain">
        ${startA ? `<button type="button" class="qva-start" onclick="location.hash='${hashOf(startA)}'">${ic('school', 'ms')}<span><small>এখান থেকে শুরু করুন</small><strong>আল্লাহর অস্তিত্ব: ${bn(course.length)}টি পাঠের ছোট কোর্স</strong></span>${ic('arrow_forward', 'ms')}</button>` : ''}
        ${sv.length ? `<h3 class="qva-h">সংরক্ষিত উত্তর</h3><div class="qva-list">${sv.map(a => itemBtn(a, true)).join('')}</div>` : ''}
        <h3 class="qva-h">বিষয় অনুযায়ী (${bn(n)}টি উত্তর)</h3>
        <div class="qva-cats">${data.categories.map(c => {
          const k = inCat(c.id).length;
          return `<button type="button" class="qva-cat${k ? '' : ' is-empty'}" ${k ? `onclick="location.hash='#/qva/c/${c.id}'"` : 'disabled'}>${ic(c.icon, 'ms')}<span><strong>${esc(c.title)}</strong><small>${esc(c.desc)}</small></span><em>${k ? bn(k) + 'টি' : 'শীঘ্রই'}</em></button>`;
        }).join('')}</div>
        ${reportNote()}
      </div>`;
  }
  function catView(c) {
    const list = inCat(c.id);
    return `<p class="amr-intro">${esc(c.desc)}</p><div class="qva-list">${list.map(a => itemBtn(a, false)).join('') || '<p class="sci-empty">এই বিষয়ে উত্তর শীঘ্রই আসছে।</p>'}</div>${reportNote()}`;
  }
  function details(items, cls) {
    return items.map(s => `<details class="qva-det ${cls || ''}"><summary><span>${esc(s.part || s.question)}</span>${ic('expand_more')}</summary><div class="qva-dbody">${rich(s.answer)}</div></details>`).join('');
  }
  function prose(t) { return t ? `<div class="qva-prose">${rich(t)}</div>` : ''; }
  function refParts(ref) { const m = ref.match(/^(\d+):(\d+)(?:-(\d+))?$/); return { n: +m[1], a: +m[2], b: +(m[3] || m[2]) }; }
  function refLabel(ref) {
    const r = refParts(ref);
    const name = (typeof Q_META !== 'undefined' && Q_META[r.n - 1]) ? 'সূরা ' + Q_META[r.n - 1].bn : 'সূরা ' + bn(r.n);
    return `${name} ${bn(r.n)}:${bn(r.a)}${r.b !== r.a ? '-' + bn(r.b) : ''}`;
  }
  function verseCard(q) {
    return `<div class="qva-verse" data-ref="${esc(q.ref)}"><button type="button" class="qva-vref ayah-open" data-ref="${esc(q.ref)}"><span>${refLabel(q.ref)}</span>${ic('arrow_forward')}</button><div class="qva-vtext"><p class="qva-wait">আয়াত লোড হচ্ছে...</p></div>${q.note ? `<div class="qva-vnote"><b>সহজ কথায়</b>${rich(q.note)}</div>` : ''}</div>`;
  }
  function answerView(a) {
    const c = catById(a.category), list = inCat(a.category), i = list.findIndex(x => x.id === a.id);
    const prev = a.lesson && list[i - 1], next = a.lesson && list[i + 1];
    const rel = (a.related || []).map(answerById).filter(Boolean);
    const h = t => `<h3 class="qva-h">${t}</h3>`;
    return `<article class="qva-ans">
      ${c ? `<div class="qva-tag">${esc(c.title)}${a.lesson ? ` · পাঠ ${bn(a.lesson)}` : ''}</div>` : ''}
      <h2 class="qva-q">${esc(a.question)}</h2>
      <section class="qva-claim"><h3>মূল দাবি</h3>${rich(a.claim)}</section>
      <section class="qva-short"><h3>এক কথায় উত্তর</h3>${rich(a.short_answer)}</section>
      ${h('একটা গল্প দিয়ে শুরু করি')}${prose(a.story)}
      ${h('ধাপে ধাপে জবাব')}${details(a.steps)}
      ${(a.science && a.science.length) ? h('বিজ্ঞান কী বলে, সহজ করে') + prose(a.science_intro) + details(a.science) : ''}
      ${h('কুরআনের আলোকে')}${prose(a.quran_intro)}${a.quran.map(verseCard).join('')}
      ${h('যুক্তির আলোকে')}${prose(a.reason_intro)}${(a.reason || []).map(r => `<div class="qva-prose"><h4>${esc(r.title)}</h4>${rich(r.text)}</div>`).join('')}
      ${h('পাল্টা প্রশ্ন')}${details(a.counter, 'qva-counter')}
      ${h('যা এই পাঠ দাবি করে না')}${prose(a.limits)}
      ${h('কথা বলবেন কীভাবে?')}${prose(a.how_to_say)}
      ${h('গল্পের শেষটুকু')}${prose(a.story_end)}
      <section class="qva-rem"><h3>মনে রাখুন</h3>${rich(a.remember)}</section>
      ${(prev || next) ? `<div class="qva-pn">${prev ? `<button type="button" onclick="location.hash='${hashOf(prev)}'">${ic('arrow_back')}<span>পাঠ ${bn(prev.lesson)}</span></button>` : '<span></span>'}${next ? `<button type="button" onclick="location.hash='${hashOf(next)}'"><span>পরের পাঠ ${bn(next.lesson)}</span>${ic('arrow_forward')}</button>` : ''}</div>` : ''}
      ${rel.length ? h('আরও পড়ুন') + `<div class="qva-list">${rel.map(r => itemBtn(r, false)).join('')}</div>` : ''}
      ${reportNote()}
    </article>`;
  }
  function reportNote() {
    if (!REPORT_URL) return ''; // no contact link yet: show no dead button
    return `<p class="qva-report">${ic('flag')} <button type="button" onclick="qvaReport()">ভুল চোখে পড়লে জানান</button></p>`;
  }

  /* ---------- verses: text comes from the app's own Quran data ---------- */
  function verseBlocks(ref) {
    const { n, a, b } = refParts(ref);
    return Promise.all([qLoad(n), qLoad('if' + n).catch(() => null)]).then(([d, f]) => {
      let h = '';
      for (let k = a; k <= b; k++) {
        const w = d.w && d.w[k - 1], ar = w ? w.filter((_, j) => j % 2 === 0).join(' ') : d.x[k - 1];
        const t = (Array.isArray(f) && f[k - 1]) || d.t[k - 1] || '';
        h += `<div class="qva-ay"><p class="qva-ar" dir="rtl" lang="ar">${esc(ar)} <span class="qva-no">﴿${bn(k)}﴾</span></p><p class="qva-bn">${esc(t)}</p></div>`;
      }
      return h;
    });
  }
  function hydrateVerses() {
    document.querySelectorAll('#qvaBody .qva-verse').forEach(box => {
      const out = box.querySelector('.qva-vtext');
      verseBlocks(box.dataset.ref).then(h => { out.innerHTML = h; })
        .catch(() => { out.innerHTML = '<p class="qva-wait">আয়াত লোড করা যায়নি। উপরের বাটনে চাপ দিয়ে দেখুন।</p>'; });
    });
  }

  /* ---------- bottom sheet (a native <dialog>, so the app's Back handling closes it too) ---------- */
  function sheetEl() {
    let d = $('qvaSheet'); if (d) return d;
    d = document.createElement('dialog'); d.id = 'qvaSheet'; d.className = 'qva-sheet'; d.setAttribute('aria-labelledby', 'qvaSheetT');
    d.innerHTML = '<div class="qva-sh-head"><span class="qva-sh-handle" aria-hidden="true"></span><div class="qva-sh-row"><strong id="qvaSheetT"></strong><button type="button" class="mini-btn x-btn" data-close aria-label="বন্ধ করুন"><span class="ms ms-sm" aria-hidden="true">close</span></button></div></div><div class="qva-sh-body"></div><div class="qva-sh-foot"><button type="button" class="qva-sh-read" data-read><span>রিডারে সূরাটি খুলুন</span><span class="ms ms-sm" aria-hidden="true">arrow_forward</span></button></div>';
    d.addEventListener('click', e => {
      if (e.target === d || e.target.closest('[data-close]')) d.close();
      else if (e.target.closest('[data-read]')) { const r = refParts(d.dataset.ref); d.close(); qvaOpenVerse(r.n, r.a); }
    });
    document.body.appendChild(d); return d;
  }
  function openSheet(ref) {
    const d = sheetEl();
    d.dataset.ref = ref;
    $('qvaSheetT').textContent = refLabel(ref);
    const body = d.querySelector('.qva-sh-body'); body.innerHTML = '<p class="qva-wait">আয়াত লোড হচ্ছে...</p>'; body.scrollTop = 0;
    if (!d.open) d.showModal();
    verseBlocks(ref).then(h => { if (d.dataset.ref === ref) body.innerHTML = h; })
      .catch(() => { body.innerHTML = '<p class="qva-wait">আয়াত লোড করা যায়নি।</p>'; });
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('#tab-qva .ayah, #tab-qva .ayah-open');
    if (t) { e.preventDefault(); openSheet(t.dataset.ref); }
  });
  // the reader, for someone who wants the whole surah; its back button returns here (see qBack in app.js)
  window.qvaOpenVerse = function (n, a) {
    const page = $('tab-qva');
    try {
      sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ hash: location.hash, top: page ? page.scrollTop : 0, open: [...document.querySelectorAll('#qvaBody details')].map(d => d.open) }));
    } catch (e) {}
    window.__qvaReturn = { at: '#/quran/' + n + '/' + a, to: location.hash };
    hideQva();
    openQuran(n, a);
  };

  /* ---------- page ---------- */
  function setBar(title, acts) { $('qvaTitle').textContent = title; $('qvaBarActs').innerHTML = acts || ''; }
  function actsFor(a) {
    const on = saved().includes(a.id);
    return `<button type="button" class="mini-btn x-btn${on ? ' on' : ''}" onclick="qvaSave('${a.id}')" aria-label="সংরক্ষণ করুন" aria-pressed="${on}">${ic(on ? 'bookmark_added' : 'bookmark')}</button><button type="button" class="mini-btn x-btn" onclick="qvaShare('${a.id}')" aria-label="শেয়ার করুন">${ic('share')}</button>`;
  }
  function render(parts) {
    const body = $('qvaBody'), page = $('tab-qva');
    if (!data) { body.innerHTML = `<p class="sci-empty">${failed ? 'লোড করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।' : 'লোড হচ্ছে...'}</p>`; setBar('কুরআন বনাম নাস্তিকতা'); return; }
    const kind = parts[1], id = parts[2];
    let ret = null;
    try { ret = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || 'null'); sessionStorage.removeItem(SCROLL_KEY); } catch (e) {}
    if (kind === 'a' && answerById(id)) {
      const a = answerById(id); setBar('উত্তর', actsFor(a)); body.innerHTML = answerView(a); hydrateVerses();
    } else if (kind === 'c' && catById(id)) {
      setBar(catById(id).title); body.innerHTML = catView(catById(id));
    } else { setBar('কুরআন বনাম নাস্তিকতা'); body.innerHTML = homeView(); }
    page.scrollTop = 0;
    if (ret && ret.hash === location.hash) {
      (ret.open || []).forEach((o, k) => { const d = body.querySelectorAll('details')[k]; if (d && o) d.open = true; });
      const apply = () => { page.scrollTop = ret.top; };
      requestAnimationFrame(() => { apply(); setTimeout(apply, 250); setTimeout(apply, 700); });
    }
  }
  let curParts = ['qva'];
  window.showQva = function (parts) {
    curParts = parts || ['qva'];
    const page = $('tab-qva'); if (!page) return;
    page.classList.add('open', 'active'); document.body.classList.add('sci-lock');
    render(curParts);
    if (!data) load().then(() => { if (page.classList.contains('open')) render(curParts); });
  };
  window.hideQva = function () {
    const p = $('tab-qva'); if (!p) return;
    p.classList.remove('open', 'active');
    const s = $('qvaSheet'); if (s && s.open) s.close();
    if (!document.querySelector('.sci-page.open')) document.body.classList.remove('sci-lock');
  };
  window.openQva = function () { location.hash = '#/qva'; };
  window.qvaBack = function () {
    const k = curParts[1], a = k === 'a' && answerById(curParts[2]);
    location.hash = a ? '#/qva/c/' + a.category : k === 'c' ? '#/qva' : '#/';
  };
  window.qvaFind = function () {
    const q = $('qvaSearch').value.trim().toLowerCase(), box = $('qvaFound'), main = $('qvaMain');
    if (!q) { box.hidden = true; main.hidden = false; return; }
    const hits = data.answers.filter(a => plain([a.question, a.claim, a.short_answer, a.remember, a.story].join(' ')).toLowerCase().includes(q));
    box.innerHTML = hits.length ? `<div class="qva-list">${hits.map(a => itemBtn(a, true)).join('')}</div>` : '<p class="sci-empty">কিছু পাওয়া যায়নি। অন্য শব্দে খুঁজুন।</p>';
    box.hidden = false; main.hidden = true;
  };
  window.qvaSave = function (id) {
    let s = saved(); const on = s.includes(id);
    s = on ? s.filter(x => x !== id) : s.concat(id); setSaved(s);
    $('qvaBarActs').innerHTML = actsFor(answerById(id));
    if (typeof showToast === 'function') showToast(on ? 'সংরক্ষণ থেকে সরানো হয়েছে' : 'উত্তরটি সংরক্ষিত হয়েছে');
  };
  window.qvaShare = function (id) {
    const a = answerById(id);
    // always the question and the short answer together, never the claim alone
    shareText(`${a.question}\n\n${plain(a.short_answer)}\n\n${location.origin}${location.pathname}${hashOf(a)}`);
  };
  window.qvaReport = function () {
    if (REPORT_URL) window.open(REPORT_URL, '_blank', 'noopener');
    else if (typeof showToast === 'function') showToast('যোগাযোগের লিংক এখনো বসানো হয়নি', 'info');
  };
})();
