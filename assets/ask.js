
(function () {
  var askBooted = false, askRouteFn = null, askReady = null;
  /* The data file is versioned by this script's own query string (see tools/stamp_assets.py). */
  var askVer = (document.currentScript && document.currentScript.src) ? new URL(document.currentScript.src).search : '';
  var askIndexUrl = 'assets/ask-index.json' + askVer;
  function askChunkUrl(i) { return 'assets/ask-details/' + ('0000' + i).slice(-4) + '.json' + askVer; }
  var askPulse = { on: false };
  function askBarFill() {
    return document.querySelector('#askLoader .ask-loader-bar i') || document.querySelector('.ask-loader-bar i');
  }
  function askPulseStep(t0) {
    if (!askPulse.on) return;
    var fill = askBarFill();
    if (!fill) { askPulse.on = false; return; }
    var x = ((performance.now() - t0) % 1800) / 1800;
    var v = 0.08 + 0.55 * (x < 0.6 ? x / 0.6 : (1 - (x - 0.6) / 0.4));
    if (!fill.style.transform || fill.style.transform.indexOf('scaleX') !== 0 || askPulse.on) fill.style.transform = 'scaleX(' + v.toFixed(3) + ')';
    requestAnimationFrame(function (t) { askPulseStep(t0); });
  }
  function askProgress(frac) {
    var bar = document.querySelector('#askLoader .ask-loader-bar');
    var pct = document.getElementById('askLoaderPct');
    if (!bar) return;
    var fill = bar.querySelector('i');
    if (frac == null) {
      if (!askPulse.on) { askPulse.on = true; askPulseStep(performance.now()); }
      if (pct) pct.textContent = '';
      return;
    }
    askPulse.on = false;
    var p = Math.max(0.02, Math.min(1, frac));
    fill.style.transform = 'scaleX(' + p + ')';
    if (pct) pct.textContent = String(Math.round(p * 100)).replace(/[0-9]/g, function (d) { return '০১২৩৪৫৬৭৮৯'[+d]; }) + '%';
  }
  var askDbP = null;
  function askDb() {
    if (!askDbP) {
      askDbP = new Promise(function (resolve, reject) {
        var req = indexedDB.open('husban-ask', 1);
        req.onupgradeneeded = function () { req.result.createObjectStore('data'); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    }
    return askDbP;
  }
  function askCacheGet(key) {
    var read = askDb().then(function (db) {
      return new Promise(function (resolve) {
        var r = db.transaction('data').objectStore('data').get(key);
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
    // A stuck IndexedDB connection must never block the page: fall back to the network.
    var guard = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 2500); });
    return Promise.race([read, guard]);
  }
  function askCachePut(key, val) {
    askDb().then(function (db) {
      db.transaction('data', 'readwrite').objectStore('data').put(val, key);
    }).catch(function () {});
  }
  var askManifestUrl = 'assets/ask-manifest.json' + askVer;
  var askManifestP = null;
  function askSig(m) { return [m.index || 0, m.ayahs || 0, (m.chunks || []).length, (m.chunks || [])[0] || 0].join('-'); }
  function askManifest() {
    if (!askManifestP) {
      askManifestP = askCacheGet('manifest').then(function (cached) {
        var fresh = fetch(askManifestUrl).then(function (r) { if (!r.ok) throw 0; return r.json(); })
          .then(function (m) { askCachePut('manifest', m); return m; });
        if (cached) { fresh.catch(function () {}); return cached; }
        return fresh.catch(function () { return {}; });
      });
    }
    return askManifestP;
  }
  function askFetchJson(url, onProgress, expected) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      var total = expected || +(r.headers.get('Content-Length') || 0);
      if (onProgress) onProgress(total ? 0.005 : null);
      if (!r.body || !r.body.getReader) return r.json();
      var reader = r.body.getReader(), chunks = [], got = 0;
      return (function read() {
        return reader.read().then(function (res) {
          if (res.done) return new Blob(chunks).text().then(function (txt) { return JSON.parse(txt); });
          chunks.push(res.value);
          got += res.value.length;
          if (onProgress) onProgress(total ? got / total : null);
          return read();
        });
      })();
    });
  }
  function askPruneCache() {
    askManifest().then(function (man) {
      var sig = askSig(man);
      askDb().then(function (db) {
        var c = db.transaction('data', 'readwrite').objectStore('data').openKeyCursor();
        c.onsuccess = function () {
          var cur = c.result;
          if (!cur) return;
          var k = String(cur.key);
          if (k !== 'manifest' && k.indexOf('surah:') !== 0 && k.indexOf(sig) === -1) cur.delete();
          cur.continue();
        };
      }).catch(function () {});
    });
  }
  function askLoadIndex() {
    return askManifest().then(function (man) {
      var key = 'idx:' + askSig(man);
      return askCacheGet(key).then(function (cached) {
        if (cached && cached.problems) return cached;
        return askFetchJson(askIndexUrl, askProgress, man.index).then(function (j) { askCachePut(key, j); return j; });
      });
    });
  }
  function askSetRoute(fn) { askRouteFn = fn; }
  function askBack() {
    var h = location.hash || '';
    if (h.indexOf('#/ask') === 0 && askCurHash() !== '#/') { history.back(); return; }
    if (typeof goHome === 'function') goHome();
  }
  window.askBack = askBack;
  /* Ask routes live under #/ask so the app router accepts them: #/ask, #/ask/c/…, #/ask/q/…, #/ask/s/… */
  function askCurHash() {
    var h = location.hash || '';
    if (h.indexOf('#/ask') !== 0) return '#/';
    return '#/' + h.slice(5).replace(/^\/+/, '');
  }
  function askHash(h) {
    var s = String(h).replace(/^#\/?/, '');
    return s ? '#/ask/' + s : '#/ask';
  }
  var askBootTimer = 0;
  function askShowBootSoon() {
    clearTimeout(askBootTimer);
    askBootTimer = setTimeout(function () {
      var sk = document.getElementById('askLoader');
      if (sk) sk.hidden = false;
    }, 1000);
  }
  function askHideSkeleton() {
    clearTimeout(askBootTimer);
    var sk = document.getElementById('askLoader');
    if (sk && sk.parentNode) sk.parentNode.removeChild(sk);
  }
  async function askBoot() {
    var askRoot = document.getElementById('tabAsk');
    var qStudy;
    askShowBootSoon();

const DATA = await askLoadIndex().finally(askHideSkeleton);
DATA.problems.forEach(function (p) { p.guidance = p.guidance || ''; p.notes = p.notes || ''; p.qrefs = p.qrefs || []; p.qprose = p.qprose || []; });
setTimeout(askPruneCache, 8000);
var askById = {};
DATA.problems.forEach(function (p) { askById[p.id] = p; });
var ASK_CHUNK = (DATA.meta && DATA.meta.detailChunk) || 250;
var askChunkDone = {}, askChunkP = {}, askFillI = 0;
function askChunkTotal() { return Math.ceil(DATA.problems.length / ASK_CHUNK); }
function askChunkOf(id) { return Math.floor((+id) / ASK_CHUNK); }
function askMergeChunk(c) {
  Object.keys(c.problems || {}).forEach(function (id) { var p = askById[id]; if (!p) return; p.guidance = c.problems[id].guidance || ''; p.notes = c.problems[id].notes || ''; });
}
var askAyahsP = null, askAyahsFailed = false;
function ayahsReady() {
  var ks = Object.keys(DATA.ayahs);
  return ks.length > 0 && !!DATA.ayahs[ks[0]].ar;
}
function askLoadAyahs() {
  if (askAyahsP) return askAyahsP;
  var url = 'assets/ask-ayahs.json' + askVer;
  askAyahsP = askManifest().then(function (man) {
    var key = 'ayahs:' + askSig(man);
    return askCacheGet(key).then(function (cached) {
      if (cached && Object.keys(cached).length) return cached;
      return askFetchJson(url, askProgress, man.ayahs).then(function (j) { askCachePut(key, j); return j; });
    });
  }).then(function (all) {
    Object.keys(all || {}).forEach(function (k) { if (!DATA.ayahs[k] || !DATA.ayahs[k].ar) DATA.ayahs[k] = all[k]; });
    DATA.problems.forEach(function (p) { (p.refs || []).forEach(function (r) { r.verses = (r.keys || []).map(function (k) { return DATA.ayahs[k]; }); }); });
  }).catch(function () { askAyahsP = null; askAyahsFailed = true; });
  return askAyahsP;
}
var askPriority = 0;
function askLoadChunk(i, quiet) {
  if (i < 0 || i >= askChunkTotal()) return Promise.resolve();
  if (askChunkDone[i]) return Promise.resolve();
  if (askChunkP[i]) return askChunkP[i];
  var url = askChunkUrl(i);
  askChunkP[i] = askManifest().then(function (man) {
    var key = 'chunk:' + i + ':' + askSig(man);
    return askCacheGet(key).then(function (cached) {
      if (cached) return cached;
      return askFetchJson(url, quiet ? null : askProgress, (man.chunks || [])[i]).then(function (c) { askCachePut(key, c); return c; });
    });
  }).then(function (c) {
    if (c) askMergeChunk(c);
    askChunkDone[i] = true;
    delete askChunkP[i];
  }).catch(function () { delete askChunkP[i]; });
  return askChunkP[i];
}
var askRefreshT = 0;
function askSoftRefresh() {
  var ae = document.activeElement;
  if (ae && /^(input|textarea|select)$/i.test(ae.tagName)) return;
  if (!/^#\/ask\/(c\/|q\/)/.test(location.hash)) return;
  clearTimeout(askRefreshT);
  askRefreshT = setTimeout(function () {
    var y = window.scrollY;
    if (askRouteFn) askRouteFn();
    window.scrollTo(0, y);
  }, 350);
}
function askFillAll() {
  if (askPriority) { setTimeout(askFillAll, 120); return; }
  if (askFillI >= askChunkTotal()) return;
  askLoadChunk(askFillI, true).then(function () {
    askFillI++;
    askSoftRefresh();
    setTimeout(askFillAll, 60);
  });
}
var askCenterTimer = 0;
function askCenterShow() {
  clearTimeout(askCenterTimer);
  askCenterTimer = setTimeout(function () {
    var el = document.getElementById('askCenter');
    if (!el || !el.hidden) return;
    el.hidden = false;
    el.innerHTML = '<div id="askLoader" class="ask-loader"><img class="ask-loader-logo" src="icons/husban-splash-logo.svg" alt=""><div class="ask-loader-bar"><i></i></div><span id="askLoaderPct" class="ask-loader-pct" aria-live="polite"></span></div>';
  }, 600);
}
function askCenterHide() {
  clearTimeout(askCenterTimer);
  var el = document.getElementById('askCenter');
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
}
const PR_CONS = {
      'ب': 'ব', 'ت': 'ত', 'ث': 'ছ', 'ج': 'জ', 'ح': 'হ', 'خ': 'খ', 'د': 'দ', 'ذ': 'য', 'ر': 'র', 'ز': 'য', 'س': 'স', 'ش': 'শ', 'ص': 'স', 'ض': 'দ',
      'ط': 'ত', 'ظ': 'য', 'غ': 'গ', 'ف': 'ফ', 'ق': 'ক্ব', 'ك': 'ক', 'ل': 'ল', 'م': 'ম', 'ن': 'ন', 'ه': 'হ'
    };
    const PR_SIGN = { a: 'া', i: 'ি', u: 'ু', ai: 'ী', au: 'ূ' };
    const PR_IND = { a: 'আ', i: 'ই', u: 'উ' };
    const PR_HAMZA = new Set(['ء', 'أ', 'إ', 'ؤ', 'ئ']);
    const PR_MARKS = new Set(['\u064B', '\u064C', '\u064D', '\u064E', '\u064F', '\u0650', '\u0651', '\u0652', '\u0653', '\u0654', '\u0655', '\u0656', '\u0657', '\u065E', '\u0670', '\u06E1', '\u06E2', '\u06E5', '\u06E6', '\u06E7', '\u06ED', '\u06D6', '\u06D7', '\u06D8', '\u06DA', '\u06DB', '\u06DC', '\u06DE', '\u06E0', '\u06E4', '\u06E8', '\u06E9', '\u06EA', '\u06EC', '\u0640']);
    const prCache = new Map();

    function prUnits(w) {
      const u = [];
      for (const ch of w) {
        if (PR_MARKS.has(ch)) { if (u.length) u[u.length - 1].m.push(ch); }
        else u.push({ c: ch, m: [] });
      }
      return u.map(x => {
        const m = x.m, has = c => m.includes(c);
        let v = null, tan = false;
        // Uthmani open tanwin: inverted damma = an, fatha with two dots = un, subscript alef = in
        if (has('ً') || has('ٗ')) { v = 'a'; tan = true; } else if (has('ٌ') || has('ٞ')) { v = 'u'; tan = true; } else if (has('ٍ') || has('ٖ')) { v = 'i'; tan = true; }
        else if (has('َ')) v = 'a'; else if (has('ُ')) v = 'u'; else if (has('ِ')) v = 'i';
        const lg = has('ٰ') ? 'a' : has('ۥ') ? 'u' : (has('ۦ') || has('ۧ')) ? 'i' : null;
        if (!v && lg) v = lg;
        return { c: x.c, v, tan, lg, sh: has('ّ'), sk: has('ْ') || has('ۡ'), md: has('ٓ') };
      });
    }

    function prWord(w) {
      if (prCache.has(w)) return prCache.get(w);
      const u = prUnits(w); let out = '', last = '';
      const push = s => { out += s; };
      for (let i = 0; i < u.length; i++) {
        const x = u[i], prev = u[i - 1] || null, nx = u[i + 1] || null, c = x.c;
        const bare = !x.v && !x.sk && !x.sh && !x.md;
        // alif and alif maksura
        if (c === 'آ') { if (!(prev && prev.v === 'a')) push('আ'); continue; }
        if (c === 'ا' || c === 'ى') {
          if (bare && prev && (prev.v === 'a')) continue;            // long a already written with the sign
          if (bare && prev && prev.c === 'ا' && prev.md) continue;
          if (bare && prev && (prev.v === 'i' || prev.v === 'u') && c === 'ى') continue;
          if (bare && prev) { push('া'); continue; }
          if (x.md) { if (!(prev && prev.v === 'a')) push('আ'); continue; }
          if (c === 'ا' && x.v) { push(PR_IND[x.v] || 'আ'); if (x.tan) push('ন'); continue; }
          if (i === 0 && bare) push('আ'); else if (bare) push('আ');
          continue;
        }
        if (c === 'ٱ') {
          if (i === 0) { const n = nx && nx.c === 'ل' ? 'আ' : 'ই'; push(n); }
          continue;
        }
        if (PR_HAMZA.has(c)) {
          if (c === 'أ' && x.md) { push('আ'); continue; }
          if (x.v) {
            const v = x.v === 'a' && c === 'إ' ? 'i' : x.v;
            const lg2 = !x.tan && nx && !nx.v && !nx.sh && ((v === 'u' && nx.c === 'و') || (v === 'i' && nx.c === 'ي'));
            push(lg2 ? (v === 'u' ? 'ঊ' : 'ঈ') : (PR_IND[v] || 'আ')); if (lg2) i++; if (x.tan) push('ন'); continue;
          }
          if (x.sk || x.sh) { push('’'); continue; }
          push(c === 'إ' ? 'ই' : 'আ'); continue;
        }
        if (c === 'ع') {
          if (x.v) {
            const lg2 = !x.tan && nx && !nx.v && !nx.sh && ((x.v === 'u' && nx.c === 'و') || (x.v === 'i' && nx.c === 'ي'));
            push((x.sh ? '’' : '') + (lg2 ? (x.v === 'u' ? 'ঊ' : 'ঈ') : (PR_IND[x.v] || 'আ'))); if (lg2) i++; if (x.tan) push('ন');
          }
          else push('’');
          continue;
        }
        // silent lam of the definite article before a shadda letter
        if (c === 'ل' && bare && prev && (prev.c === 'ٱ' || prev.c === 'ا') && nx && nx.sh) continue;
        let base;
        if (c === 'و') {
          if (!x.v && prev && prev.v === 'u' && !prev.lg && !prev.tan && !x.sh) { out = out.replace(/ু$/, 'ূ'); if (!/ূ$/.test(out)) push('ূ'); continue; }
          if (!x.v && !x.sh && prev && prev.v === 'a') { push('ও'); continue; }
          if (!x.v && !x.sh) { push('ও'); continue; }
          base = 'ওয়';
        } else if (c === 'ي') {
          if (!x.v && prev && prev.v === 'i' && !prev.lg && !prev.tan && !x.sh) { out = out.replace(/ি$/, 'ী'); if (!/ী$/.test(out)) push('ী'); continue; }
          if (!x.v && !x.sh) { push('ই'); continue; }
          if (x.sh && prev && prev.v === 'i') base = 'য়';
          else base = (prev && (prev.v === 'a' || prev.c === 'ا')) ? 'য়' : 'ইয়';
        } else if (c === 'ة') {
          base = x.v ? 'ত' : 'হ';
        } else if (PR_CONS[c]) base = PR_CONS[c];
        else { push(c); continue; }
        // consonant (with optional shadda), then its vowel
        if (x.sh) {
          const sunLam = prev && prev.c === 'ل' && !prev.v && !prev.sk && !prev.sh && u[i - 2] && (u[i - 2].c === 'ٱ' || u[i - 2].c === 'ا');
          if (sunLam) push(base === 'ল' ? 'ল্ল' : base + '-' + base);    // আল্লাহ, but আর-রাহমান, আস-সালাত
          else if (base === 'র' || base === 'হ') push(base + base);
          else if (base === 'ক্ব') push('ক্ক');
          else if (base === 'ওয়') push('ওয়্য');
          else if (base === 'ইয়') push('য়্য');
          else push(base + '্' + (base === 'য়' ? 'য' : base));
        } else push(base);
        if (x.v) {
          let v = x.v, s = PR_SIGN[v];
          const nlong = nx && !nx.v && !nx.sk && !nx.sh && ((v === 'u' && nx.c === 'و') || (v === 'i' && nx.c === 'ي'));
          if (!x.tan && !x.lg && nlong) { s = PR_SIGN[v === 'u' ? 'au' : 'ai']; }
          if (x.lg === 'u' || x.lg === 'i') s = PR_SIGN[x.lg === 'u' ? 'au' : 'ai'];
          push(s);
          if (x.tan) push('ন');
        }
      }
      out = out.replace(/ূ{2,}/g, 'ূ').replace(/ী{2,}/g, 'ী');
      prCache.set(w, out);
      return out;
    }

    // the separate letters at the start of some surahs are read by their names
    const PR_LETTERS = { 'الم': 'আলিফ লাম মিম', 'المص': 'আলিফ লাম মিম সাদ', 'الر': 'আলিফ লাম রা', 'المر': 'আলিফ লাম মিম রা', 'كهيعص': 'কাফ হা ইয়া আইন সাদ', 'طه': 'ত্বা হা', 'طس': 'ত্বা সিন', 'طسم': 'ত্বা সিন মিম', 'يس': 'ইয়া সিন', 'ص': 'সাদ', 'حم': 'হা মিম', 'عسق': 'আইন সিন কাফ', 'ق': 'কাফ', 'ن': 'নুন' };
    function prFor(w, a) {
      if (a === 1 || a === 2) { const k = w.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, ''); if (PR_LETTERS[k] && (a === 1 || k === 'عسق')) return PR_LETTERS[k]; }
      return prWord(w);
    }


const L = (bn, en) => bn;
function qNum(n) { return String(n).replace(/\d/g, function (d) { return '০১২৩৪৫৬৭৮৯'[+d]; }); }
var SCI_META = DATA.sciMeta || [];
var SCI_ICONS = DATA.sciIcons || [];
var state = { q: {}, qm: { v: [] }, settings: {} };
try {
  var _sharedState = JSON.parse(localStorage.getItem('quranic_timeline_v5_alarm') || 'null');
  if (_sharedState && _sharedState.qm && Array.isArray(_sharedState.qm.v)) state.qm = _sharedState.qm;
} catch (e) {}
var qv = { n: null };
function saveState() {
  try { localStorage.setItem('husban-life-mem', JSON.stringify({ v: state.qm.v })); } catch (e) {}
  try {
    var st = JSON.parse(localStorage.getItem('quranic_timeline_v5_alarm') || '{}') || {};
    st.qm = { v: state.qm.v };
    localStorage.setItem('quranic_timeline_v5_alarm', JSON.stringify(st));
  } catch (e) {}
}
function qData(key) {
  if (key === 'study') return DATA.studyFull;
  var s = null;
  if (typeof key === 'number' && isFinite(key)) s = key;
  else if (/^\d+$/.test(String(key))) s = Number(key);
  else if (typeof key === 'string' && /^(if|az|mk)\d+$/.test(key)) s = Number(key.replace(/^(if|az|mk)/, ''));
  else return null;
  var ex = (DATA.verseExtras || {})[s];
  if (!ex) return null;
  return { x: ex.x, t: ex.t, w: [] };
}
function qLoad(key) {
  if (key === 'study') return Promise.resolve(DATA.studyFull);
  if (typeof key === 'string' && key.charAt(0) === 'l' && /^\d+$/.test(key.slice(1))) return Promise.resolve((DATA.lessons || {})[key.slice(1)] || {});
  return Promise.resolve(qData(key));
}
function qArabic(d, a) { return d && d.x ? (d.x[a - 1] || '') : ''; }
function qVerseKeys(ns) { return ns; }
function qTrOn() { return (window.__readerPrefs && window.__readerPrefs.translations) || ['if']; }
function qTrText(n, a, k, d) {
  var v = DATA.ayahs[n + ':' + a];
  if (v && v.translations) return v.translations[k] || '';
  return d && d.t ? (d.t[a - 1] || '') : '';
}
function qVerseCard(n, a, d) {
  var key = n + ':' + a;
  if (window.__readerVerseHTML && DATA.ayahs[key]) return window.__readerVerseHTML(DATA.ayahs[key]);
  var ar = d && d.x ? (d.x[a - 1] || '') : '';
  var bn2 = d && d.t ? (d.t[a - 1] || '') : '';
  var escS = function (t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  return '<article class="ak-q-ayah" data-verse="' + key + '"><div class="ak-q-ayah-top"><span class="ak-badge">' + qNum(n) + ':' + qNum(a) + '</span></div>' +
    '<p class="ak-q-plain" style="display:block" dir="rtl" lang="ar">' + escS(ar) + '</p>' +
    (bn2 ? '<div class="ak-q-trs"><div class="ak-q-tr1"><p class="ak-q-tr">' + escS(bn2) + '</p><small class="ak-q-trn">মুহিউদ্দীন খান</small></div></div>' : '') + '</article>';
}
function qGo(a) {}
function xGoVerse(n, a) { if (window.__openVerse) window.__openVerse(n, a); }
function qOpen(n, a) { if (window.__openVerse) window.__openVerse(n, a || 1); }
if (!document.getElementById('askQPage')) { var _qp = document.createElement('div'); _qp.id = 'askQPage'; _qp.style.display = 'none'; askRoot.appendChild(_qp); }

qStudy = (() => {
  // the two big datasets come as one asset (study.json) that loads together with the first surah
  let data, rulings, ready = false;
  const init = () => {
    if(ready) return true;
    const d = qData('study'); if(!d) return false;
    ready = true; data = d.d; rulings = d.r;
    for (const [ref, features] of Object.entries(rulings.index)) Object.assign(data.index[ref], features);
    return true;
  };
  // story style lessons: which verse has which kind; the text loads per surah from l{n}.json
  const lessonIdx = {"1:1":{"lessons":1},"1:2":{"commands":1},"1:4":{"lessons":1},"1:5":{"commands":1},"1:6":{"lessons":1},"1:7":{"prohibitions":1},"2:21":{"commands":1},"2:22":{"lessons":1,"science":1,"art":["galaxy_filaments"]},"2:30":{"history":1,"art":["evolution"]},"2:31":{"history":1},"2:34":{"history":1},"2:35":{"history":1},"2:37":{"lessons":1},"2:42":{"prohibitions":1},"2:43":{"commands":1},"2:44":{"lessons":1},"2:45":{"commands":2},"2:83":{"commands":1},"2:85":{"prohibitions":1},"2:104":{"commands":1},"2:110":{"commands":1},"2:115":{"lessons":1},"2:124":{"history":1},"2:125":{"history":1},"2:127":{"history":1},"2:129":{"history":1},"2:132":{"lessons":1},"2:143":{"lessons":1},"2:152":{"commands":1},"2:153":{"commands":1},"2:155":{"lessons":1},"2:156":{"commands":1},"2:164":{"science":2,"art":["water"]},"2:168":{"commands":1},"2:173":{"prohibitions":1},"2:177":{"lessons":1},"2:178":{"commands":1},"2:179":{"lessons":1},"2:183":{"commands":1,"art":["fasting"]},"2:184":{"commands":1,"art":["fasting"]},"2:185":{"lessons":1},"2:186":{"commands":1},"2:188":{"prohibitions":1},"2:189":{"science":1},"2:190":{"commands":1},"2:195":{"commands":2},"2:197":{"commands":1},"2:201":{"commands":1},"2:208":{"commands":1},"2:214":{"lessons":1},"2:215":{"commands":1},"2:219":{"prohibitions":1},"2:220":{"commands":1},"2:221":{"commands":1},"2:222":{"commands":1},"2:228":{"commands":1},"2:229":{"commands":1},"2:233":{"commands":1,"science":1,"art":["breastfeeding"]},"2:234":{"commands":1},"2:238":{"commands":1},"2:239":{"commands":1},"2:245":{"commands":1},"2:246":{"history":1},"2:249":{"history":1},"2:251":{"history":1},"2:255":{"lessons":1},"2:256":{"lessons":1},"2:258":{"history":1,"art":["kelvin"]},"2:259":{"history":1},"2:260":{"history":1},"2:261":{"lessons":1},"2:262":{"commands":1},"2:263":{"lessons":1},"2:264":{"prohibitions":1,"art":["weathering_erosion"]},"2:267":{"commands":1},"2:268":{"lessons":1},"2:271":{"lessons":1},"2:275":{"prohibitions":1},"2:276":{"lessons":1},"2:278":{"commands":1},"2:280":{"commands":1},"2:282":{"commands":1},"2:283":{"commands":1},"2:284":{"lessons":1},"2:285":{"lessons":1},"2:286":{"lessons":1},"3:8":{"lessons":1},"3:51":{"commands":1},"3:71":{"prohibitions":1},"3:92":{"commands":1},"3:102":{"commands":1},"3:103":{"commands":1},"3:104":{"commands":1},"3:105":{"prohibitions":1},"3:120":{"commands":1},"3:123":{"commands":1},"3:130":{"prohibitions":1},"3:132":{"commands":1},"3:133":{"commands":1},"3:134":{"commands":1},"3:135":{"lessons":1},"3:137":{"commands":1},"3:139":{"commands":1},"3:156":{"prohibitions":1},"3:159":{"commands":1},"3:161":{"prohibitions":1},"3:169":{"prohibitions":1},"3:173":{"lessons":1},"3:175":{"commands":1},"3:180":{"prohibitions":1},"3:185":{"lessons":1},"3:186":{"commands":1},"3:190":{"science":1},"3:200":{"commands":1},"4:1":{"commands":1},"4:2":{"prohibitions":1},"4:3":{"commands":1},"4:4":{"commands":1},"4:5":{"commands":1},"4:6":{"commands":1},"4:7":{"lessons":1},"4:8":{"commands":1},"4:11":{"commands":1},"4:12":{"commands":1},"4:13":{"lessons":1},"4:19":{"commands":1},"4:20":{"prohibitions":1},"4:23":{"prohibitions":1},"4:24":{"commands":1},"4:25":{"commands":1},"4:29":{"prohibitions":1},"4:32":{"prohibitions":1},"4:34":{"commands":1},"4:35":{"commands":1},"4:36":{"commands":1},"4:43":{"prohibitions":1},"4:56":{"science":1,"art":["skin_nerves"]},"4:58":{"commands":1},"4:79":{"lessons":1},"4:82":{"lessons":1},"4:85":{"lessons":1},"4:86":{"commands":1},"4:92":{"commands":1},"4:93":{"prohibitions":1},"4:101":{"commands":1},"4:103":{"commands":1},"4:107":{"prohibitions":1},"4:114":{"lessons":1},"4:128":{"lessons":1},"4:135":{"commands":1},"4:148":{"prohibitions":1},"4:171":{"prohibitions":1},"4:176":{"commands":1},"5:1":{"commands":1},"5:2":{"commands":1},"5:3":{"prohibitions":1,"lessons":1},"5:6":{"commands":1},"5:8":{"commands":1},"5:27":{"history":1},"5:28":{"lessons":1},"5:31":{"history":1,"art":["crow"]},"5:32":{"lessons":1},"5:35":{"commands":1},"5:38":{"prohibitions":1},"5:42":{"commands":1},"5:45":{"commands":1},"5:48":{"commands":1},"5:54":{"lessons":1},"5:67":{"commands":1},"5:69":{"lessons":1},"5:72":{"lessons":1},"5:75":{"lessons":1},"5:77":{"prohibitions":1},"5:79":{"lessons":1},"5:87":{"prohibitions":1},"5:88":{"commands":1},"5:89":{"commands":1},"5:90":{"prohibitions":1},"5:91":{"lessons":1},"5:92":{"commands":1},"5:95":{"prohibitions":1},"5:100":{"lessons":1},"5:101":{"prohibitions":1},"5:104":{"lessons":1},"5:105":{"commands":1},"5:106":{"commands":1},"5:110":{"history":1},"5:112":{"history":1},"5:116":{"lessons":1},"5:119":{"lessons":1},"6:1":{"lessons":1},"6:11":{"commands":1},"6:32":{"lessons":1},"6:38":{"science":2,"art":["colonies"]},"6:52":{"prohibitions":1},"6:54":{"lessons":1},"6:59":{"lessons":1},"6:60":{"science":1},"6:68":{"prohibitions":1},"6:74":{"history":1,"art":["venus"]},"6:76":{"history":1,"art":["venus"]},"6:82":{"lessons":1},"6:95":{"science":1,"art":["nutrient_cycle","atoms"]},"6:96":{"science":2},"6:97":{"science":1},"6:99":{"science":2},"6:103":{"lessons":1},"6:108":{"prohibitions":1},"6:116":{"lessons":1},"6:120":{"prohibitions":1},"6:121":{"prohibitions":1},"6:122":{"lessons":1},"6:125":{"science":1,"art":["hypoxia","atmospheric_pressure"]},"6:141":{"commands":1},"6:151":{"prohibitions":1},"6:152":{"commands":1},"6:153":{"commands":1},"6:160":{"lessons":1},"6:162":{"commands":1},"6:164":{"lessons":1},"6:165":{"lessons":1},"7:8":{"lessons":1},"7:11":{"history":1},"7:23":{"lessons":1},"7:26":{"lessons":1},"7:27":{"prohibitions":1},"7:28":{"prohibitions":1},"7:29":{"commands":1},"7:31":{"commands":2},"7:32":{"lessons":1},"7:33":{"prohibitions":1},"7:55":{"commands":1},"7:56":{"prohibitions":1},"7:57":{"science":2},"7:59":{"history":1,"art":["noah"]},"7:65":{"history":1},"7:73":{"history":1},"7:78":{"science":1},"7:80":{"history":1},"7:85":{"history":1},"7:91":{"science":1},"7:96":{"lessons":1},"7:104":{"history":1},"7:107":{"history":1},"7:116":{"history":1},"7:124":{"history":1},"7:128":{"commands":1},"7:133":{"history":1},"7:138":{"history":1},"7:142":{"history":1},"7:143":{"history":1},"7:148":{"history":1},"7:150":{"history":1},"7:156":{"lessons":1},"7:157":{"lessons":1},"7:158":{"commands":1},"7:172":{"lessons":1},"7:175":{"lessons":1},"7:179":{"lessons":1},"7:180":{"commands":1},"7:185":{"science":1},"7:188":{"lessons":1},"7:191":{"lessons":1},"7:199":{"commands":2},"7:200":{"commands":1},"7:204":{"commands":1},"7:205":{"commands":1},"8:2":{"lessons":1},"8:11":{"science":1},"8:15":{"prohibitions":1},"8:17":{"lessons":1},"8:20":{"commands":1},"8:22":{"lessons":1},"8:24":{"commands":1},"8:25":{"prohibitions":1},"8:27":{"prohibitions":1},"8:28":{"lessons":1},"8:29":{"lessons":1},"8:30":{"history":1},"8:45":{"commands":1},"8:46":{"commands":2},"8:47":{"prohibitions":1},"8:53":{"lessons":1},"8:58":{"commands":1},"8:60":{"commands":1},"8:61":{"commands":1},"8:63":{"lessons":1},"8:72":{"lessons":1},"8:75":{"lessons":1},"9:6":{"commands":1},"9:7":{"commands":1},"9:18":{"lessons":1},"9:23":{"prohibitions":1},"9:24":{"lessons":1},"9:25":{"history":1},"9:28":{"commands":1,"art":["distance"]},"9:34":{"prohibitions":1,"art":["celsius"]},"9:36":{"science":2},"9:38":{"commands":1},"9:40":{"history":1},"9:60":{"commands":1},"9:71":{"lessons":1},"9:72":{"lessons":1},"9:103":{"commands":1},"9:105":{"lessons":1},"9:108":{"lessons":1},"9:111":{"lessons":1},"9:112":{"lessons":1},"9:113":{"prohibitions":1},"9:119":{"commands":2},"9:122":{"commands":1},"9:128":{"lessons":1},"9:129":{"commands":1},"10:5":{"science":3,"art":["moonlight"]},"10:6":{"science":1},"10:12":{"lessons":1},"10:24":{"lessons":1},"10:25":{"commands":1},"10:26":{"lessons":1},"10:31":{"science":1},"10:36":{"lessons":1},"10:37":{"lessons":1},"10:57":{"lessons":1},"10:58":{"lessons":1},"10:62":{"lessons":1},"10:71":{"history":1},"10:90":{"history":1},"10:92":{"history":1,"art":["mummy"]},"10:98":{"history":1},"10:99":{"lessons":1},"10:107":{"lessons":1},"10:109":{"commands":1},"11:2":{"commands":1},"11:3":{"commands":1},"11:6":{"lessons":1},"11:7":{"science":1},"11:15":{"lessons":1},"11:25":{"history":1},"11:37":{"history":1},"11:40":{"history":1,"art":["noah"]},"11:41":{"commands":1},"11:43":{"history":1},"11:45":{"history":1},"11:50":{"history":1},"11:52":{"commands":1},"11:61":{"history":1},"11:69":{"history":1},"11:72":{"history":1},"11:75":{"lessons":1},"11:78":{"history":1},"11:85":{"commands":1},"11:88":{"history":1},"11:112":{"commands":2},"11:113":{"prohibitions":1},"11:114":{"commands":1},"11:115":{"commands":1},"11:123":{"commands":1},"12:3":{"lessons":1},"12:4":{"history":1},"12:8":{"history":1},"12:15":{"history":1},"12:18":{"lessons":1},"12:23":{"history":1,"art":["door_locks"]},"12:24":{"lessons":1},"12:33":{"lessons":1},"12:39":{"history":1},"12:47":{"science":1},"12:53":{"lessons":1},"12:55":{"history":1},"12:87":{"commands":2},"12:90":{"lessons":1},"12:92":{"lessons":1},"12:100":{"history":1},"12:101":{"lessons":1},"12:108":{"commands":1},"12:111":{"lessons":1},"13:2":{"science":1,"art":["dark_energy"]},"13:3":{"science":2},"13:4":{"science":1},"13:11":{"lessons":1},"13:12":{"science":2,"art":["clouds_weight"]},"13:13":{"science":2},"13:14":{"lessons":1},"13:17":{"science":1,"art":["flash_flood"]},"13:19":{"lessons":1},"13:20":{"lessons":1},"13:21":{"commands":1},"13:28":{"lessons":1},"13:31":{"lessons":1},"13:39":{"lessons":1},"14:1":{"lessons":1},"14:4":{"lessons":1},"14:5":{"history":1},"14:7":{"lessons":1},"14:11":{"lessons":1},"14:12":{"lessons":1},"14:24":{"lessons":1},"14:26":{"lessons":1},"14:32":{"science":1},"14:33":{"science":1},"14:34":{"lessons":1},"14:35":{"history":1},"14:37":{"history":1},"14:40":{"history":1},"14:41":{"history":1},"14:42":{"lessons":1},"14:52":{"lessons":1},"15:9":{"lessons":1},"15:16":{"science":1,"art":["wormholes"]},"15:19":{"science":1},"15:22":{"science":2,"art":["pollination","cloud_seeding"]},"15:26":{"science":1},"15:29":{"history":1},"15:39":{"history":1},"15:49":{"lessons":1},"15:51":{"history":1},"15:56":{"lessons":1},"15:68":{"history":1},"15:85":{"science":1},"15:87":{"lessons":1,"art":["prime_numbers"]},"15:88":{"commands":1},"15:94":{"commands":1},"15:97":{"lessons":1},"15:99":{"commands":1},"16:1":{"lessons":1},"16:5":{"science":1},"16:8":{"science":1},"16:10":{"science":2},"16:11":{"science":1},"16:12":{"science":1},"16:14":{"science":1},"16:15":{"science":2},"16:16":{"science":1,"art":["pulsar_navigation"]},"16:18":{"lessons":1},"16:36":{"lessons":1},"16:43":{"commands":1},"16:44":{"lessons":1},"16:53":{"lessons":1},"16:58":{"prohibitions":1},"16:65":{"science":1},"16:66":{"science":1,"art":["milk"]},"16:68":{"science":2,"art":["honey_bees","honey"]},"16:69":{"science":2,"art":["honey_bees","honey"]},"16:78":{"science":1},"16:79":{"science":2},"16:80":{"lessons":1},"16:90":{"commands":1},"16:91":{"commands":1},"16:92":{"prohibitions":1},"16:97":{"lessons":1},"16:98":{"commands":1},"16:106":{"lessons":1},"16:110":{"lessons":1},"16:112":{"lessons":1},"16:114":{"commands":1},"16:115":{"prohibitions":1},"16:116":{"prohibitions":1},"16:120":{"history":1},"16:125":{"commands":1},"16:126":{"commands":1},"16:127":{"commands":1},"16:128":{"lessons":1},"17:1":{"history":1,"art":["distance"]},"17:9":{"lessons":1},"17:11":{"lessons":1},"17:12":{"science":1,"art":["sunlight"]},"17:13":{"lessons":1},"17:15":{"lessons":1},"17:23":{"commands":1},"17:24":{"commands":1},"17:26":{"commands":1},"17:27":{"prohibitions":1},"17:28":{"commands":2},"17:29":{"commands":1},"17:31":{"prohibitions":1},"17:32":{"prohibitions":1},"17:33":{"prohibitions":1},"17:34":{"commands":1},"17:35":{"commands":1},"17:36":{"prohibitions":1},"17:37":{"prohibitions":1},"17:44":{"science":1,"art":["animal_languages","islam_life_other_planets"]},"17:53":{"commands":1},"17:61":{"history":1},"17:70":{"lessons":1},"17:78":{"commands":1},"17:79":{"commands":1},"17:80":{"commands":1},"17:81":{"lessons":1},"17:82":{"lessons":1},"17:83":{"lessons":1},"17:85":{"lessons":1},"17:88":{"lessons":1},"17:107":{"lessons":1,"art":["prostrations"]},"17:110":{"commands":1},"17:111":{"lessons":1},"18:1":{"lessons":1},"18:7":{"lessons":1},"18:10":{"history":1},"18:11":{"history":1,"art":["inner_ear"]},"18:13":{"history":1},"18:14":{"history":1},"18:16":{"history":1},"18:23":{"commands":1},"18:28":{"commands":1},"18:29":{"lessons":1,"art":["superionic_water"]},"18:32":{"history":1},"18:34":{"lessons":1},"18:35":{"lessons":1},"18:39":{"lessons":1},"18:42":{"lessons":1},"18:45":{"lessons":1,"art":["chlorophyll"]},"18:46":{"lessons":1},"18:50":{"history":1},"18:54":{"lessons":1},"18:60":{"history":1},"18:65":{"history":1},"18:69":{"history":1},"18:74":{"history":1},"18:77":{"history":1},"18:79":{"history":1},"18:80":{"history":1},"18:82":{"history":1},"18:83":{"history":1},"18:87":{"history":1},"18:95":{"history":1,"art":["islam_life_other_planets"]},"18:98":{"history":1,"art":["islam_life_other_planets"]},"18:103":{"lessons":1},"18:107":{"lessons":1},"18:109":{"science":1},"18:110":{"commands":1},"19:3":{"history":1},"19:4":{"history":1,"art":["hydrogen_peroxide"]},"19:7":{"history":1},"19:9":{"lessons":1},"19:12":{"history":1},"19:14":{"history":1},"19:16":{"history":1},"19:18":{"history":1},"19:20":{"history":1},"19:21":{"history":1},"19:23":{"history":1},"19:24":{"history":1},"19:25":{"history":1},"19:26":{"history":1},"19:29":{"history":1},"19:30":{"history":1},"19:31":{"history":1},"19:32":{"history":1},"19:35":{"lessons":1},"19:36":{"commands":1},"19:40":{"lessons":1},"19:41":{"history":1},"19:42":{"history":1},"19:43":{"history":1},"19:44":{"history":1},"19:47":{"history":1},"19:51":{"history":1},"19:54":{"history":1},"19:55":{"history":1},"19:56":{"history":1},"19:58":{"lessons":1},"19:59":{"prohibitions":1},"19:60":{"lessons":1},"19:64":{"lessons":1},"19:65":{"commands":1},"19:67":{"science":1},"19:71":{"lessons":1},"19:72":{"lessons":1},"19:76":{"lessons":1},"19:88":{"prohibitions":1},"19:93":{"lessons":1},"19:96":{"lessons":1},"19:97":{"lessons":1},"20:2":{"lessons":1},"20:3":{"lessons":1},"20:8":{"lessons":1},"20:9":{"history":1},"20:12":{"history":1,"art":["bacteria"]},"20:14":{"commands":1},"20:17":{"history":1},"20:25":{"history":1},"20:29":{"history":1},"20:44":{"history":1},"20:46":{"history":1},"20:50":{"lessons":1,"art":["magnetoreception"]},"20:53":{"science":3},"20:55":{"science":1},"20:64":{"history":1},"20:68":{"history":1},"20:69":{"history":1},"20:70":{"history":1},"20:72":{"history":1},"20:74":{"lessons":1},"20:75":{"lessons":1},"20:77":{"history":1},"20:79":{"history":1},"20:81":{"commands":1},"20:82":{"lessons":1},"20:85":{"history":1},"20:90":{"history":1},"20:94":{"history":1},"20:96":{"history":1},"20:98":{"lessons":1},"20:114":{"commands":1},"20:115":{"history":1},"20:120":{"history":1},"20:121":{"history":1},"20:122":{"history":1},"20:123":{"lessons":1},"20:124":{"lessons":1,"art":["hypoxia"]},"20:125":{"lessons":1},"20:130":{"commands":1},"20:131":{"prohibitions":1},"20:132":{"commands":1},"21:1":{"lessons":1},"21:16":{"lessons":1},"21:18":{"lessons":1},"21:19":{"lessons":1},"21:22":{"lessons":1},"21:23":{"lessons":1},"21:30":{"science":3,"art":["exoplanets","big_bang_crunch"]},"21:31":{"science":2,"art":["internal_mountains"]},"21:32":{"science":2,"art":["atmosphere","magnetosphere"]},"21:33":{"science":2,"art":["gravitational_waves"]},"21:35":{"lessons":1},"21:37":{"lessons":1},"21:47":{"lessons":1},"21:51":{"history":1},"21:52":{"history":1},"21:53":{"history":1},"21:58":{"history":1},"21:63":{"history":1},"21:66":{"history":1},"21:69":{"history":1,"art":["cold_plasma"]},"21:78":{"history":1},"21:79":{"history":1},"21:80":{"history":1},"21:81":{"history":1},"21:83":{"history":1},"21:84":{"history":1},"21:87":{"history":1},"21:88":{"history":1},"21:89":{"history":1},"21:90":{"lessons":1},"21:92":{"lessons":1},"21:105":{"lessons":1},"21:107":{"lessons":1,"art":["noah"]},"21:108":{"commands":1},"22:1":{"lessons":1},"22:5":{"science":4,"art":["fetal_development"]},"22:8":{"prohibitions":1},"22:11":{"lessons":1},"22:18":{"science":1,"art":["axial_tilt"]},"22:26":{"history":1},"22:27":{"history":1,"art":["fats"]},"22:28":{"commands":1},"22:29":{"commands":1},"22:30":{"prohibitions":1},"22:31":{"lessons":1,"art":["skydiving","raptors","microburst","terminal_velocity"]},"22:32":{"commands":1},"22:34":{"commands":1},"22:35":{"lessons":1},"22:37":{"lessons":1},"22:39":{"commands":1},"22:40":{"lessons":1},"22:41":{"commands":1},"22:46":{"lessons":1,"art":["brain_cells"]},"22:47":{"lessons":1,"art":["age_of_universe"]},"22:63":{"science":1,"art":["chlorophyll"]},"22:73":{"lessons":1,"art":["housefly"]},"22:77":{"commands":1},"22:78":{"commands":1},"23:1":{"lessons":1},"23:2":{"lessons":1},"23:3":{"commands":1},"23:4":{"commands":1},"23:5":{"commands":1},"23:8":{"commands":1},"23:9":{"commands":1},"23:12":{"science":1},"23:13":{"science":3},"23:14":{"science":3,"art":["fetal_development","human_embryo","bones"]},"23:17":{"science":1},"23:18":{"science":2,"art":["water"]},"23:19":{"science":1},"23:20":{"science":1},"23:21":{"science":1},"23:23":{"history":1},"23:27":{"history":1},"23:29":{"history":1},"23:51":{"commands":1},"23:52":{"lessons":1},"23:53":{"lessons":1},"23:55":{"lessons":1},"23:57":{"lessons":1},"23:62":{"lessons":1},"23:68":{"lessons":1},"23:78":{"science":1,"art":["human_senses"]},"23:80":{"lessons":1},"23:96":{"commands":2},"23:97":{"commands":1},"23:99":{"lessons":1},"23:102":{"lessons":1},"23:115":{"lessons":1},"23:118":{"commands":1},"24:2":{"commands":1},"24:4":{"prohibitions":1},"24:5":{"lessons":1},"24:11":{"lessons":1},"24:12":{"commands":1},"24:15":{"prohibitions":1},"24:16":{"commands":1},"24:19":{"prohibitions":1},"24:21":{"prohibitions":1},"24:22":{"commands":1},"24:27":{"commands":1},"24:28":{"commands":1},"24:30":{"commands":1},"24:31":{"commands":1},"24:32":{"commands":1},"24:33":{"commands":1},"24:35":{"science":1,"art":["fluorescence","isotropy"]},"24:36":{"lessons":1},"24:37":{"lessons":1},"24:39":{"lessons":1},"24:40":{"science":1,"art":["bioluminescence","photic_zone","internal_waves"]},"24:41":{"science":1},"24:43":{"science":2,"art":["water","acid_rain"]},"24:44":{"science":1},"24:45":{"science":2,"art":["evolution"]},"24:51":{"lessons":1},"24:52":{"lessons":1},"24:55":{"lessons":1},"24:56":{"commands":1},"24:58":{"commands":1},"24:61":{"commands":1},"24:62":{"lessons":1},"24:63":{"commands":1},"25:1":{"lessons":1},"25:2":{"lessons":1},"25:3":{"lessons":1},"25:7":{"history":1},"25:20":{"lessons":1},"25:27":{"lessons":1},"25:28":{"lessons":1},"25:30":{"lessons":1},"25:32":{"lessons":1},"25:43":{"lessons":1},"25:45":{"science":1,"art":["tidal_locking"]},"25:47":{"science":1},"25:48":{"science":2},"25:49":{"science":1},"25:53":{"science":2,"art":["halocline"]},"25:54":{"science":1},"25:59":{"science":1},"25:61":{"science":2},"25:62":{"science":2},"25:63":{"lessons":1},"25:64":{"lessons":1},"25:65":{"lessons":1},"25:67":{"lessons":1},"25:68":{"prohibitions":1},"25:70":{"lessons":1},"25:72":{"lessons":1},"25:73":{"lessons":1},"25:74":{"commands":1},"26:2":{"lessons":1,"art":["base-19"]},"26:3":{"lessons":1,"art":["base-19"]},"26:7":{"science":1},"26:12":{"history":1},"26:23":{"history":1},"26:46":{"history":1},"26:62":{"history":1},"26:63":{"history":1},"26:69":{"history":1},"26:78":{"history":1},"26:80":{"lessons":1},"26:83":{"history":1},"26:88":{"lessons":1},"26:105":{"history":1},"26:114":{"history":1},"26:123":{"history":1},"26:141":{"history":1},"26:155":{"history":1},"26:160":{"history":1},"26:176":{"history":1},"26:181":{"commands":1},"26:192":{"lessons":1},"26:213":{"prohibitions":1},"26:214":{"commands":1},"26:215":{"commands":1},"26:217":{"commands":1},"26:218":{"lessons":1},"26:224":{"lessons":1},"26:227":{"lessons":1},"27:1":{"lessons":1},"27:3":{"lessons":1},"27:8":{"history":1},"27:10":{"history":1},"27:15":{"history":1},"27:17":{"history":1},"27:18":{"history":1,"science":1,"art":["ants","exoskeleton"]},"27:19":{"history":1},"27:20":{"history":1},"27:22":{"history":1},"27:23":{"history":1},"27:24":{"history":1},"27:28":{"history":1},"27:29":{"history":1},"27:32":{"history":1},"27:34":{"history":1},"27:36":{"history":1},"27:40":{"history":1,"art":["hypersonic"]},"27:44":{"history":1},"27:48":{"history":1},"27:50":{"history":1},"27:54":{"history":1},"27:59":{"commands":1},"27:60":{"science":1,"art":["gardens"]},"27:61":{"science":2},"27:62":{"lessons":1},"27:63":{"science":1},"27:64":{"science":1},"27:65":{"lessons":1},"27:80":{"lessons":1},"27:88":{"science":1,"art":["tectonics"]},"27:89":{"lessons":1},"27:93":{"commands":1,"art":["encoding"]},"28:5":{"lessons":1},"28:7":{"history":1},"28:10":{"history":1},"28:13":{"history":1},"28:14":{"history":1},"28:16":{"history":1},"28:17":{"history":1},"28:20":{"history":1},"28:23":{"history":1},"28:24":{"history":1},"28:26":{"history":1},"28:27":{"history":1},"28:32":{"history":1},"28:34":{"history":1},"28:56":{"lessons":1},"28:60":{"lessons":1},"28:68":{"lessons":1},"28:71":{"science":1},"28:72":{"science":1},"28:73":{"lessons":1},"28:76":{"history":1},"28:77":{"commands":1,"lessons":1},"28:78":{"history":1},"28:79":{"history":1},"28:80":{"history":1},"28:81":{"history":1,"art":["sinkhole"]},"28:83":{"lessons":1},"28:88":{"lessons":1},"29:2":{"lessons":1},"29:3":{"lessons":1},"29:6":{"lessons":1},"29:8":{"commands":1},"29:10":{"lessons":1},"29:14":{"history":1},"29:16":{"history":1},"29:17":{"lessons":1},"29:20":{"science":1},"29:26":{"history":1},"29:27":{"history":1},"29:29":{"history":1},"29:37":{"science":1},"29:45":{"commands":1},"29:46":{"commands":1},"29:56":{"commands":1},"29:57":{"lessons":1},"29:60":{"lessons":1},"29:61":{"science":1},"29:63":{"science":1},"29:64":{"lessons":1},"29:65":{"lessons":1},"29:69":{"lessons":1},"30:2":{"history":1,"art":["dead_sea"]},"30:7":{"lessons":1},"30:8":{"lessons":1},"30:9":{"lessons":1},"30:17":{"commands":1},"30:19":{"science":1},"30:20":{"science":1},"30:21":{"lessons":1},"30:22":{"science":1},"30:23":{"science":1},"30:24":{"science":1,"art":["nitrogen_cycle"]},"30:30":{"commands":1},"30:31":{"commands":1},"30:32":{"prohibitions":1},"30:36":{"lessons":1},"30:38":{"commands":1},"30:39":{"commands":1},"30:41":{"lessons":1},"30:44":{"lessons":1},"30:46":{"science":1},"30:48":{"science":3},"30:50":{"science":1},"30:52":{"lessons":1},"30:54":{"science":1},"30:58":{"lessons":1},"30:60":{"commands":1},"31:2":{"lessons":1},"31:3":{"lessons":2},"31:4":{"commands":1},"31:6":{"prohibitions":2},"31:7":{"prohibitions":1},"31:8":{"lessons":1},"31:10":{"lessons":1,"science":2},"31:11":{"lessons":1},"31:12":{"commands":1,"history":2},"31:13":{"prohibitions":1,"lessons":1,"history":1},"31:14":{"commands":2,"science":1},"31:15":{"commands":2},"31:16":{"lessons":1,"history":1},"31:17":{"commands":2,"history":1},"31:18":{"prohibitions":1,"history":1},"31:19":{"commands":1,"history":1},"31:20":{"lessons":1,"science":1},"31:21":{"prohibitions":1},"31:22":{"lessons":2},"31:23":{"lessons":1},"31:25":{"lessons":1},"31:27":{"lessons":1,"science":1},"31:28":{"lessons":1},"31:29":{"lessons":1,"science":2},"31:31":{"lessons":1,"science":1},"31:32":{"lessons":1},"31:33":{"prohibitions":1,"lessons":1},"31:34":{"lessons":2},"32:4":{"science":1},"32:7":{"science":1},"32:8":{"science":1},"32:9":{"science":1},"32:15":{"lessons":1},"32:16":{"lessons":1},"32:17":{"lessons":1},"32:24":{"history":1},"33:1":{"commands":1},"33:2":{"commands":1},"33:3":{"commands":1},"33:4":{"lessons":1},"33:5":{"commands":1},"33:6":{"lessons":1},"33:9":{"history":1},"33:10":{"history":1},"33:11":{"history":1},"33:21":{"lessons":1},"33:22":{"history":1},"33:23":{"history":1},"33:35":{"lessons":1},"33:36":{"commands":1},"33:41":{"commands":1},"33:42":{"commands":1},"33:43":{"lessons":1},"33:45":{"history":1},"33:70":{"commands":1},"33:71":{"lessons":1},"33:72":{"lessons":1},"34:10":{"history":1},"34:11":{"history":1},"34:12":{"history":1},"34:13":{"history":1},"34:15":{"history":1,"art":["ubar"]},"34:16":{"history":1,"art":["ubar"]},"34:28":{"lessons":1},"34:36":{"lessons":1},"34:37":{"lessons":1},"34:39":{"commands":1},"34:46":{"commands":1},"35:2":{"lessons":1},"35:3":{"lessons":1},"35:5":{"lessons":1},"35:6":{"lessons":1},"35:8":{"lessons":1},"35:10":{"lessons":1},"35:11":{"science":1},"35:12":{"science":1},"35:13":{"science":1},"35:15":{"lessons":1},"35:18":{"lessons":1},"35:19":{"lessons":1},"35:28":{"lessons":1},"35:29":{"lessons":1},"35:43":{"lessons":1},"36:1":{"lessons":1},"36:12":{"lessons":1},"36:13":{"history":1},"36:20":{"history":1},"36:22":{"history":1},"36:26":{"history":1},"36:33":{"science":2},"36:36":{"science":2,"art":["pairs"]},"36:37":{"science":1},"36:38":{"science":2,"art":["stars_wobble"]},"36:39":{"science":2},"36:40":{"science":2},"36:60":{"prohibitions":1},"36:61":{"commands":1},"36:65":{"lessons":1},"36:77":{"science":1},"36:78":{"lessons":1},"36:79":{"lessons":1},"36:80":{"science":1},"36:82":{"lessons":1},"36:83":{"lessons":1},"37:75":{"history":1},"37:83":{"history":1},"37:85":{"history":1},"37:99":{"history":1},"37:100":{"history":1},"37:102":{"history":1},"37:103":{"history":1},"37:107":{"history":1},"37:139":{"history":1},"37:143":{"lessons":1,"art":["fossils"]},"37:180":{"commands":1},"38:1":{"lessons":1},"38:17":{"history":1},"38:26":{"commands":1},"38:27":{"lessons":1},"38:29":{"lessons":1},"38:30":{"history":1},"38:41":{"history":1},"38:44":{"history":1},"38:46":{"lessons":1},"38:71":{"history":1},"38:72":{"history":1},"38:75":{"history":1},"38:76":{"history":1},"38:82":{"history":1},"38:86":{"commands":1},"38:87":{"lessons":1},"39:2":{"commands":1},"39:3":{"lessons":1},"39:5":{"science":2,"art":["earth","planetary_orbits"]},"39:6":{"science":1,"art":["amniotic_fluid","meiosis"]},"39:9":{"lessons":1},"39:10":{"lessons":1},"39:17":{"lessons":1},"39:18":{"lessons":1},"39:21":{"science":2,"art":["plant_stress"]},"39:23":{"lessons":1,"art":["prime_numbers"]},"39:27":{"lessons":1},"39:30":{"lessons":1},"39:33":{"lessons":1},"39:36":{"lessons":1},"39:42":{"science":1,"art":["brainstem"]},"39:53":{"lessons":1},"39:54":{"commands":1},"39:55":{"commands":1},"39:62":{"lessons":1},"39:66":{"commands":1},"39:73":{"lessons":1},"40:3":{"lessons":1},"40:7":{"lessons":1},"40:14":{"commands":1},"40:19":{"lessons":1,"art":["pupil"]},"40:21":{"lessons":1},"40:28":{"history":1},"40:40":{"lessons":1},"40:44":{"lessons":1},"40:55":{"commands":1},"40:60":{"commands":1},"40:61":{"science":1},"40:64":{"science":1},"40:67":{"science":2},"40:68":{"lessons":1},"40:77":{"commands":1},"40:80":{"science":1},"40:82":{"lessons":1},"41:3":{"lessons":1},"41:6":{"lessons":1},"41:9":{"science":1,"art":["age_of_universe"]},"41:10":{"science":1,"art":["age_of_universe"]},"41:11":{"science":2,"art":["age_of_universe","primordial_smoke","sound_waves"]},"41:12":{"science":1,"art":["string_theory","seven_heavens","age_of_universe"]},"41:30":{"lessons":1},"41:33":{"lessons":1},"41:34":{"commands":1},"41:35":{"lessons":1},"41:36":{"commands":1},"41:37":{"science":1},"41:39":{"science":1,"art":["soil_expansion"]},"41:44":{"lessons":1},"41:46":{"lessons":1},"41:51":{"lessons":1},"41:53":{"science":1},"42:7":{"lessons":1},"42:11":{"lessons":1},"42:13":{"commands":1},"42:15":{"commands":1},"42:19":{"lessons":1},"42:20":{"lessons":1},"42:23":{"lessons":1},"42:25":{"lessons":1},"42:27":{"lessons":1},"42:28":{"science":1},"42:30":{"lessons":1},"42:32":{"science":1},"42:36":{"lessons":1},"42:37":{"lessons":1},"42:40":{"lessons":1},"42:43":{"lessons":1},"42:49":{"lessons":1},"42:50":{"lessons":1},"42:52":{"lessons":1},"43:3":{"lessons":1},"43:10":{"science":1},"43:11":{"science":1},"43:12":{"science":1},"43:13":{"commands":1},"43:22":{"lessons":1},"43:26":{"history":1},"43:28":{"history":1},"43:32":{"lessons":1},"43:36":{"lessons":1},"43:43":{"commands":1},"43:44":{"lessons":1},"43:57":{"history":1},"43:59":{"history":1},"43:63":{"history":1},"43:64":{"history":1},"43:67":{"lessons":1},"43:68":{"lessons":1},"43:71":{"lessons":1},"43:84":{"lessons":1},"44:3":{"lessons":1},"44:4":{"lessons":1},"44:38":{"science":1},"44:39":{"lessons":1},"44:51":{"lessons":1},"44:58":{"lessons":1},"45:3":{"science":1},"45:4":{"science":1},"45:5":{"science":2},"45:12":{"science":1},"45:13":{"science":1},"45:14":{"commands":1},"45:15":{"lessons":1},"45:18":{"commands":1},"45:21":{"lessons":1},"45:23":{"prohibitions":1},"45:36":{"commands":1},"46:9":{"lessons":1},"46:13":{"lessons":1},"46:15":{"commands":1,"science":1},"46:35":{"commands":1},"47:2":{"lessons":1},"47:7":{"commands":1},"47:19":{"commands":1},"47:24":{"commands":1,"art":["cholesterol"]},"47:33":{"commands":1},"47:36":{"lessons":1},"47:38":{"lessons":1},"48:2":{"lessons":1},"48:4":{"lessons":1},"48:18":{"history":1},"48:26":{"lessons":1},"48:29":{"lessons":1},"49:1":{"prohibitions":1},"49:2":{"prohibitions":1},"49:3":{"lessons":1},"49:6":{"commands":1},"49:9":{"commands":1},"49:10":{"commands":1},"49:11":{"prohibitions":2},"49:12":{"prohibitions":2},"49:13":{"lessons":1},"49:14":{"lessons":1},"49:15":{"lessons":1},"49:16":{"lessons":1},"50:7":{"science":1,"art":["earth"]},"50:9":{"science":3},"50:16":{"lessons":1,"art":["vagus_nerve"]},"50:17":{"lessons":1},"50:18":{"lessons":1},"50:19":{"lessons":1},"50:38":{"science":1,"art":["age_of_universe"]},"50:39":{"commands":1},"50:45":{"commands":1},"51:20":{"science":1},"51:22":{"lessons":1},"51:47":{"science":2,"art":["expanding_universe"]},"51:48":{"science":1},"51:49":{"science":2},"51:50":{"commands":1},"51:51":{"prohibitions":1},"51:55":{"commands":1},"51:56":{"lessons":1},"51:57":{"lessons":1},"51:58":{"lessons":1},"52:21":{"lessons":1},"52:48":{"commands":1},"52:49":{"commands":1},"53:3":{"lessons":1},"53:32":{"lessons":1},"53:39":{"lessons":1},"53:40":{"lessons":1},"53:42":{"lessons":1},"53:43":{"lessons":1},"53:44":{"lessons":1},"53:45":{"science":2,"art":["gender"]},"53:46":{"science":2,"art":["gender"]},"53:58":{"lessons":1},"53:62":{"commands":1},"54:17":{"lessons":1},"54:49":{"lessons":1},"54:50":{"lessons":1},"55:1":{"lessons":1},"55:5":{"science":2},"55:7":{"science":1,"art":["equivalence_principle"]},"55:8":{"commands":1},"55:9":{"commands":1},"55:19":{"science":2},"55:20":{"science":1},"55:22":{"science":1},"55:24":{"science":1},"55:26":{"lessons":1},"55:29":{"lessons":1},"55:46":{"lessons":1},"55:60":{"lessons":1},"55:78":{"lessons":1},"56:7":{"lessons":1},"56:10":{"lessons":1},"56:58":{"science":1,"art":["evolution"]},"56:63":{"science":1},"56:68":{"science":1},"56:69":{"science":1},"56:75":{"science":1,"art":["singularity","stars"]},"56:77":{"lessons":1,"art":["singularity","stars"]},"56:81":{"lessons":1},"57:3":{"lessons":1},"57:4":{"science":1},"57:7":{"commands":1},"57:16":{"lessons":1},"57:17":{"science":1},"57:20":{"lessons":1},"57:21":{"commands":1},"57:22":{"lessons":1},"57:23":{"lessons":1},"57:25":{"science":2,"art":["iron"]},"57:28":{"commands":1},"58:1":{"lessons":1},"58:9":{"commands":1},"58:10":{"lessons":1},"58:11":{"commands":1},"58:22":{"lessons":1},"59:7":{"lessons":1},"59:9":{"lessons":1},"59:10":{"commands":1},"59:18":{"commands":1},"59:19":{"prohibitions":1},"59:21":{"science":1},"59:22":{"lessons":1},"60:4":{"history":1},"60:8":{"lessons":1},"61:2":{"prohibitions":1},"61:4":{"lessons":1},"61:10":{"lessons":1},"61:14":{"commands":1},"62:5":{"lessons":1},"62:9":{"commands":1},"62:10":{"commands":1},"63:9":{"prohibitions":1},"63:10":{"commands":1},"64:11":{"lessons":1},"64:14":{"lessons":1},"64:15":{"lessons":1},"64:16":{"commands":1},"65:1":{"commands":1},"65:2":{"commands":1},"65:3":{"lessons":1},"65:4":{"lessons":1},"65:6":{"commands":1},"65:7":{"commands":1},"66:6":{"commands":1},"66:8":{"commands":1},"66:11":{"lessons":1},"66:12":{"lessons":1},"67:1":{"lessons":1},"67:2":{"lessons":1},"67:3":{"science":1,"art":["string_theory","seven_heavens"]},"67:5":{"science":1},"67:10":{"lessons":1},"67:12":{"lessons":1},"67:13":{"lessons":1},"67:14":{"lessons":1},"67:15":{"commands":1},"67:19":{"science":2,"art":["soaring"]},"67:23":{"science":1},"67:30":{"science":2},"68:1":{"lessons":1},"68:4":{"lessons":1},"68:8":{"prohibitions":1},"68:10":{"prohibitions":1},"68:17":{"history":1},"68:28":{"history":1},"68:32":{"history":1},"68:34":{"lessons":1},"68:48":{"commands":1},"69:1":{"lessons":1},"69:6":{"history":1,"art":["wind"]},"69:19":{"lessons":1},"69:25":{"lessons":1},"69:40":{"lessons":1},"69:48":{"lessons":1},"70:19":{"lessons":1},"70:22":{"lessons":1},"70:29":{"commands":1},"70:32":{"commands":1},"71:10":{"history":1},"71:11":{"science":1},"71:13":{"history":1},"71:15":{"science":1},"71:16":{"science":1},"71:17":{"science":1},"71:19":{"science":1},"71:28":{"history":1},"72:1":{"lessons":1},"72:6":{"lessons":1},"72:18":{"commands":1},"72:21":{"lessons":1},"72:26":{"lessons":1},"73:1":{"commands":1},"73:4":{"commands":1},"73:5":{"lessons":1},"73:8":{"commands":1},"73:9":{"commands":1},"73:10":{"commands":1},"73:20":{"commands":1},"74:1":{"commands":1},"74:6":{"prohibitions":1},"74:38":{"lessons":1},"74:42":{"lessons":1},"74:55":{"lessons":1},"75:2":{"lessons":1},"75:14":{"lessons":1},"75:16":{"commands":1},"75:36":{"lessons":1},"75:37":{"science":2},"75:38":{"science":1},"75:39":{"science":1},"76:1":{"lessons":1},"76:2":{"science":3,"art":["human_senses","sperm"]},"76:3":{"lessons":1},"76:8":{"commands":1},"76:9":{"lessons":1},"76:24":{"commands":1},"76:25":{"commands":1},"76:29":{"lessons":1},"77:20":{"science":1},"77:25":{"science":1},"77:27":{"science":1,"art":["freshwater"]},"77:47":{"lessons":1},"77:50":{"lessons":1},"78:6":{"science":1},"78:7":{"science":1,"art":["mountains"]},"78:8":{"science":1},"78:9":{"science":1},"78:10":{"science":1},"78:11":{"science":1},"78:12":{"science":1},"78:13":{"science":2,"art":["water_cycle"]},"78:14":{"science":2,"art":["water_cycle"]},"78:15":{"science":1},"78:31":{"lessons":1},"78:40":{"lessons":1},"79:15":{"history":1},"79:17":{"history":1},"79:18":{"history":1},"79:24":{"history":1},"79:27":{"science":1,"art":["shape_of_universe"]},"79:30":{"science":1},"79:31":{"science":1},"79:32":{"science":1,"art":["asthenosphere"]},"79:40":{"lessons":1},"80:1":{"history":1},"80:3":{"lessons":1},"80:17":{"lessons":1},"80:18":{"science":1},"80:24":{"commands":1},"80:25":{"science":2},"80:27":{"science":1},"80:34":{"lessons":1},"81:1":{"science":1,"art":["sunlight"]},"81:8":{"lessons":1},"81:27":{"lessons":1},"82:6":{"lessons":1},"82:7":{"science":1},"82:10":{"lessons":1},"82:13":{"lessons":1},"83:1":{"prohibitions":1},"83:4":{"lessons":1},"83:14":{"lessons":1,"art":["cholesterol"]},"83:29":{"lessons":1},"84:6":{"lessons":1},"84:19":{"lessons":1,"art":["flight"]},"84:20":{"lessons":1},"84:25":{"lessons":1},"85:4":{"history":1},"85:8":{"lessons":1},"85:10":{"lessons":1},"85:12":{"lessons":1},"86:5":{"science":1},"86:11":{"science":1,"art":["planetary_orbits","shape_of_universe"]},"86:17":{"commands":1},"87:1":{"commands":1},"87:2":{"science":1},"87:3":{"lessons":1},"87:4":{"science":1},"87:6":{"lessons":1},"87:9":{"commands":1},"87:14":{"commands":1,"lessons":1},"87:16":{"lessons":1},"88:17":{"science":1},"88:21":{"commands":1},"89:15":{"lessons":1},"89:17":{"prohibitions":1},"89:19":{"prohibitions":1},"89:27":{"lessons":1},"90:4":{"lessons":1},"90:8":{"science":1},"90:11":{"lessons":1},"90:13":{"commands":1},"90:17":{"commands":1},"91:7":{"science":1},"91:9":{"commands":1,"lessons":1},"91:11":{"history":1},"92:5":{"commands":1},"92:8":{"lessons":1},"92:18":{"lessons":1},"92:20":{"lessons":1},"93:3":{"lessons":1},"93:6":{"lessons":1},"93:9":{"commands":1},"94:1":{"lessons":1},"94:5":{"lessons":1},"94:7":{"commands":2},"95:4":{"science":1},"95:6":{"lessons":1},"96:1":{"commands":1,"art":["reading"]},"96:2":{"science":2,"art":["reading"]},"96:3":{"commands":1,"art":["reading"]},"96:4":{"lessons":1,"art":["reading"]},"96:6":{"lessons":1},"96:19":{"commands":1},"97:1":{"lessons":1},"98:5":{"commands":1},"98:7":{"lessons":1},"99:1":{"science":1,"art":["volcano"]},"99:7":{"lessons":1,"art":["work"]},"100:6":{"lessons":1},"100:8":{"lessons":1},"101:6":{"lessons":1},"102:1":{"prohibitions":1},"102:8":{"lessons":1},"103:1":{"lessons":2},"103:2":{"lessons":1},"103:3":{"commands":2},"104:1":{"prohibitions":2},"104:2":{"prohibitions":2},"104:4":{"lessons":1},"105:1":{"history":1},"105:3":{"history":1,"art":["pumice"]},"105:5":{"lessons":1},"106:2":{"history":1},"106:3":{"commands":2},"106:4":{"lessons":1},"107:1":{"prohibitions":1},"107:2":{"prohibitions":1},"107:3":{"commands":1},"107:4":{"prohibitions":1},"107:5":{"prohibitions":1},"107:6":{"prohibitions":1},"107:7":{"prohibitions":1},"108:1":{"commands":1,"lessons":1},"108:2":{"commands":1},"108:3":{"history":1},"109:1":{"commands":1,"history":1},"109:6":{"lessons":1},"110:1":{"lessons":1},"110:2":{"history":1},"110:3":{"commands":2},"111:1":{"history":2,"art":["abjad_numerals"]},"111:2":{"lessons":1,"art":["abjad_numerals"]},"111:4":{"history":1,"art":["abjad_numerals"]},"112:1":{"lessons":1},"112:2":{"lessons":1},"112:3":{"prohibitions":1},"113:1":{"commands":2},"113:2":{"lessons":1},"113:5":{"prohibitions":1},"114:1":{"commands":1,"lessons":1},"114:4":{"lessons":1},"114:6":{"lessons":1},"29:22":{"art":["flight"]},"18:19":{"art":["paper_money"]},"36:67":{"art":["pompeii"]},"18:17":{"art":["north","solar_energy"]},"15:80":{"art":["petra"]},"15:81":{"art":["petra"]},"15:82":{"art":["petra"]},"15:83":{"art":["petra"]},"11:48":{"art":["noah"]},"11:49":{"art":["noah"]},"25:37":{"art":["noah"]},"18:25":{"art":["calendar"]},"44:29":{"art":["mourning_pharaoh"]},"26:18":{"art":["moses"]},"28:38":{"art":["haman","deities","pyramids"]},"38:12":{"art":["karnak"]},"12:54":{"art":["pharaoh"]},"40:26":{"art":["pharaoh"]},"12:41":{"art":["crucifixion"]},"89:10":{"art":["crucifixion"]},"89:11":{"art":["crucifixion"]},"89:12":{"art":["crucifixion"]},"20:71":{"art":["crucifixion"]},"43:51":{"art":["dried_rivers"]},"29:41":{"art":["spider_web"]},"27:16":{"art":["animal_languages"]},"2:26":{"art":["mosquito"]},"6:13":{"art":["nocturnal_animals"]},"37:142":{"art":["fossils"]},"37:144":{"art":["fossils"]},"56:54":{"art":["camels"]},"56:55":{"art":["camels"]},"55:68":{"art":["antioxidants"]},"51:41":{"art":["pollination"]},"30:51":{"art":["plant_stress"]},"3:117":{"art":["frost"]},"95:1":{"art":["fig"]},"95:2":{"art":["fig"]},"95:3":{"art":["fig"]},"69:32":{"art":["distance"]},"53:49":{"art":["distance","sirius"]},"96:8":{"art":["pi"]},"26:1":{"art":["base-19"]},"26:4":{"art":["base-19"]},"74:30":{"art":["base-19","euler"]},"74:31":{"art":["base-19","euler"]},"15:44":{"art":["euler"]},"111:3":{"art":["abjad_numerals"]},"111:5":{"art":["abjad_numerals"]},"83:19":{"art":["digital_books"]},"83:20":{"art":["digital_books"]},"83:21":{"art":["digital_books"]},"27:39":{"art":["hypersonic"]},"22:2":{"art":["breastfeeding","hypoxia","miscarriage"]},"3:151":{"art":["fear"]},"51:44":{"art":["keraunoparalysis"]},"51:45":{"art":["keraunoparalysis"]},"16:70":{"art":["alzheimer"]},"73:17":{"art":["white_hair"]},"56:59":{"art":["evolution"]},"56:60":{"art":["evolution"]},"56:61":{"art":["evolution"]},"56:62":{"art":["evolution"]},"6:133":{"art":["evolution"]},"2:187":{"art":["colors"]},"20:102":{"art":["hypoxia"]},"75:29":{"art":["hypoxia"]},"14:16":{"art":["hypoxia"]},"14:17":{"art":["hypoxia"]},"88:6":{"art":["hypoxia"]},"6:25":{"art":["eardrum"]},"12:84":{"art":["cataracts"]},"15:14":{"art":["vision","wormholes"]},"15:15":{"art":["vision","wormholes"]},"18:18":{"art":["bedsores"]},"75:4":{"art":["fingerprints"]},"96:16":{"art":["brain_functions"]},"50:22":{"art":["amd"]},"2:20":{"art":["flash_blindness"]},"41:19":{"art":["neurons"]},"41:20":{"art":["neurons"]},"41:21":{"art":["neurons"]},"2:24":{"art":["coal"]},"35:27":{"art":["minerals"]},"17:68":{"art":["landslides"]},"55:33":{"art":["earth","shape_of_universe"]},"105:4":{"art":["pumice"]},"15:74":{"art":["pumice"]},"99:2":{"art":["volcano"]},"79:6":{"art":["aftershocks"]},"2:74":{"art":["subduction","porous_rocks","frost_weathering"]},"86:12":{"art":["fault_lines"]},"67:16":{"art":["earthquake"]},"30:3":{"art":["dead_sea"]},"82:3":{"art":["steam_explosions"]},"81:6":{"art":["hydrothermal"]},"81:18":{"art":["sea_breeze"]},"2:265":{"art":["orographic_effect","dew"]},"69:7":{"art":["wind"]},"13:41":{"art":["shorelines"]},"2:266":{"art":["fire_whirl"]},"26:132":{"art":["desertification"]},"26:133":{"art":["desertification"]},"26:134":{"art":["desertification"]},"44:10":{"art":["acid_rain"]},"44:11":{"art":["acid_rain"]},"13:8":{"art":["womb"]},"86:6":{"art":["amniotic_fluid","male_fertility"]},"86:7":{"art":["male_fertility"]},"47:15":{"art":["viscosity"]},"18:96":{"art":["rust","islam_life_other_planets"]},"3:14":{"art":["celsius"]},"9:35":{"art":["celsius"]},"17:49":{"art":["pyritized_fossils"]},"17:50":{"art":["pyritized_fossils"]},"32:5":{"art":["speed_of_light"]},"99:8":{"art":["work"]},"55:35":{"art":["armor_piercing"]},"70:3":{"art":["wormholes"]},"70:4":{"art":["wormholes","time_dilation"]},"15:13":{"art":["wormholes"]},"15:17":{"art":["wormholes"]},"7:40":{"art":["wormholes"]},"70:8":{"art":["rayleigh_scattering"]},"10:61":{"art":["atoms"]},"4:49":{"art":["atoms","mass","string_theory"]},"4:124":{"art":["atoms","mass","string_theory"]},"56:76":{"art":["singularity","stars"]},"69:38":{"art":["light"]},"69:39":{"art":["light"]},"86:1":{"art":["pulsars_black_holes"]},"86:2":{"art":["pulsars_black_holes"]},"86:3":{"art":["pulsars_black_holes"]},"11:67":{"art":["sonic_weapons"]},"81:15":{"art":["string_theory","seven_heavens"]},"81:16":{"art":["string_theory","seven_heavens"]},"55:31":{"art":["string_theory","seven_heavens"]},"65:12":{"art":["string_theory","exoplanets","seven_heavens","islam_life_other_planets"]},"67:4":{"art":["string_theory","seven_heavens"]},"6:79":{"art":["string_theory","venus","seven_heavens"]},"19:90":{"art":["string_theory","seven_heavens"]},"51:7":{"art":["string_theory","seven_heavens"]},"52:44":{"art":["meteorites"]},"75:9":{"art":["red_giant"]},"84:16":{"art":["full_moon"]},"84:17":{"art":["full_moon"]},"84:18":{"art":["full_moon"]},"7:54":{"art":["day","age_of_universe"]},"77:30":{"art":["multi_star_system"]},"77:31":{"art":["multi_star_system"]},"70:40":{"art":["multi_star_system"]},"77:32":{"art":["solar_flare"]},"77:33":{"art":["solar_flare"]},"77:8":{"art":["starlight"]},"91:1":{"art":["kelvin"]},"82:2":{"art":["planets"]},"6:75":{"art":["venus"]},"6:77":{"art":["venus"]},"6:78":{"art":["venus"]},"79:28":{"art":["shape_of_universe"]},"7:187":{"art":["big_crunch","gravity"]},"21:104":{"art":["big_crunch","gravity"]},"55:6":{"art":["spacetime"]},"55:37":{"art":["redshifting"]},"52:9":{"art":["gravitational_waves"]},"35:41":{"art":["dark_energy"]},"42:29":{"art":["islam_life_other_planets"]},"18:92":{"art":["islam_life_other_planets"]},"18:93":{"art":["islam_life_other_planets"]},"18:94":{"art":["islam_life_other_planets"]},"18:97":{"art":["islam_life_other_planets"]},"18:99":{"art":["islam_life_other_planets"]},"16:49":{"art":["islam_life_other_planets"]},"16:50":{"art":["islam_life_other_planets"]},"55:17":{"art":["mistranslations"]},"96:5":{"art":["reading"]}};
  const artIds = ref => (lessonIdx[ref]||{}).art||[];
  const hasLesson = (ref,key) => (lessonIdx[ref]||{})[key]||0;
  const split = ref => ref.split(':').map(Number);
  const cards = {
    context:['আয়াতের প্রসঙ্গ','Ayah Context','menu_book'],
    phrases:['মিল থাকা বাক্যাংশ','Matching Phrases','auto_stories'],
    journey:['কাহিনির পাঠক্রম','Narrative Journey','history'],
    parallel:['সমান্তরাল বর্ণনা','Parallel Passages','compare_arrows'],
    prophet:['নবী পরিচিতি','Prophet Profile','person'],
    commands:['করণীয়','Commands and deeds','task_alt'],
    prohibitions:['নিষেধাজ্ঞা','Prohibitions','block'],
    lessons:['উপদেশ ও শিক্ষা','Lessons','lightbulb'],
    history:['ইতিহাস','History','history_edu'],
    science:['বিজ্ঞান','Science','science']
  };
  const sheet = document.getElementById('ask-study-sheet');
  const sheetTitle = document.getElementById('ask-study-title');
  const titleIcon = sheet.querySelector('.ak-study-detail-title-icon');
  const backBtn = sheet.querySelector('[data-sheet-back]');
  const profileSubtitle = sheet.querySelector('.ak-study-profile-subtitle');
  const sheetBody = sheet.querySelector('.ak-study-sheet-inner');
  const close = sheet.querySelector('[data-sheet-close]');
  const menu = sheet.querySelector('.ak-study-ayah-functions');
  const details = sheet.querySelector('.ak-study-ayah-content');
  let selectedRef, trigger, active;
  const hits = (ref,key) => (init() ? (data.index[ref]?.[key]?.length||0) : 0) + hasLesson(ref,key) + (key==='science' ? artIds(ref).length : 0);
  const available = ref => Object.keys(cards).filter(key=>hits(ref,key));
  let studyAsked = false;
  const fillButtons = () => askRoot.querySelectorAll('.ak-q-td[data-td]').forEach(el => {
    const [n,a] = el.dataset.td.split('_'); const html = button(+n,+a);
    if(html) el.outerHTML = html; else el.remove();
  });
  const askStudy = () => { if(studyAsked) return; studyAsked = true; qLoad('study').then(fillButtons).catch(() => { studyAsked = false; }); };
  const button = (n,a) => {
    if(!init()) { askStudy(); return '<div class="ak-q-td" data-td="'+n+'_'+a+'"></div>'; }
    const count = available(n+':'+a).length;
    return count ? '<div class="ak-q-td"><button type="button" class="ak-q-td-btn" id="qtdb'+
    n+'_'+a+'" onclick="qStudy.open('+n+','+a+',this)" aria-haspopup="dialog" aria-expanded="false"><span>'+
    L('গভীরে যান','Go deeper')+'</span><b>'+bn(count)+'</b></button></div>' : '';
  };
  function showMenu() {
    trail=[];
    sheet.classList.remove('ak-is-detail');
    sheet.classList.add('ak-is-menu');
    sheetTitle.textContent=L('গভীরে যান','Go deeper');
    titleIcon.hidden=true; backBtn.hidden=true;
    profileSubtitle.hidden=true;
    menu.hidden=false;
    details.hidden=true;
    details.replaceChildren();
    sheet.scrollTop=0;
  }
  function open(n,a,element) {
    if(!init()) return;
    if(sheet.open) return;
    if (typeof hPushView === 'function') hPushView('q-study', 'ask-study-sheet', sheet.scrollTop);
    selectedRef=n+':'+a;
    const features=available(selectedRef);
    if(!features.length) return;
    trigger=element;
    trigger.setAttribute('aria-expanded','true');
    menu.innerHTML=features.map(key=>{
      const [title,english,icon]=cards[key];
      return '<button type="button" class="ak-study-feature-card" data-feature="'+key+'"><span class="ak-ms ak-ms-sm" aria-hidden="true">'+icon+
        '</span><strong>'+title+'</strong><span class="ak-study-english" lang="en">'+english+'</span><small class="ak-study-count">'+
        bn(hits(selectedRef,key))+'টি ফল</small></button>';
    }).join('');
    showMenu();
    sheet.showModal();
    menu.querySelector('button').focus({preventScroll:true});
  }
  const asciiDigits = v => String(v).replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
  // every verse a lesson points to: its own related list plus the verses named in its source line
  function lessonRefs(x, ref) {
    const out = [], add = r => { if (r !== ref && !out.includes(r)) out.push(r); };
    (x.v || []).forEach(add);
    const text = asciiDigits(String(x.s || '').split('বিজ্ঞানের তথ্য')[0]);
    for (const m of text.matchAll(/(\d+):(\d+)(?:\s*[-–]\s*(\d+))?/g)) {
      const last = Math.min(Number(m[3] || m[2]), Number(m[2]) + 6);
      for (let a = Number(m[2]); a <= last; a++) add(m[1] + ':' + a);
    }
    return out;
  }
  function lessonMarkup(list, key, ref) {
    const e = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    if(!list.length) return '';
    const paras = t => String(t).split('\n\n').map(p=>'<p>'+e(p)+'</p>').join('');
    const verses = refs => '<ol class="ak-study-verse-timeline">'+refs.filter(r=>{const [n]=split(r);return qData(n);}).map(r=>{const [n,a]=split(r);return verseStep(r,e(qArabic(qData(n),a)));}).join('')+'</ol>';
    return '<div class="ak-study-lessons">'+list.map(x=>{
      const rel = lessonRefs(x, ref);
      return '<article class="ak-study-lesson"><h3>'+e(x.t)+'</h3>'+
      '<div class="ak-study-lesson-verse">'+verses([ref])+'</div>'+paras(x.b)+
      (x.f?'<div class="ak-study-lesson-fact"><h4><span class="ak-ms ak-ms-sm" aria-hidden="true">science</span>বিজ্ঞানের তথ্য</h4>'+paras(x.f)+'</div>':'')+
      (rel.length?'<div class="ak-study-lesson-rel"><h4>সংশ্লিষ্ট আয়াত</h4>'+verses(rel)+'</div>':'')+
      (x.s?(key==='science'?(String(x.s).includes('বিজ্ঞানের তথ্য')?'<p class="ak-study-lesson-src"><span class="ak-ms ak-ms-sm" aria-hidden="true">info</span><span>'+e('বিজ্ঞানের তথ্য'+String(x.s).split('বিজ্ঞানের তথ্য')[1])+'</span></p>':''):'<p class="ak-study-lesson-src"><span class="ak-ms ak-ms-sm" aria-hidden="true">menu_book</span><span>'+e(x.s)+'</span></p>'):'')+'</article>';}).join('')+
      '<p class="ak-study-lesson-note"><span class="ak-ms ak-ms-sm" aria-hidden="true">info</span><span>'+L('খসড়া। বিশেষজ্ঞদের যাচাই চলছে।','Draft. Review by experts is in progress.')+'</span></p></div>';
  }
  function articleCards(ref) {
    const ids = artIds(ref); if(!ids.length) return '';
    const e = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const cards = ids.map(id=>{ const m=SCI_META.find(x=>x.id===id); if(!m) return '';
      return '<button type="button" class="ak-study-feature-card" data-article="'+e(id)+'"><span class="ak-ms ak-ms-sm" aria-hidden="true">'+(m.ic||SCI_ICONS[m.c]||'science')+'</span><strong>'+e(m.t)+'</strong><span class="ak-study-english" lang="en">'+e(m.e)+'</span><small class="ak-study-count">নিবন্ধ পড়ুন</small></button>'; }).join('');
    return '<section class="ak-study-feature-section ak-study-articles"><h3>এই আয়াত নিয়ে নিবন্ধ</h3><div class="ak-study-ayah-functions">'+cards+'</div></section>';
  }
  const lessonFiles = () => [...new Set(Object.entries(lessonIdx).filter(([,k])=>Object.keys(k).some(x=>x!=='art')).map(([r])=>'l'+r.split(':')[0]))];
  let trail=[],activeId=null;
  function openFeature(key,profileId) {
    active=key; activeId=profileId||null;
    const rid = profileId || data.index[selectedRef][key]?.[0];
    const ruling = (key==='commands' || key==='prohibitions') && rid ? rulings.topics[rid] : null;
    const profile=key==='prophet' ? data.profiles[profileId || data.index[selectedRef].prophet[0]] : null;
    sheet.classList.remove('ak-is-menu');
    sheet.classList.add('ak-is-detail');
    sheetTitle.textContent=(ruling && (profileId || data.index[selectedRef][key].length<2) ? ruling.title_bn : '') || profile?.name ||
      (key==='context'?'নির্বাচিত '+bn(selectedRef)+' আয়াতের প্রসঙ্গ':cards[key][0]);
    const glyph=titleIcon.firstElementChild;
    titleIcon.classList.remove('ak-has-arabic-name');
    glyph.className=profile?.arabic?'':'ak-ms';
    glyph.textContent=profile?.arabic || cards[key][2];
    if(profile?.arabic){glyph.lang='ar';glyph.dir='rtl';}
    else {glyph.removeAttribute('lang');glyph.removeAttribute('dir');}
    profileSubtitle.hidden=!profile?.subtitle;
    profileSubtitle.textContent=profile?.subtitle || '';
    titleIcon.hidden=true; backBtn.hidden=false;
    menu.hidden=true;
    details.hidden=false;
    const lesson = !profileId && hasLesson(selectedRef,key);
    details.innerHTML=(lesson?'<div class="ak-study-lessons" data-lessons>'+qLoadLabel()+'</div>':'')+(ruling ? rulingAll(key,lesson,profileId) : profile ? profileMarkup(profile) : (data.index[selectedRef][key]?.length ? detailMarkup(key,selectedRef) : ''))+(key==='science'&&!profileId?articleCards(selectedRef):'');
    if(lesson){
      const ref=selectedRef, n=ref.split(':')[0];
      let lTries = 0;
      const loadLessons = () => {
        qLoad('l'+n).then(rows=>{ const list=(rows[ref]||{})[key]||[]; const need=[...new Set([ref,...list.flatMap(x=>lessonRefs(x,ref))].map(r=>r.split(':')[0]))]; return Promise.all(qVerseKeys(need.map(Number)).map(k=>qLoad(k))).then(()=>{ const box=details.querySelector('[data-lessons]'); if(box && active===key && selectedRef===ref) box.outerHTML=lessonMarkup(list,key,ref); }); })
          .catch(()=>{ const box=details.querySelector('[data-lessons]'); if(box && lTries++ < 10) setTimeout(loadLessons, Math.min(3000 * Math.pow(1.5, lTries), 20000)); });
      };
      loadLessons();
    }
    sheet.scrollTop=0;
    sheetBody.scrollTop=0;
    if(profile || ruling) syncProfileTab();
    close.focus({preventScroll:true});
  }
  menu.addEventListener('click',event=>{
    const card=event.target.closest('[data-feature]');
    if(card) openFeature(card.dataset.feature);
  });
  const goBack=()=>{
    const prev=trail.pop();
    if(prev){openFeature(prev[0],prev[1]);return;}
    showMenu();
    (menu.querySelector('[data-feature="'+active+'"]') || close).focus({preventScroll:true});
  };
  backBtn.addEventListener('click',goBack);
  close.addEventListener('click',()=>sheet.close());
  sheet.addEventListener('close',()=>{ if (typeof hPopView === 'function') hPopView('q-study'); });
  sheet.addEventListener('keydown',event=>{if(event.key==='Escape') event.stopPropagation();});
  sheet.addEventListener('click',event=>{
    if(event.target!==sheet)return;
    const bounds=sheet.getBoundingClientRect();
    if(event.clientY<bounds.top || event.clientX<bounds.left || event.clientX>bounds.right) sheet.close();
  });
  sheet.addEventListener('close',()=>{
    trigger?.setAttribute('aria-expanded','false');
    if(trigger?.isConnected) trigger.focus({preventScroll:true});
  });

  function timelineReference(range) {
    const first = ranges(range)[0];
    return '<button type="button" class="ak-study-context-range-jump" data-context-jump="'+esc(first)+'" aria-label="'+bn(first)+' আয়াতে চলে যান">'+refText(range)+'</button>';
  }
    const bn = value => String(value).replace(/[0-9]/g, ch => qNum(Number(ch)));
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const visible = value => esc(String(value ?? '').replace(/\s*-\s*/g, '। ').replace(/\d+:\d+(?:-\d+)?/g,bn));
    const icon = name => '<i data-lucide="' + name + '" aria-hidden="true"></i>';
    const ranges = value => String(value).replace(/–/g,'-').split(/[;,]/).flatMap(piece => {
      const m = piece.trim().match(/^(\d+):(\d+)(?:-(\d+))?$/);
      return m ? Array.from({length:Number(m[3] || m[2])-Number(m[2])+1},(_,i)=>m[1]+':'+(Number(m[2])+i)) : [];
    });
    const refText = ref => '<bdi dir="ltr">'+bn(ref)+'</bdi>';
    const referencePill = (ref, label=ref) => '<button type="button" class="ak-badge" data-context-jump="'+esc(ref)+'" aria-label="'+bn(ref)+' আয়াতে চলে যান">'+refText(label)+'</button>';
    // the verse translation(s) the reader has switched on (Islamic Foundation by default), never the word-by-word file's own line
    const studyTranslationSource = () => {
      const names = qTrOn().map(k => { const t = Q_TRS.find(x => x[0] === k); return t ? L(t[1], t[2]) : ''; }).filter(Boolean);
      const bn = names.length ? names.join(' · ') : 'ইসলামিক ফাউন্ডেশন (চলিত)';
      const en = names.length ? names.join(' · ') : 'Islamic Foundation';
      return '<small class="ak-study-tr-source">'+L('অনুবাদ: ' + bn, 'Translation: ' + en)+'</small>';
    };
    const studyTr = ref => { const [n,a]=split(ref), d=qData(n); const t=qTrOn().map(k=>qTrText(n,a,k,d)).filter(Boolean); return (t.length?t:[d.t[a-1]]).map(x=>'<p class="ak-study-translation">'+esc(x)+'</p>'+studyTranslationSource()).join(''); };
    const verseStep = ref => {
      const [n,a] = split(ref), d = qData(n);
      return '<li class="ak-study-context-step ak-study-reader-step">'+qVerseCard(n,a,d,true)+'</li>';
    };
    const verseTimeline = items => '<ol class="ak-study-verse-timeline">'+items.join('')+'</ol>';
    const compact = ref => {
      const [n,a] = split(ref);
      return verseStep(ref);
    };
    const disclosure = (label, content, extraClass='') => '<details class="study-verse-more'+extraClass+'"><summary>'+label+
      ' <span class="ak-ms ak-ms-sm" aria-hidden="true">expand_more</span></summary>'+content+'</details>';
    const rangeDetails = (ref, label='আয়াতগুলো পড়ুন · '+refText(ref)) => ranges(ref).length
      ? '<details class="ak-study-verse-more" data-study-range="'+esc(ref)+'"><summary>'+label+
        ' <span class="ak-ms ak-ms-sm" aria-hidden="true">expand_more</span></summary><div></div></details>' : '';
    const result = (title, text, more='', label='') => '<section class="ak-study-feature-section">'+(label ? '<span class="ak-study-context-kind">'+visible(label)+'</span>' : '')+'<h3>'+visible(title)+'</h3><div class="ak-study-reading-card">'+(text ? '<p>'+visible(text)+'</p>' : '')+more+'</div></section>';
    const hint = text => '<p class="ak-hint ak-study-context-reading"><span class="ak-ms ak-ms-sm" aria-hidden="true">info</span><span>'+visible(text)+'</span></p>';

  function detailMarkup(go,ref) {
    const hit=data.index[ref][go];
    let content='';
    if(go==='context') {
        content = hit.map((id,i)=>{
          const [start,end,title,description]=data.context[id];
          const r=ref.split(':')[0]+':'+start+'-'+end;
          const isBroad = i>0 || id.startsWith('B');
          const paragraphs = description.map(([range,text])=>'<li class="ak-study-context-step">'+
            (range ? timelineReference(range) : '')+
            '<p>'+esc(text)+'</p></li>').join('');
          return '<section class="ak-study-context"><div class="ak-study-context-kind">'+(isBroad?'বৃহত্তর প্রসঙ্গ':'মূল প্রসঙ্গ')+'</div>'+
            '<h3>'+visible(title)+'</h3><ol class="ak-study-context-timeline">'+paragraphs+'</ol>'+
            '<p class="ak-study-context-reading"><span class="ak-ms ak-ms-sm" aria-hidden="true">info</span><span>'+ (isBroad?'ঘটনাটা শুরু থেকে বুঝতে ':'এই অংশটা আরও ভালোভাবে বুঝতে ')+'<strong>'+bn(r.replace('-', '–'))+'</strong> আয়াত পড়ে নিন।</span></p></section>';
        }).join('<hr class="ak-study-context-divider">');
        const [first] = data.context[hit[0]];
        const target = ref.split(':')[0]+':'+first;
        content += '<button type="button" class="ak-study-context-jump" data-context-jump="'+esc(target)+'">প্রসঙ্গের প্রথম আয়াতে চলে যান <span class="ak-ms ak-ms-sm" aria-hidden="true">arrow_forward</span></button>';

      } else if(go==='phrases') {
        content = hint('কুরআনের অনেক আয়াতেই একই শব্দ পাশাপাশি বারবার এসেছে। কোথায় কোথায় এমন মিল পাওয়া গেছে, সেগুলোই নিচে সাজিয়ে রাখা হয়েছে।')
          + hit.map(id=>{
            const [wordCount,frequency,occurrences]=data.phrases[id];
            const [phraseRef,start] = occurrences.find(([r])=>r===ref) || occurrences[0];
            const vowelled = data.words[phraseRef].slice(start-1,start-1+wordCount).join(' ');
            return '<details class="ak-study-phrase" data-phrase="'+esc(id)+'"'+
              '><summary><div class="ak-study-phrase-label"><span class="ak-study-phrase-ar" dir="rtl" lang="ar">'+esc(vowelled)+'</span><small>এই শব্দ '+bn(wordCount)+'টি একসাথে এসেছে '+bn(frequency)+' বার।</small></div><span class="ak-ms ak-ms-sm" aria-hidden="true">expand_more</span></summary><div class="ak-study-phrase-hits"></div></details>';
          }).join('');
      } else if(go==='journey') {
        const journeys = new Map();
        for (const id of hit) {
          const step = data.steps[id];
          if (!journeys.has(step.journey_id)) journeys.set(step.journey_id, new Set());
          journeys.get(step.journey_id).add(id);
        }
        content = hint('কাহিনিটি সহজে পড়তে ঘটনাগুলোকে ছোট ছোট পাঠপর্বে সাজানো হয়েছে। আপনার পড়া আয়াতটি যে পর্বের সঙ্গে যুক্ত, সেটি আগে দেখানো হয়েছে। আগের ও পরের পর্ব দেখতে নিচে ‘সব পাঠপর্ব দেখুন’ খুলুন।')+
          [...journeys].map(([id,current])=>{
            const journey=data.journeys[id];
            const steps=data.journeySteps[id];
            const stepLabel=step=>'পাঠপর্ব '+bn(step.reading_order);
            const currentEpisodes=steps.filter(step=>current.has(step.step_id)).map(step=>{
              const companion=step.companion_refs.split(';').find(part=>ranges(part).includes(ref));
              return '<div class="ak-study-journey-current"><div class="ak-study-journey-status"><span class="ak-study-context-kind" aria-current="step">বর্তমান '+
                stepLabel(step)+'</span><span class="ak-small">মোট '+bn(steps.length)+'টি পর্ব রয়েছে</span></div><h4>'+visible(step.heading_bn)+'</h4>'+
                '<p>'+visible(step.description_bn)+'</p>'+
                rangeDetails(step.primary_refs,'মূল বর্ণনার আয়াত পড়ুন')+
                (companion && !ranges(step.primary_refs).includes(ref) ? rangeDetails(companion,'এই সূরার বর্ণনা পড়ুন') : '')+'</div>';
            }).join('');
            const episodes=steps.map(step=>{
              const first=ranges(step.primary_refs)[0];
              return '<li class="ak-study-context-step"><span class="ak-study-context-kind"'+
                (current.has(step.step_id)?' aria-current="step"':'')+'>'+stepLabel(step)+'</span>'+
                '<h4>'+visible(step.heading_bn)+'</h4>'+
                (current.has(step.step_id)?'<p class="ak-small">আপনার পড়া আয়াতের সঙ্গে যুক্ত</p>':'')+
                (first ? referencePill(first,step.primary_refs.replace('-', '–')) : '')+
                '<p>'+visible(step.description_bn)+'</p>'+rangeDetails(step.primary_refs,'আয়াতগুলো পড়ুন')+'</li>';
            });
            return result(journey.heading_bn,journey.description_bn,currentEpisodes+
              disclosure('সব পাঠপর্ব দেখুন ('+bn(steps.length)+')','<p class="ak-study-journey-note">'+
              visible(journey.chronology_note_bn)+'</p>'+verseTimeline(episodes),' study-journey-list'));
          }).join('');
      } else if(go==='parallel') {
        content = hint('মহান আল্লাহ কুরআনের বিভিন্ন সূরায় একই ঘটনার কথা পুনরাবৃত্তি করেছেন, যেন আমরা সেই ঘটনাগুলোর শিক্ষা ভুলে না যাই এবং বারবার স্মরণ করি। ঘটনাটি কোথায় কীভাবে এসেছে, তা নিচে সাজিয়ে রাখা হয়েছে।')+
          hit.map(id=>{
            const entry=data.parallel[id];
            const passages=entry.passages.map(([range,focus])=>{
              const refs=ranges(range);
              if (!refs.length) return '';
              const label=range.replace('-', '–');
              return '<li class="ak-study-context-step">'+referencePill(refs[0],label)+
                '<p>'+visible(focus)+'</p>'+rangeDetails(range,'আয়াতগুলো পড়ুন')+'</li>';
            });
            return result(entry.heading,entry.description,
              '<div class="ak-study-parallel-passages">'+verseTimeline(passages)+'</div>');
          }).join('');
      }
    return content;
  }
  function highlightedVerse(ref, starts, wordCount) {
    const words=data.words[ref];
    const matched=new Set();
    for(const start of starts){
      for(let i=start-1;i<start-1+wordCount;i++) matched.add(i);
    }
    const output=[];
    for(let i=0;i<words.length;){
      if(!matched.has(i)){output.push(esc(words[i++]));continue;}
      const group=[];
      while(i<words.length && matched.has(i)) group.push(esc(words[i++]));
      output.push('<mark>'+group.join(' ')+'</mark>');
    }
    return verseStep(ref);
  }

  function rulingAll(key, skipHint, profileId) {
    const ids = data.index[selectedRef][key];
    if(profileId || ids.length<2) return rulingMarkup(rulings.topics[profileId||ids[0]],key,skipHint,false);
    return ids.map((id,i)=>rulingMarkup(rulings.topics[id],key,skipHint||i>0,true)).join('');
  }
  function rulingMarkup(topic, key, skipHint, stacked) {
    const choices = data.index[selectedRef][key];
    const picker = !stacked && choices.length > 1 ? '<div class="ak-study-profile-select">' + choices.map(id =>
      '<button type="button" data-ruling="'+esc(id)+'" aria-pressed="'+(id===topic.id)+'">'+esc(rulings.topics[id].title_bn)+'</button>').join('')+'</div>' : '';
    const navigation = stacked ? '' : '<nav class="ak-study-profile-nav" aria-label="বিধানের বিষয়গুলো">'+topic.sections.map(section =>
      '<button type="button" data-profile-target="'+esc(section.id)+'"><span class="ak-ms ak-ms-sm" aria-hidden="true">menu_book</span>'+esc(section.heading_bn)+'</button>').join('')+'</nav>';
    const sections = topic.sections.map(section => {
      const items = section.passages.map(passage => '<li class="ak-study-context-step">'+
        '<h4>'+esc(passage.title_bn || section.heading_bn)+'</h4>'+passage.verses.map(verse =>
          '<div class="ak-study-ruling-verse">'+((() => {
            const [n,a] = split(verse.ref), d = qData(n);
            return d ? qVerseCard(n,a,d,true) : referencePill(verse.ref);
          })())+'</div>').join('')+'</li>');
      return '<section class="ak-study-feature-section"><h3 tabindex="-1" data-profile-section="'+esc(section.id)+'"><span class="ak-ms ak-ms-sm" aria-hidden="true">menu_book</span>'+esc(section.heading_bn)+'</h3><div class="ak-study-reading-card">'+verseTimeline(items)+'</div></section>';
    }).join('');
    return '<div class="ak-study-prophet-profile">'+(stacked?'<h2 class="ak-study-topic-title">'+esc(topic.title_bn)+'</h2>':'')+picker+navigation+(skipHint?'':hint('খসড়া। বিশেষজ্ঞদের যাচাই চলছে।'))+sections+'</div>';
  }

  function profileMarkup(profile) {
    const icons = {sum:'menu_book',tl:'timeline',mj:'auto_awesome',ni:'favorite',blessings:'favorite',wh:'explore',conduct:'flag',qm:'waves',er:'spa',br:'psychology',du:'volunteer_activism',sf:'label'};
    const sections = [{id:'sum',title:'সারসংক্ষেপ'},...profile.sections];
    if (profile.related?.length) sections.push({id:'related',title:profile.id==='MUSA'?'সমান্তরাল বর্ণনা':'সম্পর্কিত পাঠ'});
    const sectionIcon = id => '<span class="ak-ms ak-ms-sm" aria-hidden="true">'+(icons[id] || 'compare_arrows')+'</span>';
    const heading = ({id,title}) => '<h3 tabindex="-1" data-profile-section="'+id+'">'+sectionIcon(id)+esc(title)+'</h3>';
    const referenceLinks = refs => '<div class="ak-study-profile-refs">'+refs.map(ref=>referencePill(ranges(ref)[0],ref.replace('-', '–'))).join('')+'</div>';
    const summary = '<section class="ak-study-feature-section">'+heading(sections[0])+
      '<div class="ak-study-reading-card"><p>'+esc(profile.intro)+'</p>'+
      referenceLinks(profile.refs)+'</div></section>';
    const body = profile.sections.map(section=>{
      const groups = section.groups || [section];
      const cards = groups.map(group=>{
        const headingTag = group.title && section.groups ? 'h5' : 'h4';
        const items = group.rows.map(([title,description,refs,mistake,blocks])=>{
          const titleMarkup = section.kind==='duas'
            ? (blocks?.length ? blocks.map(([ar,tr])=>'<p class="ak-arabic" dir="rtl" lang="ar">'+esc(ar)+'</p><p class="ak-study-dua-tr ak-study-translation">'+esc(tr)+'</p>'+studyTranslationSource()).join('') : '<p class="ak-arabic" dir="rtl" lang="ar">'+esc(title)+'</p>')
            : '<'+headingTag+'>'+esc(title)+'</'+headingTag+'>';
          return '<li class="ak-study-context-step">'+titleMarkup+
            (mistake?'<span class="ak-study-context-kind">ভুল ও উপলব্ধি</span>':'')+
            '<p>'+esc(description)+'</p>'+referenceLinks(refs)+'</li>';
        });
        const groupHeading = section.groups ? '<h4 class="ak-study-profile-group-title ak-study-context-kind">'+esc(group.title)+'</h4>' : '';
        return '<div class="ak-study-reading-card">'+groupHeading+(group.note?'<p class="ak-small">'+esc(group.note)+'</p>':'')+verseTimeline(items)+'</div>';
      }).join('');
      return '<section class="ak-study-feature-section">'+heading(section)+cards+'</section>';
    }).join('');
    const related = profile.related?.length ? '<section class="ak-study-feature-section ak-study-profile-related">'+heading(sections.at(-1))+
      hint(profile.related_intro)+referenceLinks(profile.related.map(({ref})=>ref))+'</section>' : '';
    const navigation = '<nav class="ak-study-profile-nav" aria-label="নবী পরিচিতির বিভাগ">'+sections.map(({id,title})=>
      '<button type="button" data-profile-target="'+id+'">'+sectionIcon(id)+esc(title)+'</button>').join('')+'</nav>';
    const picks = data.index[selectedRef].prophet;
    const chooser = picks.length>1 ? '<div class="ak-study-profile-select">'+picks.map(id=>
      '<button type="button" data-study-profile="'+esc(id)+'" aria-pressed="'+(id===profile.id)+'">'+esc(data.profiles[id].name)+'</button>').join('')+'</div>' : '';
    return '<div class="ak-study-prophet-profile">'+navigation+chooser+summary+body+related+'</div>';
  }

  function syncProfileTab() {
    if (details.hidden) return;
    const nav = details.querySelector('.ak-study-profile-nav');
    if (!nav) return;
    const headings = [...details.querySelectorAll('[data-profile-section]')];
    const boundary = nav.getBoundingClientRect().bottom + 16;
    const atBottom = sheetBody.scrollTop > 0 && sheetBody.scrollHeight-sheetBody.scrollTop-sheetBody.clientHeight <= 2;
    const heading = atBottom ? headings.at(-1) : headings.findLast(item=>item.getBoundingClientRect().top<=boundary) || headings[0];
    const tab = nav.querySelector('[data-profile-target="'+heading.dataset.profileSection+'"]');
    if (tab.hasAttribute('aria-current')) return;
    nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
    tab.setAttribute('aria-current','location');
    const strip = nav.getBoundingClientRect(), item = tab.getBoundingClientRect();
    if (item.right > strip.right) nav.scrollLeft += item.right - strip.right + 8;
    if (item.left < strip.left) nav.scrollLeft -= strip.left - item.left + 8;
  }
  sheetBody.addEventListener('scroll',syncProfileTab,{passive:true});


  function loadTimeline(refs, render) {
    const chapters = [...new Set(refs.map(ref=>split(ref)[0]))];
    return qDeferredMarkup(chapters,()=>verseTimeline(refs.map(render)));
  }
  function fillPhrase(section) {
    const body=section.querySelector('.ak-study-phrase-hits');
    if(body.dataset.loaded)return;
    body.dataset.loaded='true';
    const [length,,occurrences]=data.phrases[section.dataset.phrase];
    const byVerse=new Map();
    for(const [ref,start] of occurrences){
      if(!byVerse.has(ref)) byVerse.set(ref,[]);
      byVerse.get(ref).push(start);
    }
    const refs=[...byVerse.keys()];
    if(refs.includes(selectedRef)){refs.splice(refs.indexOf(selectedRef),1);refs.unshift(selectedRef);}
    const render = ref=>highlightedVerse(ref,byVerse.get(ref),length);
    const extra=refs.slice(4);
    body.innerHTML=loadTimeline(refs.slice(0,4),render)+
      (extra.length?'<details class="ak-study-verse-more" data-study-phrase-more><summary>আরও '+bn(extra.length)+
        'টি আয়াত দেখুন <span class="ak-ms ak-ms-sm" aria-hidden="true">expand_more</span></summary><div></div></details>':'');
    const more=body.querySelector('[data-study-phrase-more]');
    more?.addEventListener('toggle',()=>{
      const target=more.lastElementChild;
      if(more.open && !target.childElementCount) target.innerHTML=loadTimeline(extra,render);
    });
  }
  details.addEventListener('toggle',event=>{
    const target=event.target;
    if(!target.open) return;
    if(target.matches('.ak-study-phrase')) fillPhrase(target);
    if(target.hasAttribute('data-study-range') && !target.lastElementChild.childElementCount){
      target.lastElementChild.innerHTML=loadTimeline(ranges(target.dataset.studyRange),compact);
    }
  },true);
  details.addEventListener('click',event=>{
    const ruling=event.target.closest('[data-ruling]');
    if(ruling){trail.push([active,activeId]);openFeature(active,ruling.dataset.ruling);return;}
    const art=event.target.closest('[data-article]');
    if(art){ const id=art.dataset.article; sci.ret={n:+selectedRef.split(':')[0],a:+selectedRef.split(':')[1],key:active,id:activeId}; sheet.close(); openSci(id,'sci'); return; }
    const picker=event.target.closest('[data-study-profile]');
    if(picker){trail.push([active,activeId]);openFeature('prophet',picker.dataset.studyProfile);return;}
    const profileTab=event.target.closest('[data-profile-target]');
    if(profileTab){
      const heading=details.querySelector('[data-profile-section="'+profileTab.dataset.profileTarget+'"]');
      const nav=profileTab.closest('.ak-study-profile-nav');
      sheetBody.scrollTop+=heading.getBoundingClientRect().top-sheetBody.getBoundingClientRect().top-nav.offsetHeight-12;
      syncProfileTab();
      heading.focus({preventScroll:true});
      return;
    }
    const jump=event.target.closest('[data-context-jump]');
    if(jump){
      const [n,a]=split(jump.dataset.contextJump);
      window.__studyJumpReturn = {
        n: +selectedRef.split(':')[0],
        a: +selectedRef.split(':')[1],
        key: active,
        id: activeId
      };
      sheet.close();
      if(!document.getElementById('askQPage').classList.contains('ak-open')) xGoVerse(n,a);
      else if(qv.n===n) qGo(a);
      else qOpen(n,a);
    }
  });
  const reopen=r=>{
    const el=document.getElementById('qtdb'+r.n+'_'+r.a);
    if(!el||sheet.open) return;
    open(r.n,r.a,el);
    if(r.key && sheet.classList.contains('ak-is-menu')) openFeature(r.key,r.id||undefined);
  };
  return {button,open,lessonFiles,reopen};
})();
(function () {
  'use strict';
  // Resolve shared local verses before indexing. The page stays self-contained.
  DATA.problems.forEach(function (p) {
    p.refs.forEach(function (r) { r.verses = r.keys.map(function (key) { return DATA.ayahs[key]; }); });
  });

  /* ---------- helpers ---------- */
  var BN_DIGITS = '০১২৩৪৫৬৭৮৯';
  function toBn(v) { return String(v).replace(/\d/g, function (d) { return BN_DIGITS[+d]; }); }
  function bnDigitsToEn(s) {
    return String(s == null ? '' : s).replace(/[০-৯]/g, function (ch) { return String(BN_DIGITS.indexOf(ch)); });
  }
  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; }); }
  function prefersReduced() {
    try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function scrollBehavior() { return prefersReduced() ? 'auto' : 'smooth'; }

  var $ = function (sel, root) { return (root || askRoot).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || askRoot).querySelectorAll(sel)); };

  /* ---------- lookup maps ---------- */
  var catMap = {};
  DATA.cats.forEach(function (c) { catMap[c.key] = c; });
  var parentMap = {};
  DATA.parents.forEach(function (c) { parentMap[c.key] = c; });

  var counts = {};
  var openSet = {};
  DATA.problems.forEach(function (p) {
    counts[p.cat] = (counts[p.cat] || 0) + 1;
    var c = catMap[p.cat];
    var parts = [p.topic, p.summary, p.guidance, p.notes || '', c.bn, c.short, c.enLabel, parentMap[p.parent].bn, p.catRaw];
    p.refs.forEach(function (r) {
      parts.push(r.label);
      r.verses.forEach(function (v) { parts.push(v.ar, v.bn, v.sn); });
    });
    /* Normalise Bengali digits to ASCII so "বাকারা ২:২৮২" and "2026" all match. */
    p._hay = bnDigitsToEn(parts.join(' ')).toLowerCase();
  });

  var parentCounts = {};
  DATA.parents.forEach(function (par) {
    parentCounts[par.key] = DATA.problems.filter(function (p) { return p.parent === par.key; }).length;
  });


  /* ---------- semantic search (algorithmic, no LLM) ---------- */
  var STOPWORDS = {};
  'আমি আমার আমাদের আপনি আপনার সে তিনি তারা এই ওই যে যা কি কেন কিভাবে কখন কোথায় কোন কোনো সব অনেক বেশি কম না নয় হয় হবে হয়েছে আছে নেই করে করেন করার করা করতে করেছে যায় যাবে দিয়ে সাথে মধ্যে উপর নিচে আগে পরে থেকে জন্য এবং ও আর বা যদি তবে কিন্তু তাহলে যেন কারণে সময় দিন আজ কাল এখন তখন তাই এভাবে ওভাবে সম্পর্কে বিষয়ে জানতে চাই বলুন বলে নিয়ে দয়া করে'.split(' ').forEach(function (w) { STOPWORDS[w] = 1; });
  var SUFFIXES = ['দেরকে', 'থেকে', 'পর্যন্ত', 'গুলো', 'গুলি', 'দের', 'রা', 'খানা', 'সাথে', 'ছাড়া', 'ের', 'ে', 'তে', 'য়', 'র', 'কে'];
  function stemTok(w) {
    var changed = true;
    while (changed) {
      changed = false;
      for (var i = 0; i < SUFFIXES.length; i++) {
        var suf = SUFFIXES[i];
        if (w.length > suf.length + 2 && w.slice(-suf.length) === suf) { w = w.slice(0, -suf.length); changed = true; break; }
      }
    }
    return w;
  }
  function tokenize(text) {
    return bnDigitsToEn(String(text || '').toLowerCase()).split(/[^\u0980-\u09FFa-z0-9]+/).filter(Boolean);
  }
  function contentTokens(text) {
    var out = [];
    tokenize(text).forEach(function (t) {
      if (!STOPWORDS[t]) { var st = stemTok(t); if (st.length >= 2) out.push(st); }
    });
    return out;
  }
  var SYN_GROUPS = [
    ['জমি', 'ভূমি', 'সম্পত্তি', 'উত্তরাধিকার'], ['ভাই', 'ভাইবোন', 'ভ্রাতা', 'বোন', 'সহোদর'], ['বিরোধ', 'দ্বন্দ্ব', 'ঝগড়া', 'বিবাদ', 'মীমাংসা', 'মধ্যস্থতা', 'বিবদমান'],
    ['উত্তরাধিকার', 'ওয়ারিশ', 'মিরাস'],
    ['স্বামী', 'পতি'], ['স্ত্রী', 'পত্নী'], ['মা', 'মাতা'], ['বাবা', 'পিতা'],
    ['ছেলে', 'সন্তান', 'শিশু'], ['মেয়ে', 'কন্যা'], ['টাকা', 'অর্থ', 'পয়সা'],
    ['ঋণ', 'ধার', 'দেনা'], ['বিয়ে', 'নিকাহ'], ['তালাক', 'বিচ্ছেদ'],
    ['সালাত', 'নামাজ', 'নামায'], ['সিয়াম', 'রোজা', 'রোযা'], ['প্রার্থনা', 'দুআ', 'দোয়া'],
    ['তওবা', 'অনুতাপ'], ['রিবা', 'সুদ'], ['হজ্জ', 'হজ', 'হাজ্জ'], ['যাকাত', 'দান', 'সাদাকাহ', 'সদকা'],
    ['ইবাদত', 'উপাসনা'], ['অসুস্থ', 'রোগ', 'অসুখ'], ['চিকিৎসা', 'ঔষধ', 'ওষুধ'],
    ['মৃত্যু', 'মারা', 'মৃত'], ['পর্দা', 'হিজাব'], ['ফিরিশতা', 'মালাইকা', 'ফেরেশতা'],
    ['জান্নাত', 'জান্নাহ', 'বেহেশত'], ['শয়তান', 'শাইতান'], ['অজু', 'ওজু', 'উযূ'],
    ['রমাদান', 'রামাদান', 'রমযান', 'রোজা'],
    ['মনোযোগ', 'মনযোগ', 'খুশু', 'খুশূ', 'একাগ্রতা', 'একাগ্র', 'বিনয়', 'বিনম্রতা']
  ];
  var synMap = {};
  SYN_GROUPS.forEach(function (g) {
    var stems = g.map(stemTok);
    stems.forEach(function (st) {
      var cur = synMap[st] || [];
      stems.forEach(function (x) { if (x !== st && cur.indexOf(x) === -1) cur.push(x); });
      synMap[st] = cur;
    });
  });
  var docDf = {};
  DATA.problems.forEach(function (p) {
    var c = catMap[p.cat], par = parentMap[p.parent];
    var tf = {};
    function addW(text, w) { contentTokens(text).forEach(function (t) { tf[t] = (tf[t] || 0) + w; }); }
    addW(p.topic, 3); addW(p.summary, 2); addW(p.guidance, 1); addW(p.notes || '', 1); addW(p.st || '', 2);
    addW(c.bn, 2); addW(par.bn, 2);
    p.refs.forEach(function (r) { addW(r.sn, 2); });
    p._tf = tf;
    Object.keys(tf).forEach(function (t) { docDf[t] = (docDf[t] || 0) + 1; });
  });
  function docIdf(t) { return Math.log(1 + DATA.problems.length / (1 + (docDf[t] || 0))); }
  var triIndex = {};
  Object.keys(docDf).forEach(function (t) {
    if (t.length < 4) return;
    for (var i = 0; i + 3 <= t.length; i++) {
      var g = t.slice(i, i + 3);
      (triIndex[g] = triIndex[g] || []).push(t);
    }
  });
  function trigrams(t) { var s = []; for (var i = 0; i + 3 <= t.length; i++) s.push(t.slice(i, i + 3)); return s; }
  var fuzzyCache = {};
  function levDist(a, b) {
    var al = Array.from(a), bl = Array.from(b);
    if (Math.abs(al.length - bl.length) > 2) return 99;
    var prev = bl.map(function (_, j) { return j; });
    for (var i = 1; i <= al.length; i++) {
      var cur = [i];
      for (var j = 1; j <= bl.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (al[i - 1] === bl[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[bl.length];
  }
  function fuzzyVariants(t) {
    if (fuzzyCache[t]) return fuzzyCache[t];
    if (docDf[t] || t.length < 4) { fuzzyCache[t] = []; return []; }
    var cand = {};
    trigrams(t).forEach(function (g) { (triIndex[g] || []).forEach(function (v) { cand[v] = (cand[v] || 0) + 1; }); });
    var tt = trigrams(t), out = [];
    Object.keys(cand).forEach(function (v) {
      var vv = trigrams(v), inter = cand[v], uni = tt.length + vv.length - inter;
      var ok = uni > 0 && inter / uni >= 0.45;
      if (!ok) ok = levDist(t, v) <= (Array.from(t).length >= 6 ? 2 : 1);
      if (ok) out.push(v);
    });
    fuzzyCache[t] = out;
    return out;
  }
  function scoreDoc(p, qtoks) {
    var score = 0, matched = 0;
    qtoks.forEach(function (t) {
      var best = 0;
      [t].concat(synMap[t] || []).forEach(function (v) {
        var s2 = docIdf(v) * (p._tf[v] || 0);
        if (s2 > best) best = s2;
      });
      if (!best) fuzzyVariants(t).forEach(function (v) {
        var s2 = 0.7 * docIdf(v) * (p._tf[v] || 0);
        if (s2 > best) best = s2;
      });
      if (best > 0) matched++;
      score += best;
    });
    return { s: score, m: matched };
  }
  function semanticSearch(q) {
    var qtoks = Array.from(new Set(contentTokens(q)));
    if (!qtoks.length) return [];
    var phrase = bnDigitsToEn(q.trim().toLowerCase());
    return DATA.problems.map(function (p) {
      var sc = scoreDoc(p, qtoks);
      if (sc.s <= 0 || sc.m < (qtoks.length > 2 ? 2 : 1)) return null;
      var s2 = sc.s * sc.m;
      if (phrase.length > 3 && (p.topic + ' ' + p.summary).toLowerCase().indexOf(phrase) !== -1) s2 += 8;
      return { p: p, s: s2 };
    }).filter(Boolean).sort(function (a, b) { return (b.s - a.s) || (a.p.id - b.p.id); }).map(function (x) { return x.p; });
  }
  /* The verse index needs the verse text, which arrives with ask-ayahs.json. Rebuild it once that data is in,
     because loading replaces the light ayah objects (and their _tf) the first time. */
  var verseDf = {}, verseN = 0, verseIdxKey = '';
  function ensureVerseIndex() {
    var key = ayahsReady() ? 'full' : 'light';
    if (key === verseIdxKey) return;
    verseIdxKey = key; verseDf = {}; verseN = 0;
    Object.keys(DATA.ayahs).forEach(function (k) {
      var v = DATA.ayahs[k];
      verseN++;
      var tf = {};
      [v.bn, (v.translations || {}).if, (v.translations || {}).az, v.sn, String(v.s) + ':' + String(v.n)].forEach(function (t) {
        contentTokens(t).forEach(function (x) { tf[x] = (tf[x] || 0) + 1; });
      });
      v._tf = tf;
      Object.keys(tf).forEach(function (t) { verseDf[t] = (verseDf[t] || 0) + 1; });
    });
  }
  function verseIdf(t) { return Math.log(1 + verseN / (1 + (verseDf[t] || 0))); }
  function semanticVerses(q) {
    ensureVerseIndex();
    var qtoks = Array.from(new Set(contentTokens(q)));
    if (!qtoks.length) return [];
    var out = [];
    Object.keys(DATA.ayahs).forEach(function (k) {
      var v = DATA.ayahs[k], s2 = 0;
      qtoks.forEach(function (t) {
        var best = 0;
        [t].concat(synMap[t] || []).forEach(function (x) {
          var sc = verseIdf(x) * (v._tf[x] || 0);
          if (sc > best) best = sc;
        });
        s2 += best;
      });
      if (s2 > 0) out.push({ v: v, s: s2 });
    });
    return out.sort(function (a, b) { return b.s - a.s; }).slice(0, 20).map(function (x) { return x.v; });
  }
  function articleGroups(list) {
    var map = {}, order = [];
    list.forEach(function (p) {
      var key = p.cat + '|' + p.topic;
      if (!map[key]) { map[key] = { cat: p.cat, topic: p.topic, items: [], best: p }; order.push(map[key]); }
      map[key].items.push(p);
    });
    return order;
  }
  /* search history, suggestions, trending */
  var HIST_KEY = 'husban-life-search-history';
  function loadHist() { try { return JSON.parse(localStorage.getItem(HIST_KEY)) || []; } catch (e) { return []; } }
  function pushHist(q) {
    q = q.trim();
    if (!q) return;
    var h = loadHist().filter(function (x) { return bnDigitsToEn(x.q.toLowerCase()) !== bnDigitsToEn(q.toLowerCase()); });
    h.unshift({ q: q, ts: Date.now() });
    h = h.slice(0, 15);
    try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (e) {}
  }
  function removeHist(q) {
    var h = loadHist().filter(function (x) { return x.q !== q; });
    try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (e) {}
    renderSearchLanding();
  }
  function clearHist() {
    try { localStorage.removeItem(HIST_KEY); } catch (e) {}
    renderSearchLanding();
  }
  var TREND_SEEDS = ['সালাত', 'সিয়াম', 'যাকাত', 'হজ্জ', 'বিয়ে', 'তালাক', 'ঋণ', 'রিবা', 'উত্তরাধিকার', 'জমি', 'স্ত্রী', 'সন্তান', 'মৃত্যু', 'অসুস্থতা', 'প্রার্থনা', 'তওবা', 'পর্দা', 'অজু'];
  var suggestTerms = [];
  (function () {
    var freq = {};
    DATA.problems.forEach(function (p) {
      contentTokens(p.topic + ' ' + p.summary).forEach(function (t) { freq[t] = (freq[t] || 0) + 1; });
    });
    Object.keys(freq).filter(function (t) { return freq[t] >= 3; })
      .sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 220)
      .forEach(function (t) { suggestTerms.push({ label: t, kind: 'বিষয়' }); });
    DATA.cats.forEach(function (c) { suggestTerms.push({ label: c.bn, kind: 'বিভাগ' }); });
    DATA.parents.forEach(function (c) { suggestTerms.push({ label: c.bn, kind: 'বিভাগ' }); });
    TREND_SEEDS.forEach(function (t) { suggestTerms.push({ label: t, kind: 'জনপ্রিয়' }); });
  })();
  function suggestionsFor(q) {
    var nq = bnDigitsToEn(q.trim().toLowerCase());
    if (nq.length < 2) return [];
    var out = [], seen = {};
    loadHist().forEach(function (h) {
      if (!seen[h.q] && bnDigitsToEn(h.q.toLowerCase()).indexOf(nq) !== -1) { seen[h.q] = 1; out.push({ label: h.q, kind: 'সাম্প্রতিক' }); }
    });
    suggestTerms.forEach(function (t) {
      if (!seen[t.label] && bnDigitsToEn(t.label.toLowerCase()).indexOf(nq) !== -1) { seen[t.label] = 1; out.push(t); }
    });
    return out.slice(0, 8);
  }
  function hideSuggests() {
    ['#homeSuggest', '#suggestBox'].forEach(function (sel) {
      var b = $(sel);
      if (b) { b.hidden = true; b.innerHTML = ''; }
    });
  }
  function renderSuggest(box, q) {
    if (!box) return;
    var list = suggestionsFor(q);
    if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = list.map(function (t) {
      return '<button type="button" class="suggest-row" data-suggest="' + esc(t.label) + '"><span class="ak-ms ak-ms-sm">search</span><span class="sg-label">' + esc(t.label) + '</span><span class="sg-kind">' + esc(t.kind) + '</span></button>';
    }).join('');
    box.hidden = false;
  }
  function renderSearchLanding() {
    var h = loadHist();
    var sec = $('#historySec'), list = $('#historyList');
    if (sec && list) {
      sec.hidden = !h.length;
      list.innerHTML = h.map(function (x) {
        return '<div class="hist-row"><button type="button" class="hist-q" data-hist-q="' + esc(x.q) + '"><span class="ak-ms ak-ms-sm">schedule</span><span>' + esc(x.q) + '</span></button><button type="button" class="hist-x" data-hist-del="' + esc(x.q) + '" aria-label="সরিয়ে দিন" title="সরিয়ে দিন"><span class="ak-ms ak-ms-sm">close</span></button></div>';
      }).join('');
    }
    var freq = {};
    h.forEach(function (x) { freq[x.q] = (freq[x.q] || 0) + 1; });
    var terms = [];
    Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 6).forEach(function (t) { terms.push(t); });
    TREND_SEEDS.forEach(function (t) { if (terms.indexOf(t) === -1) terms.push(t); });
    var tc = $('#trendChips');
    if (tc) tc.innerHTML = terms.slice(0, 14).map(function (t) {
      return '<button type="button" class="ak-chip trend-chip" data-trend="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
  }
  function startVoice(btn) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast('এই ব্রাউজারে ভয়েস সার্চ নেই'); return; }
    var input = document.getElementById(btn.dataset.voice);
    if (!input) return;
    var rec = new SR();
    rec.lang = 'bn-BD';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    btn.classList.add('listening');
    rec.onresult = function (ev) {
      var finals = '', interim = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) finals += r[0].transcript; else interim += r[0].transcript;
      }
      input.value = (finals + interim).trim();
      if (finals.trim()) {
        if (btn.dataset.voiceScope === 'cat') {
          catSearchInput.value = finals.trim();
          catState.q = catSearchInput.value;
          catState.page = 1;
          catSearchClear.classList.toggle('ak-show', catState.q.length > 0);
          renderCategory();
        } else go('#/s/' + encodeURIComponent(finals.trim()));
      }
    };
    rec.onerror = function () { btn.classList.remove('listening'); showToast('ভয়েস শোনা যায়নি, আবার চেষ্টা করুন'); };
    rec.onend = function () { btn.classList.remove('listening'); };
    try { rec.start(); } catch (e) { btn.classList.remove('listening'); }
  }

  var ayahMap = {};
  DATA.problems.forEach(function (p) {
    p.refs.forEach(function (r) {
      r.verses.forEach(function (v) {
        var key = v.s + ':' + v.n;
        var a = ayahMap[key];
        if (!a) {
          a = ayahMap[key] = { key: key, s: v.s, n: v.n, sn: v.sn, ar: v.ar, bn: v.bn, words: v.words, translations: v.translations, problems: [] };
        }
        if (a.problems.indexOf(p.id) === -1) a.problems.push(p.id);
      });
    });
  });
  var surahMap = {};
  Object.keys(ayahMap).map(function (k) { return ayahMap[k]; })
    .sort(function (a, b) { return (a.s - b.s) || (a.n - b.n); })
    .forEach(function (a) {
      if (!surahMap[a.s]) surahMap[a.s] = { s: a.s, sn: a.sn, ayahs: [] };
      surahMap[a.s].ayahs.push(a);
    });

  /* ---------- DOM refs ---------- */
  var viewHome = $('#viewHome'),
      viewCategory = $('#viewCategory'), viewSearch = $('#viewSearch'),
      viewReader = $('#viewReader');
  var parentList = $('#parentList');
  var ayahGroups = $('#ayahGroups');
  var modalBackdrop = $('#modalBackdrop');
  var modalBox = $('#modalBox');
  var modalBody = $('#modalBody');
  var toastEl = $('#toast');
  var homeSearchInput = $('#homeSearchInput'), homeSearchClear = $('#homeSearchClear');
  var catSearchInput = $('#catSearchInput'), catSearchClear = $('#catSearchClear');
  var searchViewInput = $('#searchViewInput'), searchViewClear = $('#searchViewClear');

  /* ---------- theme ---------- */
  var THEME_KEY = 'quranic_timeline_v5_alarm';
  function getStoredTheme() {
    try {
      var saved = JSON.parse(localStorage.getItem(THEME_KEY) || '{}');
      var dark = saved && saved.settings && saved.settings.dark;
      return typeof dark === 'boolean' ? (dark ? 'dark' : 'light') : null;
    } catch (e) { return null; }
  }
  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }
  function syncThemeUI(t) {
    var icon = $('#themeIcon');
    if (icon) icon.textContent = t === 'dark' ? 'light_mode' : 'dark_mode';
    var btn = $('#themeBtn');
    if (btn) {
      btn.title = t === 'dark' ? 'হালকা থিম চালু করুন' : 'ডার্ক থিম চালু করুন';
      btn.setAttribute('aria-label', btn.title);
    }
    var meta = $('#metaTheme');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#111417' : '#ffffff');
  }
  function applyTheme(t, persist) {
    document.documentElement.setAttribute('data-theme', t);
    syncThemeUI(t);
    if (persist) {
      try {
        var saved = JSON.parse(localStorage.getItem(THEME_KEY) || '{}');
        saved.settings = saved.settings || {};
        saved.settings.dark = t === 'dark';
        localStorage.setItem(THEME_KEY, JSON.stringify(saved));
      } catch (e) {}
    }
  }
  syncThemeUI(currentTheme());
  function syncMainTheme() {
    var t = getStoredTheme() || ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light');
    applyTheme(t, false);
  }
  window.addEventListener('pageshow', syncMainTheme);
  window.addEventListener('storage', function (e) { if (e.key === THEME_KEY || e.key === null) syncMainTheme(); });
  var themeBtn = $('#themeBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      applyTheme(currentTheme() === 'dark' ? 'light' : 'dark', true);
    });
  }
  try {
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var onScheme = function (e) {
        if (getStoredTheme()) return;
        var t = e.matches ? 'dark' : 'light';
        applyTheme(t, false);
      };
      if (mq.addEventListener) mq.addEventListener('change', onScheme);
      else if (mq.addListener) mq.addListener(onScheme);
    }
  } catch (e) {}

  /* ---------- toast ---------- */
  var toastTimer = 0;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('ak-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('ak-show'); }, 2000);
  }

  /* ---------- verse tile ---------- */
  function verseLabel(v) {
    return 'সূরা ' + v.sn + ' ' + toBn(v.s) + ':' + toBn(v.n);
  }
  function verseTileHTML(v) {
    var label = verseLabel(v);
    return '<div class="verse-tile">' +
      '<div class="v-top">' +
        '<span class="ak-badge v-ref">' + esc(label) + '</span>' +
        '<button class="v-copy" type="button" data-copy="' + v.s + ':' + v.n + '" title="আয়াত ও অনুবাদ কপি করুন" aria-label="' + esc(label) + ' কপি করুন"><span class="ak-ms ak-ms-sm">content_copy</span></button>' +
      '</div>' +
      '<p class="v-ar ak-ar" lang="ar" dir="rtl">' + esc(v.ar) + '</p>' +
      '<p class="v-bn">' + esc(v.bn) + '</p>' +
    '</div>';
  }

  function renderParents() {
    parentList.innerHTML = DATA.parents.map(function (parent) {
      var subs = DATA.cats.filter(function (c) { return c.parent === parent.key; })
        .filter(function (c) { return DATA.problems.some(function (p) { return p.cat === c.key; }); });
      if (!subs.length) return '';
      var total = parentCounts[parent.key] || 0;
      var desc = subs.map(function (c) { return c.bn; }).join(', ');
      var shown = subs.slice(0, 6);
      var chips = shown.map(function (c) {
        var n = DATA.problems.filter(function (p) { return p.cat === c.key; }).length;
        return '<button type="button" class="topic-chip" data-href="#/c/' + c.key + '"><span class="topic-chip-lbl">' + esc(c.bn) + '</span><span class="topic-chip-n">' + toBn(n) + '</span></button>';
      }).join('');
      return '<div class="topic-card" data-parent="' + esc(parent.key) + '">' +
        '<div class="topic-card-h">' +
          '<span class="topic-card-title"><strong>' + esc(parent.bn) + '</strong><small>' + esc(desc) + '</small></span>' +
        '</div>' +
        '<div class="topic-card-topics">' + chips + '</div>' +
        '<div class="topic-card-foot"><small>' + toBn(subs.length) + 'টি মূল বিষয়</small><span class="topic-card-n">' + toBn(total) + 'টি</span></div>' +
      '</div>';
    }).join('');
  }

  parentList.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-href]');
    if (btn) go(btn.getAttribute('data-href'));
  });

  /* ---------- ayah index ---------- */
  function renderAyahIndex() {
    var surahs = Object.keys(surahMap).map(function (k) { return surahMap[k]; })
      .sort(function (a, b) { return a.s - b.s; });
    ayahGroups.innerHTML = surahs.map(function (s) {
      return '<div class="ayah-group">' +
        '<div class="ag-head"><span>সূরা ' + esc(s.sn) + '</span><span class="ag-n">' + toBn(s.ayahs.length) + 'টি আয়াত</span></div>' +
        '<div class="ag-pills">' + s.ayahs.map(function (a) {
          return '<button class="ayah-pill" type="button" data-key="' + a.key + '" title="' + esc(verseLabel(a)) + '" aria-label="' + esc(verseLabel(a)) + ' - ' + toBn(a.problems.length) + 'টি প্রশ্ন">' + toBn(a.n) + '<span class="ayah-pill-n">' + toBn(a.problems.length) + 'টি</span></button>';
        }).join('') + '</div>' +
      '</div>';
    }).join('');
  }

  /* ---------- problem cards ---------- */
  function citeHTML(p, text) {
    var html = '', cursor = 0;
    var pattern = /\((সূরা [^)]+)\)|\[([০-৯]+)\s*:\s*([০-৯]+)(?:\s*[-–]\s*([০-৯]+))?\]/g, match;
    while ((match = pattern.exec(text))) {
      html += esc(text.slice(cursor, match.index));
      if (match[1]) {
        html += '<span class="inline-citations">[';
        html += match[1].split('; ').map(function (label) {
          var index = p.refs.findIndex(function (ref) { return ref.label === label; });
          var short = label.replace(/^সূরা\s+.+?\s+(?=[০-৯]+\s*:)/, '');
          if (index < 0) return esc(short);
          return '<button type="button" class="inline-ref" data-ref="' + p.id + ':' + index +
            '" aria-label="' + esc(label) + ' পড়ুন">' + esc(short) + '</button>';
        }).join('; ');
        html += ']</span>';
      } else {
        var ss = match[2], from = +bnDigitsToEn(match[3]), upto = match[4] ? +bnDigitsToEn(match[4]) : from;
        var parts = [];
        for (var n = from; n <= upto && n - from < 20; n++) {
          var key = bnDigitsToEn(ss) + ':' + n;
          var idx = (p.refs || []).findIndex(function (ref) { return (ref.keys || []).indexOf(key) >= 0; });
          var shown = ss + ':' + String(n).replace(/[0-9]/g, function (d) { return '০১২৩৪৫৬৭৮৯'[+d]; });
          parts.push(idx < 0 ? esc(shown)
            : '<button type="button" class="inline-ref" data-ref="' + p.id + ':' + idx +
              '" aria-label="সূরা ' + esc(key) + ' পড়ুন">' + esc(shown) + '</button>');
        }
        html += parts.join('; ');
      }
      cursor = pattern.lastIndex;
    }
    return html + esc(text.slice(cursor));
  }

  function guidanceHTML(p) {
    return citeHTML(p, p.guidance || '').replace(
      'এই নীতির ব্যবহারিক প্রয়োগ হিসেবে:',
      '<br /><span class="application-label" title="আয়াতের নীতি থেকে পরিস্থিতিভিত্তিক পরামর্শ; হুবহু আয়াতের বক্তব্য নয়">ব্যবহারিক প্রয়োগ:</span>'
    );
  }

  function cardHTML(p) {
    var c = catMap[p.cat];
    var open = !!openSet[p.id];
    var verses = [];
    p.refs.forEach(function (r) { r.verses.forEach(function (v) { verses.push(v); }); });
    var detail = '' +
      '<div class="p-detail reader-host" id="pd-' + p.id + '"' + (open ? '' : ' hidden') + '>' +
        '<div class="p-detail-head">' +
          '<div class="p-detail-title"><span class="ak-ms">menu_book</span> সংশ্লিষ্ট আয়াত ও বাংলা অনুবাদ</div>' +

        '</div>' +
        '<div class="word-meaning" hidden></div><div class="reader-verses">' + verses.map(function (v) { return readerVerseHTML(v, { goQuran: true }); }).join('') + '</div>' +
        (p.notes ? '<div class="p-note"><span class="ak-ms">info</span><span><strong>দ্রষ্টব্য:</strong> ' + citeHTML(p, p.notes) + '</span></div>' : '') +
      '</div>';
    return '<article class="p-card' + (open ? ' open' : '') + '" id="problem-' + p.id + '" data-p="' + p.id + '" data-cat="' + p.cat + '">' +
      '<h3 class="p-title"><span class="ak-ms p-title-ic" aria-hidden="true">info</span><span class="p-title-txt">' + esc(p.topic) + '</span></h3>' +
      '<p class="p-summary">প্রশ্ন ' + toBn(p.id + 1) + '. ' + esc(p.summary) + '</p>' +
      (p.terms ? '<p class="p-terms"><strong>সহজ অর্থ:</strong> ' + esc(p.terms) + '</p>' : '') +
      '<div class="p-guide">' +
        '<div class="p-guide-head"><span class="ak-ms">lightbulb</span> কুরআনের শিক্ষা ও প্রয়োগ</div>' +
        '<p>' + guidanceHTML(p) + '</p>' +
      '</div>' +
      '<p class="p-refs-note">গভীর মনোযোগের সাথে এই আয়াতগুলো পড়ুন <span class="refs-note-br"></span>ও চিন্তা গবেষণা করুন:</p>' +
      '<div class="p-refs">' + p.refs.map(function (r, ri) {
        return '<button class="ref-pill" type="button" data-ref="' + p.id + ':' + ri + '" title="আয়াত ও অনুবাদ দেখুন">' + esc(r.label) + '</button>';
      }).join('') + '</div>' +
      detail +
    '</article>';
  }

  function toggleProblem(idx) {
    var card = askRoot.querySelector('.p-card[data-p="' + idx + '"]');
    if (!card) return;
    var btn = card.querySelector('.p-toggle');
    var det = card.querySelector('.p-detail');
    var willOpen = !openSet[idx];
    if (willOpen) openSet[idx] = true; else delete openSet[idx];
    card.classList.toggle('ak-open', willOpen);
    if (btn) {
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      var lbl = btn.querySelector('.tg-label');
      var txt = willOpen ? 'আয়াত ও অনুবাদ লুকান' : 'আয়াত ও অনুবাদ দেখুন';
      if (lbl) lbl.textContent = txt;
      btn.title = txt;
    }
    det.hidden = !willOpen;
  }

  /* ---------- paged card lists ---------- */
  var PAGE_SIZE = 25;

  function queryTokens(q) {
    return bnDigitsToEn(String(q || '').trim()).toLowerCase().split(/\s+/).filter(Boolean);
  }
  function matchesQuery(p, q) {
    var tokens = queryTokens(q);
    for (var i = 0; i < tokens.length; i++) {
      if (p._hay.indexOf(tokens[i]) === -1) return false;
    }
    return true;
  }

  function pageNumsHTML(current, total, extraClass) {
    var out = [], last = 0, pick = [], extra = extraClass ? ' ' + extraClass : '';
    for (var i = 1; i <= total; i++) {
      if (i === 1 || i === total || (i >= current - 2 && i <= current + 2)) pick.push(i);
    }
    pick.forEach(function (n) {
      if (last && n - last > 1) out.push('<span class="pg-gap">…</span>');
      out.push('<button type="button" class="pg-num' + extra + (n === current ? ' active' : '') + '" data-page="' + n + '"' +
        (n === current ? ' aria-current="page"' : '') + '>' + toBn(n) + '</button>');
      last = n;
    });
    return out.join('');
  }
  var askSurahP = {};
  function askWordPairs(flat) {
    var out = [];
    for (var i = 0; i + 1 < (flat || []).length; i += 2) out.push({ ar: flat[i], bn: flat[i + 1] });
    return out;
  }
  function askEnsureSurah(n) {
    if (!askSurahP[n]) {
      var base = (typeof Q_ASSET_PATH === 'string' ? Q_ASSET_PATH : 'quran/');
      var cacheKey = 'surah:' + n;
      askSurahP[n] = askCacheGet(cacheKey).then(function (cached) {
        if (cached && Object.keys(cached).length) {
          Object.keys(cached).forEach(function (k) { if (!DATA.ayahs[k] || !DATA.ayahs[k].ar) DATA.ayahs[k] = cached[k]; });
          return 'cached';
        }
        return Promise.all([
        fetch(base + n + '.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }),
        fetch(base + 'if' + n + '.json').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }),
        fetch(base + 'az' + n + '.json').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
      ]).then(function (x) {
        var d = x[0], ifS = x[1] || [], azS = x[2] || [], store = {};
        for (var a = 1; a <= d.x.length; a++) {
          var key = n + ':' + a;
          if (DATA.ayahs[key] && DATA.ayahs[key].ar) continue;
          DATA.ayahs[key] = store[key] = {
            s: n, n: a, sn: (DATA.surahNames || [])[n - 1] || '',
            ar: d.x[a - 1] || '', bn: d.t[a - 1] || '',
            words: askWordPairs(d.w[a - 1]),
            translations: { mk: d.t[a - 1] || '', if: ifS[a - 1] || '', az: azS[a - 1] || '' }
          };
        }
        askCachePut(cacheKey, store);
      }).catch(function () { delete askSurahP[n]; });
      });
    }
    return askSurahP[n];
  }
  function askRukuRange(ss, aa) {
    var meta = (DATA.marks || {})[ss] || {};
    var starts = meta.r || [], total = meta.v || 0, ri = -1;
    for (var i = 0; i < starts.length; i++) if (starts[i] <= aa) ri = i;
    if (ri < 0) return [aa, aa];
    return [starts[ri], starts[ri + 1] ? starts[ri + 1] - 1 : (total || aa)];
  }
  function askRenderContext(ss, aa) {
    var host0 = document.querySelector('[data-ctx-rows]');
    if (!host0) return;
    var range = askRukuRange(ss, aa);
    host0.innerHTML = '<p class="ak-hint">আয়াতের প্রসঙ্গ আনা হচ্ছে…</p>';
    askEnsureSurah(ss).then(function () {
      var host = document.querySelector('[data-ctx-rows]');
      if (!host) return;
      var out = [];
      for (var n = range[0]; n <= range[1]; n++) {
        var v = DATA.ayahs[ss + ':' + n];
        if (!v || !v.ar) continue;
        var cardHtml = readerVerseHTML(v, { goQuran: true });
        if (n === aa) {
          var badge = '<span class="ak-badge">' + toBn(ss) + ':' + toBn(n) + '</span>';
          cardHtml = cardHtml.replace(badge, badge + '<span class="ctx-now">এই আয়াত</span>');
        }
        out.push('<div class="ctx-ayah' + (n === aa ? ' cur' : '') + '">' + cardHtml + '</div>');
      }
      host.innerHTML = out.join('') || '<p class="ak-hint">প্রসঙ্গ পাওয়া যায়নি।</p>';
    });
  }

  function renderPaged(stateObj, items, gridEl, pager) {
    var pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    stateObj.page = Math.max(1, Math.min(stateObj.page || 1, pageCount));
    var start = (stateObj.page - 1) * PAGE_SIZE;
    var slice = items.slice(start, start + PAGE_SIZE);
    gridEl.innerHTML = slice.map(cardHTML).join('');
    gridEl.hidden = items.length === 0;
    pager.empty.hidden = items.length !== 0;
    pager.nav.hidden = items.length <= PAGE_SIZE;
    pager.info.textContent = items.length
      ? toBn(start + 1) + '–' + toBn(Math.min(start + PAGE_SIZE, items.length)) + ' / ' + toBn(items.length) +
        ' · পৃষ্ঠা ' + toBn(stateObj.page) + ' / ' + toBn(pageCount)
      : '';
    pager.prev.disabled = stateObj.page <= 1;
    pager.next.disabled = stateObj.page >= pageCount;
    var pgNums = pager.nav.querySelector('.pg-nums');
    if (!pgNums) { pgNums = document.createElement('span'); pgNums.className = 'pg-nums'; pager.nav.appendChild(pgNums); }
    pgNums.innerHTML = pageNumsHTML(stateObj.page, pageCount);
    applyReaderPrefs();
  }

  /* ---------- views + routing ---------- */
  var VIEWS = { home: viewHome, category: viewCategory, search: viewSearch, reader: viewReader };
  var currentView = 'home';
  var pendingJump = null;
  var ayahReturn = null;
  var ayahJumpKeep = false;
  var catState = { key: null, q: '', page: 1 };
  var searchState = { q: '', page: 1, tab: 'q', qres: [], vres: [], arts: [] };

  var catPager = {
    nav: $('#catPagination'), info: $('#catPageInfo'),
    prev: $('#catPrevPage'), next: $('#catNextPage'), empty: $('#catEmptyState')
  };
  var searchPager = {
    nav: $('#searchPagination'), info: $('#searchPageInfo'),
    prev: $('#searchPrevPage'), next: $('#searchNextPage'), empty: $('#searchEmptyState')
  };

  function showView(name) {
    currentView = name;
    Object.keys(VIEWS).forEach(function (k) { VIEWS[k].hidden = k !== name; });
    setActiveNav(name === 'home' ? 'home' : 'categories');
  }

  function go(hash) {
    if (askCurHash() === hash) route();
    else location.hash = askHash(hash);
  }

  function catItems() {
    return DATA.problems.filter(function (p) { return p.cat === catState.key; });
  }

  function semanticFilter(items, q) {
    if (!q || !q.trim()) return items;
    var qtoks = Array.from(new Set(contentTokens(q)));
    if (!qtoks.length) return items;
    var need = qtoks.length > 2 ? 2 : 1;
    return items.map(function (p) { return { p: p, sc: scoreDoc(p, qtoks) }; })
      .filter(function (x) { return x.sc.s > 0 && x.sc.m >= need; })
      .sort(function (a, b) { var d = (b.sc.s * b.sc.m) - (a.sc.s * a.sc.m); return d || (a.p.id - b.p.id); })
      .map(function (x) { return x.p; });
  }

  function renderCategory() {
    var c = catMap[catState.key];
    if (!c) return;
    var parent = parentMap[c.parent];
    $('#catCrumb').innerHTML = '<a href="#/ask">হোম</a><span class="breadcrumb-sep">/</span>' +
      '<a href="#/ask/p/' + esc(parent.key) + '">' + esc(parent.bn) + '</a><span class="breadcrumb-sep">/</span><span aria-current="page">' + esc(c.bn) + '</span>';
    $('#catIcon').textContent = c.icon;
    $('#catTitle').textContent = c.bn;
    var all = catItems();
    var filtered = semanticFilter(all, catState.q);
    $('#catMeta').textContent = toBn(all.length) + 'টি প্রশ্ন' +
      (catState.q.trim() ? ' · খোঁজা হচ্ছে: “' + catState.q.trim() + '”' : '');
    $('#catResultInfo').innerHTML = '<strong>' + toBn(filtered.length) + 'টি</strong> প্রশ্ন দেখানো হচ্ছে';
    renderPaged(catState, filtered, $('#catList'), catPager);
  }

  function setEmptyText(t) { var h = $('#searchEmptyState h3'); if (h) h.textContent = t; }
  function articleCardHTML(a) {
    var c = catMap[a.cat], par = parentMap[c.parent];
    var snip = a.best.guidance.replace(/\([^)]*\)/g, '').trim();
    if (snip.length > 150) snip = snip.slice(0, 150) + '…';
    var rows = a.items.map(function (p) {
      return '<button type="button" class="art-q-row" data-jump="' + p.id + '"><span class="ak-ms ak-ms-sm">arrow_forward</span><span>' + esc(p.summary) + '</span></button>';
    }).join('');
    return '<article class="art-card"><div class="art-card-top"><span class="lib-thumb"><span class="ak-ms">' + c.icon + '</span></span>' +
      '<div class="lib-txt"><strong>' + esc(a.topic) + '</strong><small>' + esc(par.bn) + ' / ' + esc(c.bn) + ' · ' + toBn(a.items.length) + 'টি প্রশ্ন</small></div></div>' +
      '<p class="art-snip">' + esc(snip) + '</p>' +
      '<button type="button" class="ak-mini-btn" data-art-toggle aria-expanded="false">প্রশ্নগুলো দেখুন</button>' +
      '<div class="art-questions" hidden>' + rows + '</div></article>';
  }
  function renderSearch() {
    var q = searchState.q;
    var hasQ = q.trim().length > 0;
    $('#searchLanding').hidden = hasQ;
    $('#searchResults').hidden = !hasQ;
    $$('.search-tabs .ak-chip').forEach(function (chip) {
      var on = chip.dataset.stab === searchState.tab;
      chip.classList.toggle('ak-active', on);
      chip.setAttribute('aria-selected', String(on));
    });
    if (!hasQ) {
      $('#searchMeta').textContent = 'কিছু লিখুন, বলুন বা নিচের বিষয় থেকে বাছুন';
      renderSearchLanding();
      searchPager.nav.hidden = true;
      searchPager.empty.hidden = true;
      var lm0 = $('#searchLoadMoreWrap'); if (lm0) lm0.hidden = true;
      return;
    }
    var qres = semanticSearch(q);
    var vres = semanticVerses(q);
    var arts = articleGroups(qres);
    searchState.qres = qres; searchState.vres = vres; searchState.arts = arts;
    $('#tabCountQ').textContent = toBn(qres.length);
    $('#tabCountA').textContent = toBn(arts.length);
    $('#tabCountV').textContent = toBn(vres.length);
    $('#searchMeta').textContent = '“' + q.trim() + '” - ' + toBn(qres.length) + 'টি প্রশ্ন · ' + toBn(vres.length) + 'টি আয়াত মিলেছে';
    var tab = searchState.tab;
    $('#searchList').hidden = tab !== 'q';
    $('#articleList').hidden = tab !== 'a';
    $('#verseList').hidden = tab !== 'v';
    searchPager.nav.hidden = true;
    var loadMoreWrap = $('#searchLoadMoreWrap');
    if (tab === 'q') {
      setEmptyText('কোনো প্রশ্ন পাওয়া যায়নি');
      var pageCountQ = Math.max(1, Math.ceil(qres.length / PAGE_SIZE));
      searchState.page = Math.max(1, Math.min(searchState.page || 1, pageCountQ));
      var loadedQ = Math.min(qres.length, searchState.page * PAGE_SIZE);
      $('#searchList').innerHTML = qres.slice(0, loadedQ).map(cardHTML).join('');
      $('#searchList').hidden = qres.length === 0;
      searchPager.empty.hidden = qres.length !== 0;
      if (loadMoreWrap) loadMoreWrap.hidden = !(qres.length > loadedQ);
      applyReaderPrefs();
    } else if (tab === 'a') {
      if (loadMoreWrap) loadMoreWrap.hidden = true;
      $('#articleList').innerHTML = arts.map(articleCardHTML).join('');
      searchPager.empty.hidden = arts.length !== 0;
      setEmptyText('কোনো ক্যাটাগরি পাওয়া যায়নি');
    } else {
      if (loadMoreWrap) loadMoreWrap.hidden = true;
      $('#verseList').innerHTML = vres.map(readerVerseHTML).join('');
      searchPager.empty.hidden = vres.length !== 0;
      setEmptyText('কোনো আয়াত পাওয়া যায়নি');
      applyReaderPrefs();
    }
  }

  function showCategory(key) {
    var jumpId = pendingJump;
    pendingJump = null;
    var freshEntry = currentView !== 'category';
    if (catState.key !== key || (freshEntry && jumpId == null)) {
      catState = { key: key, q: '', page: 1 };
      catSearchInput.value = '';
      catSearchClear.classList.remove('ak-show');
    }
    showView('category');
    if (jumpId != null && DATA.problems[jumpId] && DATA.problems[jumpId].cat === key) {
      catState.q = '';
      catSearchInput.value = '';
      catSearchClear.classList.remove('ak-show');
      var idx = catItems().findIndex(function (p) { return p.id === jumpId; });
      if (idx >= 0) catState.page = Math.floor(idx / PAGE_SIZE) + 1;
      renderCategory();
      var card = document.getElementById('problem-' + jumpId);
      if (card) {
        var btn = card.querySelector('.p-toggle');
        if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) {} }
        card.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
      }
      return;
    }
    renderCategory();
    window.scrollTo(0, 0);
  }

  function renderReaderPage(key) {
    var v = DATA.ayahs[key]; if (!v) return;
    $('#readerCrumb').innerHTML = '<a href="#/">হোম</a><span class="breadcrumb-sep">/</span><span>কুরআন রিডার</span>';
    $('#readerTitle').textContent = verseLabel(v);
    $('#readerMeta').textContent = v.sn + ' · ' + toBn(v.n) + ' নম্বর আয়াত';
    $('#readerList').innerHTML = readerVerseHTML(v);
    showView('reader');
    applyReaderPrefs();
    window.scrollTo(0, 0);
  }

  function showSearch(q) {
    if (searchState.q !== q) { searchState.q = q; searchState.page = 1; searchState.tab = 'q'; }
    hideSuggests();
    if (q.trim()) pushHist(q);
    homeSearchInput.value = '';
    searchViewInput.value = q;
    homeSearchClear.classList.remove('ak-show');
    searchViewClear.classList.toggle('ak-show', q.length > 0);
    showView('search');
    renderSearch();
    window.scrollTo(0, 0);
  }

  function route() {
    var h = askCurHash();
    var m;
    askApplySharedPrefs();
    var need = [];
    var needAyahs = false;
    if ((m = h.match(/^#\/q\/(\d+)\/(\d+)$/))) {
      var vk = (+m[1]) + ':' + (+m[2]);
      if (!DATA.ayahs[vk] || !DATA.ayahs[vk].ar) needAyahs = true;
    } else if ((m = h.match(/^#\/c\/([\w-]+)$/))) {
      var shownCat = DATA.problems.filter(function (p) { return p.cat === m[1]; }).slice(0, 12);
      shownCat.forEach(function (p) { if (!p.guidance) need.push(askChunkOf(p.id)); });
      shownCat.forEach(function (p) { (p.refs || []).forEach(function (r) { (r.keys || []).forEach(function (k) { if (!DATA.ayahs[k] || !DATA.ayahs[k].ar) needAyahs = true; }); }); });
    } else if (h === '#/search' || /^#\/s\//.test(h)) {
      /* search cards render verse text and translations, which only come with ask-ayahs.json */
      if (!ayahsReady() && !askAyahsFailed) needAyahs = true;
    }
    var pend = need.filter(function (i) { return !askChunkDone[i]; });
    if (needAyahs || pend.length) {
      askPriority++;
      var jobs = [needAyahs ? askLoadAyahs() : Promise.resolve()].concat(pend.map(function (i) { return askLoadChunk(i, true); }));
      var done = Promise.all(jobs).then(function () { askPriority = Math.max(0, askPriority - 1); });
      if (needAyahs) {
        // the reader cannot show a partial verse: wait with the centered loader
        askCenterShow();
        done.then(function () { askCenterHide(); route(); });
        return;
      }
    }
    askCenterHide();
    if ((m = h.match(/^#\/p\/([\w-]+)$/)) && parentMap[m[1]]) {
      showView('home');
      setHomeTab('categories');
      var parentCard = parentList.querySelector('[data-parent="' + m[1] + '"]');
      if (parentCard) requestAnimationFrame(function () { parentCard.scrollIntoView({ block: 'start' }); });
      return;
    }
    if (/^#\/p\//.test(h)) {
      history.replaceState(null, '', askHash('#/'));
      showView('home');
      window.scrollTo(0, 0);
      return;
    }
    if ((m = h.match(/^#\/c\/([\w-]+)$/)) && catMap[m[1]]) {
      showCategory(m[1]);
      return;
    }
    if ((m = h.match(/^#\/q\/(\d+)\/(\d+)$/))) {
      var vk = (+m[1]) + ':' + (+m[2]);
      if (DATA.ayahs[vk]) { renderReaderPage(vk); return; }
    }
    if (h === '#/search') { showSearch(''); return; }
    if ((m = h.match(/^#\/s\/(.+)$/))) {
      var q = '';
      try { q = decodeURIComponent(m[1]); } catch (e) { q = m[1]; }
      showSearch(q);
      return;
    }
    showView('home');
    if (ayahReturn) {
      var ry = ayahReturn.scrollY;
      ayahReturn = null;
      requestAnimationFrame(function () { window.scrollTo(0, ry); });
    } else {
      window.scrollTo(0, 0);
    }
  }
  

  /* ---------- modal / reader (mirror of the Husban reader card) ---------- */
  var lastFocus = null;
  var lastModalVerses = null;
  var FP_AR = [24, 28, 32, 36, 40, 48, 56, 64];
  var FP_BN = [14, 15, 16, 17, 18, 20, 22, 24];
  var FP_FONTS = [
    { id: 'hafs', css: "'KFGQPC Hafs'", style: 'উসমানী', name: 'KFGQPC Hafs' },
    { id: 'mequran', css: "'Me Quran'", style: 'উসমানী', name: 'Me-Quran' },
    { id: 'noorehuda', css: "'Noorehuda'", style: 'ইন্দোপাক', name: 'Noorehuda' }
  ];
  var readerPrefs = { words: true, translation: true, translations: ['if'], arSize: 32, bnSize: 15, arFont: 'hafs', pron: false };
  var READER_KEY = 'husban-life-reader-settings';
  var READER_TRS = [
    { key: 'if', label: 'ইসলামিক ফাউন্ডেশন (চলিত)' },
    { key: 'az', label: 'কুরআনান আজাবান' },
    { key: 'mk', label: 'মুহিউদ্দীন খান' }
  ];
  var QURAN_APP_KEY = 'quranic_timeline_v5_alarm';
  function quranAppState() {
    try { return JSON.parse(localStorage.getItem(QURAN_APP_KEY) || 'null'); } catch (e) { return null; }
  }

  function askApplySharedPrefs() {
    var st = quranAppState() || {}, cfg = st.settings || {}, q = st.q || {};
    readerPrefs.words = q.wbw !== false;
    readerPrefs.translation = q.tr !== false;
    if (Array.isArray(q.trs) && q.trs.length) readerPrefs.translations = q.trs.slice();
    if (cfg.arSize) readerPrefs.arSize = cfg.arSize;
    if (cfg.bnSize) readerPrefs.bnSize = cfg.bnSize;
    if (cfg.arFont) readerPrefs.arFont = cfg.arFont;
    readerPrefs.pron = !!cfg.pron;
  }
  function askSyncQuranApp() {
    var st = quranAppState() || {};
    st.settings = st.settings || {};
    st.q = st.q || {};
    st.settings.arSize = readerPrefs.arSize;
    st.settings.bnSize = readerPrefs.bnSize;
    st.settings.arFont = readerPrefs.arFont;
    st.settings.pron = !!readerPrefs.pron;
    st.q.wbw = !!readerPrefs.words;
    st.q.tr = !!readerPrefs.translation;
    st.q.trs = (readerPrefs.translations || []).slice();
    try { localStorage.setItem(QURAN_APP_KEY, JSON.stringify(st)); } catch (e) {}
  }
  askApplySharedPrefs();
  try {
    var savedReader = JSON.parse(localStorage.getItem(READER_KEY) || 'null');
    if (savedReader) {
      readerPrefs.words = savedReader.words !== false;
      readerPrefs.translation = savedReader.translation !== false;
      var validTrs = (Array.isArray(savedReader.translations) ? savedReader.translations : []).filter(function (key) {
        return READER_TRS.some(function (tr) { return tr.key === key; });
      });
      if (validTrs.length) readerPrefs.translations = validTrs;
      function snap(arr, v) { return arr.reduce(function (a, b) { return Math.abs(b - v) < Math.abs(a - v) ? b : a; }); }
      if (FP_AR.indexOf(savedReader.arSize) !== -1) readerPrefs.arSize = savedReader.arSize;
      else if (Number.isFinite(Number(savedReader.size))) readerPrefs.arSize = snap(FP_AR, Number(savedReader.size) * 32);
      if (FP_BN.indexOf(savedReader.bnSize) !== -1) readerPrefs.bnSize = savedReader.bnSize;
      else if (Number.isFinite(Number(savedReader.size))) readerPrefs.bnSize = snap(FP_BN, Number(savedReader.size) * 15);
      if (FP_FONTS.some(function (f) { return f.id === savedReader.arFont; })) readerPrefs.arFont = savedReader.arFont;
      readerPrefs.pron = !!savedReader.pron;
    }
  } catch (e) {}
  askApplySharedPrefs();

  /* collections + notes (local storage, same shape as the app) */
  var LS_COLS = 'husban-life-collections', LS_NOTES = 'husban-life-notes';
  function loadLS(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function saveLS(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
  var colState = loadLS(LS_COLS, { cols: [] });
  if (!Array.isArray(colState.cols)) colState = { cols: [] };
  var notesState = loadLS(LS_NOTES, {});
  function qCmpKey(a, b) { var x = a.split(':').map(Number), y = b.split(':').map(Number); return x[0] - y[0] || x[1] - y[1]; }
  function inAnyCol(k) { return colState.cols.some(function (c) { return c.v.indexOf(k) !== -1; }); }
  function noteOf(k) { var n = notesState[k]; return n && n.t ? n.t : ''; }
  function syncVerseBtns(key) {
    var on = inAnyCol(key), hasNote = !!noteOf(key);
    $$('[data-act="bookmark"][data-verse="' + key + '"]').forEach(function (b) {
      b.classList.toggle('on', on);
      var ic = b.querySelector('.ak-ms'); if (ic) ic.textContent = on ? 'bookmark_added' : 'bookmark';
      b.setAttribute('aria-label', on ? 'সংগ্রহ থেকে সরান' : 'সংগ্রহে রাখুন');
    });
    $$('[data-act="note"][data-verse="' + key + '"]').forEach(function (b) { b.classList.toggle('on', hasNote); });
  }
  window.__readerPrefs = readerPrefs;
  var memState = loadLS('husban-life-mem', { v: [] });
  if (typeof state !== 'undefined') state.qm.v = memState.v;
  if (!Array.isArray(memState.v)) memState = { v: [] };
  function memGet(n, a) { return memState.v.find(function (x) { return x.n === n && x.a === a; }) || null; }
  function refreshMem(key) {
    var parts = key.split(':').map(Number);
    var rec = memGet(parts[0], parts[1]);
    $$('.q-ayah[data-verse="' + key + '"]').forEach(function (el) {
      el.classList.toggle('ak-q-mem', !!rec && rec.t === 'full');
      el.classList.toggle('ak-q-memp', !!rec && rec.t !== 'full');
    });
    $$('[data-act="mem"][data-verse="' + key + '"]').forEach(function (b) {
      b.classList.toggle('on', !!rec);
      var ic = b.querySelector('.ak-ms'); if (ic) ic.textContent = 'psychology';
    });
  }
  function setMemFull(key) {
    var parts = key.split(':').map(Number);
    var rec = { n: parts[0], a: parts[1], t: 'full', r: [], txt: '', at: Date.now() };
    var i = memState.v.findIndex(function (x) { return x.n === parts[0] && x.a === parts[1]; });
    if (i >= 0) memState.v[i] = rec; else memState.v.push(rec);
    memState.v.sort(function (x, y) { return x.n - y.n || x.a - y.a; });
    saveLS('husban-life-mem', memState); state.qm.v = memState.v;
    refreshMem(key);
  }
  function delMem(key) {
    var parts = key.split(':').map(Number);
    memState.v = memState.v.filter(function (x) { return !(x.n === parts[0] && x.a === parts[1]); });
    saveLS('husban-life-mem', memState); state.qm.v = memState.v;
    refreshMem(key);
  }
  function setMemPart(key, ranges, txt) {
    var parts = key.split(':').map(Number);
    var rec = { n: parts[0], a: parts[1], t: 'part', r: ranges || [], txt: ranges && ranges.length ? '' : (txt || '').slice(0, 400), at: Date.now() };
    var i = memState.v.findIndex(function (x) { return x.n === parts[0] && x.a === parts[1]; });
    if (i >= 0) memState.v[i] = rec; else memState.v.push(rec);
    memState.v.sort(function (x, y) { return x.n - y.n || x.a - y.a; });
    saveLS('husban-life-mem', memState); state.qm.v = memState.v;
    refreshMem(key);
  }
  var memSelTimer = 0, memSelState = null;
  function hideMemSel() { var m = document.getElementById('qMemSel'); if (m) m.remove(); memSelState = null; }
  function showMemSel(rect, hasWords) {
    var keep = memSelState;
    var old = document.getElementById('qMemSel'); if (old) old.remove(); memSelState = keep;
    var m = document.createElement('div'); m.id = 'qMemSel'; m.setAttribute('role', 'menu');
    var saveBtn = hasWords
      ? '<button type="button" class="ak-qmem-save" data-memsel-save><span class="ak-ms">check_circle</span><span>নির্বাচিত অংশ মুখস্থ করুন</span></button>'
      : '<button type="button" class="ak-qmem-save" data-memsel-note><span class="ak-ms">edit_note</span><span>নোটে সংরক্ষণ করুন</span></button>';
    m.innerHTML = saveBtn +
      (hasWords ? '<button type="button" data-memsel-full><span class="ak-ms">done_all</span><span>পুরো আয়াত</span></button>' : '') +
      '<button type="button" class="ak-qmem-x" data-memsel-x aria-label="বন্ধ"><span class="ak-ms">close</span></button>';
    askRoot.appendChild(m);
    var w = m.offsetWidth, h = m.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    var top = rect.top - h - 10; if (top < 64) top = Math.min(rect.bottom + 10, vh - h - 8);
    var left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, vw - w - 8));
    m.style.top = Math.round(top) + 'px'; m.style.left = Math.round(left) + 'px';
  }
  function checkMemSel() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hideMemSel(); return; }
    var txt = sel.toString().trim(); if (!txt) { hideMemSel(); return; }
    var r0 = sel.getRangeAt(0);
    var el = r0.commonAncestorContainer; if (el && el.nodeType !== 1) el = el.parentElement;
    var ay = el && el.closest ? el.closest('.ak-q-ayah') : null; if (!ay) { hideMemSel(); return; }
    var key = ay.dataset.verse; if (!key) { hideMemSel(); return; }
    var hits = [];
    ay.querySelectorAll('.ak-q-words .ak-q-w').forEach(function (wd, i) { try { if (r0.intersectsNode(wd)) hits.push(i); } catch (e) {} });
    var ranges = hits.reduce(function (acc, i) { var last = acc[acc.length - 1]; if (last && i === last[1] + 1) last[1] = i; else acc.push([i, i]); return acc; }, []);
    memSelState = { key: key, r: ranges, txt: txt.slice(0, 400), note: txt.slice(0, 2000) };
    showMemSel(r0.getBoundingClientRect(), ranges.length > 0);
  }
  document.addEventListener('selectionchange', function () { clearTimeout(memSelTimer); memSelTimer = setTimeout(checkMemSel, 160); });
  document.addEventListener('mousedown', function (e) { if (e.target.closest && e.target.closest('#qMemSel')) e.preventDefault(); });
  function closeMemMenu() { var m = document.getElementById('qMemMenu'); if (m) m.remove(); }
  function openMemMenu(btn) {
    if (document.getElementById('qMemMenu')) { closeMemMenu(); return; }
    var key = btn.dataset.verse;
    var parts = key.split(':').map(Number);
    var rec = memGet(parts[0], parts[1]);
    var h = '';
    if (!rec || rec.t !== 'full') h += '<button type="button" data-mem-full="' + key + '"><span class="ak-ms" aria-hidden="true">check_circle</span><span>পুরো আয়াত মুখস্থ হিসেবে সংরক্ষণ করুন</span></button>';
    if (!rec) h += '<p class="ak-qmem-hint">আয়াতের কোনো অংশ সিলেক্ট করলে সেই অংশ আলাদাভাবেও মুখস্থ করা যাবে।</p>';
    if (rec) h += '<button type="button" class="ak-qmem-danger" data-mem-del="' + key + '"><span class="ak-ms" aria-hidden="true">delete</span><span>মুখস্থতা সরিয়ে দিন</span></button>';
    var rk = btn.getBoundingClientRect(), w = 264;
    var m = document.createElement('div');
    m.id = 'qMemMenu'; m.setAttribute('role', 'menu');
    m.style.cssText = 'top:' + Math.round(rk.bottom + 8) + 'px;left:' + Math.max(8, Math.min(rk.right - w, window.innerWidth - w - 8)) + 'px;width:' + w + 'px';
    m.innerHTML = h;
    askRoot.appendChild(m);
    if (rk.bottom + 8 + m.offsetHeight > window.innerHeight - 8) {
      m.style.top = Math.max(8, rk.top - m.offsetHeight - 8) + 'px';
      m.style.transformOrigin = 'bottom right';
    }
  }
  function verseText(v) {
    var trs = readerPrefs.translations.map(function (k) {
      var meta = READER_TRS.find(function (t) { return t.key === k; });
      var t = v.translations[k];
      return t ? t + '\n- ' + meta.label : '';
    }).filter(Boolean);
    return v.ar + '\n\n' + (trs.length ? trs.join('\n\n') : v.translations.mk) + '\n\n' + verseLabel(v);
  }
  function shareVerse(v) {
    var text = verseText(v);
    if (navigator.share) { navigator.share({ text: text }).catch(function () {}); return; }
    copyText(text).then(function (ok) { showToast(ok ? 'আয়াতটি কপি হয়েছে' : 'কপি করা যায়নি, ম্যানুয়ালি কপি করুন'); });
  }
  function qMarksHTML(v) {
    var meta = DATA.marks[String(v.s)] || { r: [], j: [], s: [], v: 0 };
    var out = '';
    var jz = (meta.j || []).filter(function (x) { return x[0] === v.n; })[0];
    if (jz) out += '<div class="ak-q-mark ak-q-juz"><span class="ak-ms ak-ms-sm">menu_book</span>পারা ' + toBn(jz[1]) + '</div>';
    var ri = (meta.r || []).indexOf(v.n);
    if (ri >= 0) {
      var end = (meta.r[ri + 1] || meta.v + 1) - 1;
      out += '<div class="ak-q-mark"><span class="ak-q-ain" lang="ar">ع</span>রুকু ' + toBn(ri + 1) +
        '<small>আয়াত ' + toBn(v.n) + ' থেকে ' + toBn(end) + '</small>' +
        '<button type="button" class="ak-q-mark-qz" data-quiz="' + v.s + ':' + ri + '"><span class="ak-ms ak-ms-sm">quiz</span><span>কুইজ</span></button></div>';
    }
    return out;
  }
  function noteBoxHTML(key) {
    return '<div class="ak-q-note-h"><label class="ak-q-note-l"><span class="ak-ms ak-ms-sm">edit_note</span>আমার নোট</label><span class="ak-note-tools"><button type="button" class="ak-note-mic" data-note-expand aria-label="বড় করে লিখুন"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button><button type="button" class="ak-note-mic" data-note-mic aria-label="ভয়েসে লিখুন"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button></span></div><textarea rows="2" maxlength="2000" placeholder="এই আয়াত নিয়ে আপনার ভাবনা লিখুন">' + esc(noteOf(key)) + '</textarea>';
  }
  function appendNote(key, text) {
    var cur = noteOf(key);
    var val = ((cur.trim() ? cur.replace(/\s+$/, '') + '\n\n' : '') + text).slice(0, 2000);
    notesState[key] = { t: val, ts: Date.now() };
    saveLS(LS_NOTES, notesState);
    $$('.ak-q-ayah[data-verse="' + key + '"] .ak-q-note textarea').forEach(function (t) { t.value = val; noteFit(t); });
    syncVerseBtns(key);
  }
  var noteRec = null;
  // the note in a bottom sheet: a roomy place to write or dictate
  function openNoteSheet(key) {
    var old = document.getElementById('akNoteSheet'); if (old) old.remove();
    var d = document.createElement('dialog'); d.id = 'akNoteSheet'; d.dataset.verse = key;
    var v = DATA.ayahs[key];
    d.innerHTML = '<div class="ak-ns-head"><span class="ak-ns-handle"></span><div class="ak-ns-row"><strong class="ak-ns-title"><span class="ak-ms">edit_note</span>আমার নোট · ' + esc(v ? verseLabel(v) : key) + '</strong>' +
      '<button type="button" class="ak-note-mic" data-note-mic aria-label="ভয়েসে লিখুন"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>' +
      '<button type="button" class="ak-note-mic" data-note-sheet-close aria-label="বন্ধ"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></div>' +
      '<textarea maxlength="2000" placeholder="এই আয়াত নিয়ে আপনার ভাবনা লিখুন">' + esc(noteOf(key)) + '</textarea>';
    d.addEventListener('click', function (e) { if (e.target === d || e.target.closest('[data-note-sheet-close]')) d.close(); });
    d.addEventListener('close', function () {
      if (noteRec) { try { noteRec.stop(); } catch (e) {} }
      var val = noteOf(key);
      $$('.ak-q-ayah[data-verse="' + key + '"] .ak-q-note textarea').forEach(function (t) { t.value = val; noteFit(t); });
      d.remove();
    });
    askRoot.appendChild(d); d.showModal();
    var t = d.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  }
  function setNoteMic(btn, on) {
    btn.classList.toggle('on', on);
    btn.innerHTML = (on ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>' : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>') + '';
    btn.setAttribute('aria-label', on ? 'থামান' : 'ভয়েসে লিখুন');
  }
  // dictate into the note: speech is added after what is already written
  function noteVoice(btn) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast('এই ব্রাউজারে ভয়েস লেখা চলে না। কিবোর্ডের মাইক ব্যবহার করুন।'); return; }
    if (noteRec) { try { noteRec.stop(); } catch (e) {} return; }
    var box = btn.closest('.ak-q-note, #akNoteSheet'), t = box && box.querySelector('textarea'); if (!t) return;
    var base = t.value, sep = base && !/\s$/.test(base) ? ' ' : '';
    var r = noteRec = new SR(); r.lang = 'bn-BD'; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    r.onstart = function () { setNoteMic(btn, true); };
    r.onresult = function (e) {
      var x = ''; for (var i = 0; i < e.results.length; i++) x += e.results[i][0].transcript;
      t.value = (base + sep + x.trim()).slice(0, 2000);
      t.dispatchEvent(new Event('input', { bubbles: true }));
    };
    r.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') showToast('মাইক্রোফোনের অনুমতি দিন');
      else if (e.error === 'no-speech') showToast('কিছু শোনা যায়নি');
      else if (e.error === 'network') showToast('ভয়েস সার্ভিসে সংযোগ যায়নি');
    };
    r.onend = function () { if (noteRec === r) noteRec = null; setNoteMic(btn, false); };
    try { r.start(); } catch (e) { noteRec = null; }
  }
  function noteFit(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
  function readerVerseHTML(v, opts) {
    var key = v.s + ':' + v.n;
    var meta = DATA.marks[String(v.s)] || { r: [], j: [], s: [], v: 0 };
    var sj = (meta.s || []).indexOf(v.n) !== -1;
    var inCol = inAnyCol(key), hasNote = !!noteOf(key);
    var memRec = memGet(v.s, v.n);
    var words = (v.words || []).map(function (word, index) {
      var pr = (typeof prFor === 'function') ? prFor(word.ar, v.n) : '';
      return '<button type="button" class="ak-q-w" data-reader-word="' + key + ':' + index +
        '" aria-label="' + esc(word.ar + ' - ' + word.bn) + '"><span class="ak-q-w-ar" lang="ar" dir="rtl">' +
        esc(word.ar) + '</span>' + (pr ? '<span class="ak-q-w-pr" data-notr>' + esc(pr) + '</span>' : '') +
        '<span class="ak-q-w-bn" lang="bn" dir="ltr">' + esc(word.bn) + '</span></button>';
    }).join('');
    var number = String(v.n).replace(/\d/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; });
    var acts = '<span class="ak-q-acts">' +
      '<button type="button" class="ak-mini-btn ak-x-btn" data-act="copy" data-verse="' + key + '" aria-label="কপি"><span class="ak-ms">content_copy</span></button>' +
      '<button type="button" class="ak-mini-btn ak-x-btn" data-act="share" data-verse="' + key + '" aria-label="শেয়ার"><span class="ak-ms">share</span></button>' +
      '<button type="button" class="ak-mini-btn ak-x-btn q-bm' + (inCol ? ' on' : '') + '" data-act="bookmark" data-verse="' + key + '" aria-label="' + (inCol ? 'সংগ্রহ থেকে সরান' : 'সংগ্রহে রাখুন') + '"><span class="ak-ms">' + (inCol ? 'bookmark_added' : 'bookmark') + '</span></button>' +
      '<button type="button" class="ak-mini-btn ak-x-btn q-nb' + (hasNote ? ' on' : '') + '" data-act="note" data-verse="' + key + '" aria-label="নোট লিখুন"><span class="ak-ms">edit_note</span></button>' +
      '<button type="button" class="ak-mini-btn ak-x-btn q-mm' + (memRec ? ' on' : '') + '" data-act="mem" data-verse="' + key + '" aria-label="মুখস্থ হিসেবে সংরক্ষণ করুন"><span class="ak-ms ak-ms-sm">psychology</span></button></span>';
    var tadHtml = '';
    try { tadHtml = (typeof qStudy !== 'undefined' && qStudy.button) ? (qStudy.button(v.s, v.n) || '') : ''; } catch (e) { tadHtml = ''; }
    var goBtn = (opts && opts.goQuran) ? '<button type="button" class="ak-q-td-btn ak-q-go" data-act="go" data-verse="' + key + '" aria-label="কুরআন অ্যাপে এই আয়াত খুলুন" title="কুরআন অ্যাপে এই আয়াত খুলুন"><span class="ak-ms ak-ms-sm">menu_book</span></button>' : '';
    var bottomActs = (tadHtml || goBtn) ? '<div class="q-bottom-acts">' + tadHtml + goBtn + '</div>' : '';
    return qMarksHTML(v) + '<article class="q-ayah' + (memRec ? (memRec.t === 'full' ? ' q-mem' : ' q-memp') : '') + '" data-verse="' + key + '">' +
      '<div class="ak-q-ayah-top"><span class="ak-badge">' + toBn(v.s) + ':' + toBn(v.n) + '</span>' +
      (sj ? '<span class="ak-badge ak-q-sajda">সিজদার আয়াত</span>' : '') + acts + '</div>' +
      '<div class="ak-q-words" dir="rtl">' + words + '<span class="ak-q-end" lang="ar">' + number + '</span></div>' +
      '<p class="ak-q-plain" dir="rtl" lang="ar">' + esc(v.ar) + ' <span class="ak-q-end">' + number + '</span></p>' +
      '<div class="ak-q-trs">' + READER_TRS.filter(function (tr) { return readerPrefs.translations.indexOf(tr.key) !== -1; }).map(function (tr) {
        return '<div class="ak-q-tr1" data-tr="' + tr.key + '"><p class="ak-q-tr">' + esc((v.translations || {})[tr.key]) +
          '</p><small class="ak-q-trn">' + esc(tr.label) + '</small></div>';
      }).join('') + '</div>' + bottomActs +
      '<div class="ak-q-note">' + (hasNote ? noteBoxHTML(key) : '') + '</div></article>';
  }

  window.__readerVerseHTML = readerVerseHTML;
  function fontPanelHTML() {
    var s = readerPrefs;
    function chips(arr, cur, key) {
      return '<div class="ak-fp-chips">' + arr.map(function (v) {
        return '<button type="button" class="fp-chip' + (v === cur ? ' on' : '') + '" data-fp-set="' + key + ':' + v + '" aria-pressed="' + (v === cur) + '">' + toBn(v) + '</button>';
      }).join('') + '</div>';
    }
    var fontRows = FP_FONTS.map(function (f) {
      return '<button type="button" class="fp-font' + (f.id === s.arFont ? ' on' : '') + '" data-fp-set="arFont:' + f.id + '" role="radio" aria-checked="' + (f.id === s.arFont) + '"><span class="ak-fp-radio"><i></i></span><span class="ak-fp-fn"><b>' + esc(f.style) + '</b> <small data-notr>(' + esc(f.name) + ')</small></span><span class="ak-fp-fa" dir="rtl" lang="ar" style="font-family:' + f.css + ", 'KFGQPC Hafs', serif\">بِسْمِ ٱللَّهِ</span></button>";
    }).join('');
    var trRows = READER_TRS.map(function (t) {
      var on = s.translations.indexOf(t.key) !== -1;
      return '<button type="button" class="q-trsel' + (on ? ' on' : '') + '" data-fp-tr="' + t.key + '" role="switch" aria-checked="' + on + '"><span class="ak-q-trck"><span class="ak-ms ak-ms-sm">check</span></span><span class="ak-q-trnm">' + esc(t.label) + '</span></button>';
    }).join('');
    return '<div class="ak-fp-h">পাঠে যা দেখাবে</div><div class="ak-fp-chips">' +
      '<button type="button" class="ak-fp-chip wide' + (s.words ? ' on' : '') + '" data-fp-toggle="words" aria-pressed="' + !!s.words + '">শব্দে শব্দে</button>' +
      '<button type="button" class="ak-fp-chip wide' + (s.translation ? ' on' : '') + '" data-fp-toggle="translation" aria-pressed="' + !!s.translation + '">অনুবাদ</button></div>' +
      '<div class="ak-fp-h">অনুবাদ নির্বাচন</div><p class="ak-fp-note">এক বা একাধিক অনুবাদ বেছে নিন। অন্তত একটা চালু থাকবে।</p><div id="askTrBox">' + trRows + '</div>' +
      '<div class="ak-fp-h">বাংলা অনুবাদের মাপ</div>' + chips(FP_BN, s.bnSize, 'bnSize') +
      '<div class="ak-fp-h">আরবি লেখার মাপ</div>' + chips(FP_AR, s.arSize, 'arSize') +
      '<div class="ak-fp-prev"><small>নমুনা</small><div class="ak-fp-pa" dir="rtl" lang="ar" style="font-size:' + s.arSize + 'px">ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ</div><div class="ak-fp-pb" style="font-size:' + s.bnSize + 'px">সকল প্রশংসা আল্লাহর, যিনি জগতসমূহের প্রতিপালক।</div></div>' +
      '<div class="ak-fp-h">আরবি ফন্ট</div><p class="ak-fp-note">উসমানী: মাদানী মুসহাফের লেখাশৈলী।<br>ইন্দোপাক: উপমহাদেশে প্রচলিত লেখাশৈলী।</p><div class="ak-fp-fonts" role="radiogroup">' + fontRows + '</div>' +
      '<div class="ak-fp-h">বাংলায় আরবি উচ্চারণ</div><p class="ak-fp-note">কুরআন পাঠে প্রতিটি শব্দের নিচে বাংলা হরফে উচ্চারণ দেখায়। এটি নিয়ম মেনে তৈরি, তাই কঠিন শব্দে শিক্ষকের কাছে মিলিয়ে নিন।</p><div class="ak-fp-chips ak-fp-two">' +
      '<button type="button" class="ak-fp-chip wide' + (s.pron ? ' on' : '') + '" data-fp-pron="true" aria-pressed="' + !!s.pron + '">চালু</button>' +
      '<button type="button" class="ak-fp-chip wide' + (!s.pron ? ' on' : '') + '" data-fp-pron="false" aria-pressed="' + (!s.pron) + '">বন্ধ</button></div>';
  }
  function sheetHeaderHTML(eyebrow, title) {
    return '<div class="reader-header"><div class="sheet-handle" aria-hidden="true"></div><div class="modal-head">' +
      '<div><h2 class="modal-title" id="modalTitle">' + esc(title) + '</h2></div>' +
      '<button class="modal-close" type="button" aria-label="বন্ধ করুন" title="বন্ধ করুন"><span class="ak-ms">close</span></button></div></div>';
  }
  function openFontPanel() {
    openModal(sheetHeaderHTML('পাঠের সেটিংস', 'পাঠের সেটিংস') +
      '<div class="modal-body"><div id="askFontBody">' + fontPanelHTML() + '</div></div>');
  }
  window.askOpenFontPanel = openFontPanel;
  function openColModal(key) {
    var v = DATA.ayahs[key];
    if (!v) return;
    modalBody.dataset.colKey = key;
    var rows = colState.cols.map(function (c) {
      var on = c.v.indexOf(key) !== -1;
      return '<button type="button" class="q-pick-row' + (on ? ' on' : '') + '" data-col-toggle="' + c.id + '"><span class="ak-ms">' + (on ? 'check_circle' : 'radio_button_unchecked') + '</span><span class="ak-q-pick-t"><strong>' + esc(c.name) + '</strong><small>' + toBn(c.v.length) + 'টি আয়াত</small></span></button>';
    }).join('');
    openModal(sheetHeaderHTML('সংগ্রহে রাখুন', 'সংগ্রহে রাখুন') +
      '<div class="modal-body"><p class="ak-hint">' + esc(verseLabel(v)) + '</p>' +
      (colState.cols.length ? '<div class="ak-q-pick">' + rows + '</div>' : '<p class="ak-hint">এখনো কোনো সংগ্রহ নেই। নিচে একটা নাম দিয়ে প্রথম সংগ্রহ বানান।</p>') +
      '<form class="ak-q-new" id="colNewForm"><label class="ak-search-box"><span class="ak-ms ak-ms-sm">add</span><input type="text" id="askPickName" maxlength="60" placeholder="নতুন সংগ্রহের নাম"></label><button type="submit" class="ak-mini-btn">বানান</button></form></div>');
    modalBody.dataset.colKey = key;
  }
  function toggleNote(btn, key) {
    var host = btn.closest('.ak-q-ayah');
    var box = host ? host.querySelector('.ak-q-note') : null;
    if (!box) return;
    if (box.innerHTML && !noteOf(key)) { if (noteRec) { try { noteRec.stop(); } catch (e) {} } box.innerHTML = ''; return; }
    if (!box.innerHTML) box.innerHTML = noteBoxHTML(key);
    var t = box.querySelector('textarea');
    if (t) { noteFit(t); t.focus(); }
  }
  function handleAct(btn) {
    var key = btn.dataset.verse;
    var v = DATA.ayahs[key];
    if (!v) return;
    if (btn.dataset.act === 'copy') {
      copyText(verseText(v)).then(function (ok) { showToast(ok ? 'আয়াতটি কপি হয়েছে' : 'কপি করা যায়নি, ম্যানুয়ালি কপি করুন'); });
    } else if (btn.dataset.act === 'share') {
      shareVerse(v);
    } else if (btn.dataset.act === 'bookmark') {
      openColModal(key);
    } else if (btn.dataset.act === 'note') {
      toggleNote(btn, key);
    } else if (btn.dataset.act === 'mem') {
      openMemMenu(btn);
    } else if (btn.dataset.act === 'go') {
      var gp = key.split(':').map(Number);
      closeModal();
      go('#/q/' + gp[0] + '/' + gp[1]);
    }
  }
  function handleWord(btn) {
    var parts = btn.dataset.readerWord.split(':').map(Number);
    var source = DATA.ayahs[parts[0] + ':' + parts[1]];
    var word = source && source.words[parts[2]];
    if (!word) return;
    var host = btn.closest('.reader-host') || modalBox;
    $$('.ak-q-w.word-selected', host).forEach(function (el) { el.classList.remove('word-selected'); });
    btn.classList.add('word-selected');
    var bar = host.querySelector('.word-meaning');
    if (bar) { bar.textContent = word.ar + ' - ' + word.bn + ' · ' + verseLabel(source); bar.hidden = false; }
  }

  function applyReaderPrefs(rerender) {
    var root = document.documentElement.style;
    root.setProperty('--qfs', (readerPrefs.arSize / 32).toFixed(3));
    root.setProperty('--bnfs', (readerPrefs.bnSize / 15).toFixed(3));
    var f = FP_FONTS.find(function (x) { return x.id === readerPrefs.arFont; }) || FP_FONTS[0];
    root.setProperty('--font-ar', f.css + ", 'KFGQPC Hafs', 'Traditional Arabic', serif");
    askRoot.classList.toggle('ak-has-pron', !!readerPrefs.pron);
    $$('.reader-host').forEach(function (h) {
      h.classList.toggle('ak-q-nowbw', !readerPrefs.words);
      h.classList.toggle('ak-q-notr', !readerPrefs.translation);
    });
    $$('.ak-q-tr1').forEach(function (tr) {
      tr.hidden = readerPrefs.translations.indexOf(tr.dataset.tr) === -1;
    });
    var fb = $('#askFontBody');
    if (fb) fb.innerHTML = fontPanelHTML();
    if (rerender) {
      if (lastModalVerses && modalBackdrop.classList.contains('ak-open')) {
        var mv = $('.modal-verses', modalBody);
        if (mv) mv.innerHTML = lastModalVerses.map(readerVerseHTML).join('');
      }
      if (currentView === 'category') renderCategory();
      else if (currentView === 'search') renderSearch();
    }
  }

  function saveReaderPrefs(rerender) {
    saveLS(READER_KEY, readerPrefs);
    askSyncQuranApp();
    applyReaderPrefs(rerender);
  }

  function openModal(html) {
    modalBody.innerHTML = html;
    modalBox.scrollTop = 0;
    applyReaderPrefs();
    lastFocus = document.activeElement;
    modalBackdrop.classList.add('ak-open');
    modalBackdrop.setAttribute('aria-hidden', 'false');
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () {
      var c = modalBox.querySelector('.modal-close');
      if (c) c.focus({ preventScroll: true });
    });
  }

  function closeModal() {
    if (!modalBackdrop.classList.contains('ak-open')) return;
    modalBackdrop.classList.remove('ak-open');
    modalBackdrop.setAttribute('aria-hidden', 'true');
    hideMemSel();
    if (!ayahJumpKeep) ayahReturn = null;
    ayahJumpKeep = false;
    modalBody.innerHTML = '';
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    lastFocus = null;
    if (currentView === 'home') updateNavOnScroll();
  }

  var heroInfoBtn = $('#heroInfoBtn');
  function openAboutModal() {
    var about = askRoot.querySelector('#about .about-grid');
    openModal(sheetHeaderHTML('জেনে রাখুন', 'পদ্ধতি ও নির্ভরযোগ্যতা') +
      '<div class="modal-body"><div class="modal-about">' + (about ? about.innerHTML : '') + '</div></div>');
    $$('[id]', modalBody).forEach(function (el) { el.removeAttribute('id'); });
    var cards = $$('.modal-about .ak-card', modalBody);
    if (cards.length > 1) {
      var divider = document.createElement('div');
      divider.className = 'about-divider';
      divider.setAttribute('role', 'separator');
      cards[1].parentNode.insertBefore(divider, cards[1]);
    }
  }
  if (heroInfoBtn) heroInfoBtn.addEventListener('click', openAboutModal);

  function relatedChips(ids, currentId) {
    return ids.map(function (id) {
      var p = DATA.problems[id];
      if (!p) return '';
      var c = catMap[p.cat];
      return '<button class="rel-chip' + (id === currentId ? ' current' : '') + '" type="button" data-jump="' + p.id + '" title="' + esc(p.topic) + '">' +
        '<span class="ak-ms">' + c.icon + '</span><span>' + esc(p.topic) + '</span></button>';
    }).join('');
  }

  function ayahModalHTML(opts) {
    var relatedHtml;
    var ctxVerse = opts.verses[0];
    setTimeout(function () { if (ctxVerse) askRenderContext(ctxVerse.s, ctxVerse.n); }, 0);
    relatedHtml = '<div class="modal-related-list modal-context-list">' +
      '<div class="modal-related-head"><h3 class="modal-related-title">আয়াতের প্রসঙ্গ</h3></div>' +
      '<div class="ctx-rows" data-ctx-rows></div>' +
      '</div>';
    return '' +
      '<div class="reader-header"><div class="sheet-handle" aria-hidden="true"></div><div class="modal-head">' +
        '<div class="modal-title-wrap">' +
          '<button class="modal-back" type="button" data-modal-back aria-label="ফিরে যান" title="ফিরে যান"><span class="ak-ms">arrow_back</span></button>' +
          '<h2 class="modal-title" id="modalTitle">' + esc(opts.title) + '</h2>' +
        '</div>' +
        '<span class="modal-head-btns">' +
        '<button class="modal-close" type="button" aria-label="বন্ধ করুন" title="বন্ধ করুন"><span class="ak-ms">close</span></button></span>' +
      '</div></div>' +
      '<div class="modal-body">' +
        (opts.context ? '<div class="modal-context">' + opts.context + '</div>' : '') +
        '<div id="wordMeaning" class="word-meaning" role="status" hidden></div>' +
        '<div class="modal-verses">' + opts.verses.map(function (v) { return readerVerseHTML(v, { goQuran: true }); }).join('') + '</div>' +
        relatedHtml +
      '</div>';
  }

  function openAyahIndexModal(key) {
    var v = DATA.ayahs[key]; if (!v) return;
    var entry = ayahMap[key];
    lastModalVerses = [v];
    openModal(ayahModalHTML({ eyebrow: '', title: verseLabel(v), context: '', verses: [v], relatedIds: entry ? entry.problems : [], currentId: null, relatedList: true }));
  }
  function openRefModal(pIdx, rIdx) {
    var p = DATA.problems[pIdx];
    if (!p) return;
    var r = p.refs[rIdx];
    if (!r) return;
    var c = catMap[p.cat];
    var seen = {};
    var ids = [];
    function add(id) { if (!seen[id]) { seen[id] = true; ids.push(id); } }
    add(p.id);
    r.verses.forEach(function (v) {
      var a = ayahMap[v.s + ':' + v.n];
      if (a) a.problems.forEach(add);
    });
    var ctx = '<span class="ak-badge"><span class="ak-ms">' + c.icon + '</span>' + esc(c.short) + '</span>' +
      '<span>' + esc(p.topic) + '</span>';
    lastModalVerses = r.verses;
    openModal(ayahModalHTML({
      eyebrow: 'কুরআনের আয়াত',
      title: r.label,
      context: ctx,
      verses: r.verses,
      relatedIds: ids,
      currentId: p.id
    }));
  }

  function openAyahModal(key) {
    var a = ayahMap[key];
    if (!a) return;
    lastModalVerses = [a];
    openModal(ayahModalHTML({
      eyebrow: 'আয়াত-সূচি',
      title: verseLabel(a),
      context: '',
      verses: [a],
      relatedIds: a.problems,
      currentId: null
    }));
  }

  window.__openVerse = function (n, a) {
    var v = DATA.ayahs[n + ':' + a];
    if (!v && DATA.verseExtras && DATA.verseExtras[n]) {
      var ex = DATA.verseExtras[n];
      v = { s: n, n: a, sn: DATA.surahNames[n - 1], ar: ex.x[a - 1] || '', bn: ex.t[a - 1] || '', words: [], translations: { if: ex.t[a - 1] || '', az: ex.t[a - 1] || '', mk: ex.t[a - 1] || '' } };
    }
    if (!v) return;
    lastModalVerses = [v];
    openModal(ayahModalHTML({ eyebrow: 'কুরআনের আয়াত', title: verseLabel(v), context: '', verses: [v], relatedIds: ayahMap[n + ':' + a] ? ayahMap[n + ':' + a].problems : [], currentId: null }));
  };
  function jumpToProblem(id) {
    var idx = Number(id);
    if (!DATA.problems[idx]) return;
    closeModal();
    openSet[idx] = true;
    pendingJump = idx;
    go('#/c/' + DATA.problems[idx].cat);
  }

  /* ---------- copy ---------- */
  function copyText(text) {
    return new Promise(function (resolve) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(fallbackCopy(text)); });
      } else {
        resolve(fallbackCopy(text));
      }
    });
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      askRoot.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }
  function flashCopied(btn) {
    if (!btn.dataset.orig) btn.dataset.orig = btn.innerHTML;
    btn.innerHTML = '<span class="ak-ms ak-ms-sm">check</span>';
    btn.classList.add('copied');
    clearTimeout(Number(btn.dataset.t || 0));
    var t = setTimeout(function () {
      if (btn.isConnected) {
        btn.innerHTML = btn.dataset.orig;
        btn.classList.remove('copied');
        btn.dataset.t = '';
      }
    }, 1400);
    btn.dataset.t = String(t);
  }
  function copyVerse(btn) {
    var a = ayahMap[btn.dataset.copy || ''];
    if (!a) return;
    copyText(verseText(a)).then(function (ok) {
      if (ok) { showToast('আয়াতটি কপি হয়েছে'); flashCopied(btn); }
      else showToast('কপি করা যায়নি, ম্যানুয়ালি কপি করুন');
    });
  }

  /* ---------- dataset download ---------- */
  function datasetRows() {
    return DATA.problems.map(function (p) {
      return {
        category: p.catRaw,
        problem_topic: p.topic,
        problem_summary_bn: p.summary,
        quranic_guidance_bn: p.guidance,
        quran_references: p.rawRefs,
        notes: p.notes || ''
      };
    });
  }
  function downloadFile(name, mime, content) {
    try {
      var blob = new Blob([content], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      askRoot.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1800);
      return true;
    } catch (e) { return false; }
  }
  function csvCell(v) {
    return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  }
  function downloadJSON() {
    var ok = downloadFile('daily_life_problems_quran_only_dataset.json', 'application/json;charset=utf-8', JSON.stringify(datasetRows(), null, 2) + '\n');
    showToast(ok ? 'JSON ডাউনলোড শুরু হয়েছে' : 'ডাউনলোড করা যায়নি');
  }
  function downloadCSV() {
    var cols = ['category', 'problem_topic', 'problem_summary_bn', 'quranic_guidance_bn', 'quran_references', 'notes'];
    var rows = datasetRows();
    var csv = '\uFEFF' + cols.join(',') + '\r\n' + rows.map(function (r) {
      return cols.map(function (c) { return csvCell(r[c]); }).join(',');
    }).join('\r\n') + '\r\n';
    var ok = downloadFile('daily_life_problems_quran_only_dataset.csv', 'text/csv;charset=utf-8', csv);
    showToast(ok ? 'CSV ডাউনলোড শুরু হয়েছে' : 'ডাউনলোড করা যায়নি');
  }

  /* ---------- search inputs ---------- */
  var searchTimer = 0;
  function scheduleGlobalSearch(value) {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      var q = value.trim();
      if (!q) { if (currentView === 'search') go('#/search'); return; }
      go('#/s/' + encodeURIComponent(q));
    }, 400);
  }
  function goSearchPage() {
    clearTimeout(searchTimer);
    hideSuggests();
    go('#/search');
    setTimeout(function () {
      if (currentView === 'search') searchViewInput.focus({ preventScroll: true });
    }, 40);
  }
  homeSearchInput.addEventListener('input', function () {
    /* Home bar is a gateway only; searching happens on the search page. */
    homeSearchInput.value = '';
    homeSearchClear.classList.remove('ak-show');
  });
  homeSearchInput.addEventListener('focus', function () {
    goSearchPage();
  });
  $('#homeSearchForm').addEventListener('click', function (e) {
    if (e.target.closest('[data-voice], #homeSearchClear')) return;
    goSearchPage();
  });
  /* ---------- home search typewriter examples ---------- */
  var twDefault = 'খুঁজুন: সালাত, রিবা, উত্তরাধিকার, সূরা বাকারা…';
  var twReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function twGraphemes(str) {
    if (window.Intl && Intl.Segmenter) {
      try { return Array.from(new Intl.Segmenter('bn', { granularity: 'grapheme' }).segment(str), function (s) { return s.segment; }); } catch (e) {}
    }
    return Array.from(str);
  }
  var twPhrases = ['সালাত', 'সালাতে মনোযোগ আসে না', 'ভাইদের সাথে জমি নিয়ে বিরোধ', 'ঋণ শোধ করতে পারছি না', 'অসুস্থ হলে সিয়াম রাখব কি?', 'সূরা বাকারা']
    .map(twGraphemes);
  var twIndex = 0, twChar = 0, twDeleting = false, twTimer = 0;
  function twActive() {
    return !twReduced && currentView === 'home' && !document.hidden &&
      document.activeElement !== homeSearchInput && !homeSearchInput.value &&
      !(modalBackdrop && modalBackdrop.classList.contains('ak-open'));
  }
  function twStep() {
    if (!twActive()) { twTimer = setTimeout(twStep, 900); return; }
    var parts = twPhrases[twIndex];
    if (!twDeleting) {
      twChar++;
      homeSearchInput.placeholder = 'খুঁজুন: ' + parts.slice(0, twChar).join('');
      if (twChar >= parts.length) { twDeleting = true; twTimer = setTimeout(twStep, 1700); return; }
      twTimer = setTimeout(twStep, 85);
    } else {
      twChar--;
      homeSearchInput.placeholder = twChar > 0 ? 'খুঁজুন: ' + parts.slice(0, twChar).join('') : twDefault;
      if (twChar <= 0) {
        twDeleting = false;
        twIndex = (twIndex + 1) % twPhrases.length;
        twTimer = setTimeout(twStep, 380);
        return;
      }
      twTimer = setTimeout(twStep, 38);
    }
  }
  if (twReduced) {
    homeSearchInput.placeholder = twDefault;
  } else {
    twTimer = setTimeout(twStep, 700);
  }
  homeSearchInput.addEventListener('focus', function () {
    if (!twReduced) { clearTimeout(twTimer); twChar = 0; twDeleting = false; homeSearchInput.placeholder = twDefault; }
  });
  homeSearchInput.addEventListener('blur', function () {
    if (!twReduced && !homeSearchInput.value) { clearTimeout(twTimer); twTimer = setTimeout(twStep, 900); }
  });
  $('#homeSearchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    goSearchPage();
  });
  homeSearchClear.addEventListener('click', function () {
    homeSearchInput.value = '';
    homeSearchClear.classList.remove('ak-show');
    clearTimeout(searchTimer);
    goSearchPage();
  });
  searchViewInput.addEventListener('input', function () {
    searchViewClear.classList.toggle('ak-show', searchViewInput.value.length > 0);
    renderSuggest($('#suggestBox'), searchViewInput.value);
    scheduleGlobalSearch(searchViewInput.value);
  });
  searchViewInput.addEventListener('focus', function () {
    renderSuggest($('#suggestBox'), searchViewInput.value);
  });
  $('#searchViewForm').addEventListener('submit', function (e) {
    e.preventDefault();
    clearTimeout(searchTimer);
    hideSuggests();
    var q = searchViewInput.value.trim();
    if (q) go('#/s/' + encodeURIComponent(q)); else go('#/search');
  });
  searchViewClear.addEventListener('click', function () {
    searchViewInput.value = '';
    searchViewClear.classList.remove('ak-show');
    clearTimeout(searchTimer);
    hideSuggests();
    go('#/search');
  });
  var clearHistoryBtn = $('#clearHistoryBtn');
  if (clearHistoryBtn) clearHistoryBtn.addEventListener('click', clearHist);
  catSearchInput.addEventListener('input', function () {
    catState.q = catSearchInput.value;
    catState.page = 1;
    catSearchClear.classList.toggle('ak-show', catState.q.length > 0);
    renderCategory();
  });
  catSearchClear.addEventListener('click', function () {
    catSearchInput.value = '';
    catState.q = '';
    catState.page = 1;
    catSearchClear.classList.remove('ak-show');
    renderCategory();
    catSearchInput.focus({ preventScroll: true });
  });
  $('#catEmptyReset').addEventListener('click', function () {
    catSearchInput.value = '';
    catState.q = '';
    catState.page = 1;
    catSearchClear.classList.remove('ak-show');
    renderCategory();
    catSearchInput.focus({ preventScroll: true });
  });
  $('#searchEmptyHome').addEventListener('click', function () { go('#/'); });

  /* ---------- pagination ---------- */
  function pageTurn(scope, delta) {
    var st = scope === 'cat' ? catState : searchState;
    var total = scope === 'cat'
      ? semanticFilter(catItems(), catState.q).length
      : (searchState.qres || []).length;
    var pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    st.page = Math.max(1, Math.min(st.page + delta, pages));
    if (scope === 'cat') renderCategory(); else renderSearch();
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  }
  [['cat', catPager], ['search', searchPager]].forEach(function (pair) {
    pair[1].nav.addEventListener('click', function (e) {
      var b = e.target.closest('.pg-num');
      if (!b) return;
      var st = pair[0] === 'cat' ? catState : searchState;
      st.page = +b.dataset.page;
      if (pair[0] === 'cat') renderCategory(); else renderSearch();
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
    });
  });
  catPager.prev.addEventListener('click', function () { pageTurn('cat', -1); });
  catPager.next.addEventListener('click', function () { pageTurn('cat', 1); });
  searchPager.prev.addEventListener('click', function () { pageTurn('search', -1); });
  searchPager.next.addEventListener('click', function () { pageTurn('search', 1); });
  var searchLoadMoreBtn = $('#searchLoadMore');
  if (searchLoadMoreBtn) searchLoadMoreBtn.addEventListener('click', function () {
    var pagesLm = Math.max(1, Math.ceil((searchState.qres || []).length / PAGE_SIZE));
    searchState.page = Math.min(searchState.page + 1, pagesLm);
    renderSearch();
  });

  /* ---------- back buttons ---------- */
  $$('[data-go="home"]').forEach(function (btn) {
    btn.addEventListener('click', function () { go('#/'); });
  });

  /* ---------- card clicks (delegated) ---------- */
  document.addEventListener('click', function (e) {
    var mm = document.getElementById('qMemMenu');
    if (mm && !e.target.closest('#qMemMenu') && !e.target.closest('[data-act="mem"]')) closeMemMenu();
    var mf = e.target.closest('[data-mem-full]');
    if (mf) {
      closeMemMenu();
      setMemFull(mf.dataset.memFull);
      showToast(verseLabel(DATA.ayahs[mf.dataset.memFull]) + ' পুরো আয়াত মুখস্থ হিসেবে সংরক্ষণ হয়েছে');
      return;
    }
    var md = e.target.closest('[data-mem-del]');
    if (md) { closeMemMenu(); delMem(md.dataset.memDel); return; }
    var msSave = e.target.closest('[data-memsel-save]');
    if (msSave) {
      var sst = memSelState;
      if (sst) {
        setMemPart(sst.key, sst.r, sst.txt);
        hideMemSel();
        try { window.getSelection().removeAllRanges(); } catch (err) {}
        showToast(verseLabel(DATA.ayahs[sst.key]) + ' আংশিক মুখস্থ হিসেবে সংরক্ষণ হয়েছে');
      }
      return;
    }
    var msNote = e.target.closest('[data-memsel-note]');
    if (msNote) {
      var snt = memSelState;
      if (snt && snt.note) {
        appendNote(snt.key, snt.note);
        hideMemSel();
        try { window.getSelection().removeAllRanges(); } catch (err) {}
        showToast(verseLabel(DATA.ayahs[snt.key]) + ' এর নোটে সংরক্ষণ হয়েছে');
      }
      return;
    }
    var nExp = e.target.closest('[data-note-expand]');
    if (nExp) { var nh = nExp.closest('.ak-q-ayah'); if (nh && nh.dataset.verse) openNoteSheet(nh.dataset.verse); return; }
    var nMic = e.target.closest('[data-note-mic]');
    if (nMic) { noteVoice(nMic); return; }
    var msFull = e.target.closest('[data-memsel-full]');
    if (msFull) {
      var sfl = memSelState;
      if (sfl) {
        setMemFull(sfl.key);
        hideMemSel();
        try { window.getSelection().removeAllRanges(); } catch (err) {}
        showToast(verseLabel(DATA.ayahs[sfl.key]) + ' পুরো আয়াত মুখস্থ হিসেবে সংরক্ষণ হয়েছে');
      }
      return;
    }
    var msX = e.target.closest('[data-memsel-x]');
    if (msX) { hideMemSel(); try { window.getSelection().removeAllRanges(); } catch (err) {} return; }
    if (modalBackdrop.classList.contains('ak-open')) return;
    var voiceBtn = e.target.closest('[data-voice]');
    if (voiceBtn) { startVoice(voiceBtn); return; }
    var sug = e.target.closest('[data-suggest]');
    if (sug) { clearTimeout(searchTimer); hideSuggests(); go('#/s/' + encodeURIComponent(sug.dataset.suggest)); return; }
    var histDel = e.target.closest('[data-hist-del]');
    if (histDel) { removeHist(histDel.dataset.histDel); return; }
    var histQ = e.target.closest('[data-hist-q]');
    if (histQ) { clearTimeout(searchTimer); go('#/s/' + encodeURIComponent(histQ.dataset.histQ)); return; }
    var trend = e.target.closest('[data-trend]');
    if (trend) { clearTimeout(searchTimer); go('#/s/' + encodeURIComponent(trend.dataset.trend)); return; }
    var stab = e.target.closest('[data-stab]');
    if (stab) { searchState.tab = stab.dataset.stab; searchState.page = 1; renderSearch(); return; }
    var artToggle = e.target.closest('[data-art-toggle]');
    if (artToggle) {
      var artCard = artToggle.closest('.art-card');
      var artQs = artCard && artCard.querySelector('.art-questions');
      if (artQs) {
        var artOpen = artQs.hidden;
        artQs.hidden = !artOpen;
        artToggle.textContent = artOpen ? 'প্রশ্নগুলো লুকান' : 'প্রশ্নগুলো দেখুন';
        artToggle.setAttribute('aria-expanded', String(artOpen));
      }
      return;
    }
    var artJump = e.target.closest('.art-q-row');
    if (artJump) { jumpToProblem(artJump.dataset.jump); return; }
    if (!e.target.closest('#homeSuggest, #suggestBox, #homeSearchInput, #searchViewInput')) hideSuggests();
    var gear = e.target.closest('[data-open-fontpanel]');
    if (gear) { openFontPanel(); return; }
    var act = e.target.closest('[data-act]');
    if (act) { handleAct(act); return; }
    var quiz = e.target.closest('[data-quiz]');
    if (quiz) { showToast('কুইজ এই প্রিভিউতে নেই'); return; }
    var wb = e.target.closest('[data-reader-word]');
    if (wb) { handleWord(wb); return; }
    var card = e.target.closest('.p-card');
    if (!card) return;
    var ref = e.target.closest('.ref-pill, .inline-ref');
    if (ref) {
      var parts = ref.dataset.ref.split(':').map(Number);
      openRefModal(parts[0], parts[1]);
      return;
    }
    var tog = e.target.closest('.p-title, .p-summary');
    if (tog) { toggleProblem(Number(card.dataset.p)); return; }
    var copy = e.target.closest('.v-copy');
    if (copy) copyVerse(copy);
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t.matches || !t.matches('.ak-q-note textarea, #akNoteSheet textarea')) return;
    var host = t.closest('.ak-q-ayah, #akNoteSheet');
    var key = host && host.dataset.verse;
    if (!key) return;
    var val = t.value.slice(0, 2000);
    if (val.trim()) notesState[key] = { t: val, ts: Date.now() };
    else delete notesState[key];
    saveLS(LS_NOTES, notesState);
    noteFit(t);
    syncVerseBtns(key);
  });

  ayahGroups.addEventListener('click', function (e) {
    var pill = e.target.closest('.ayah-pill');
    if (!pill) return;
    var key = pill.dataset.key;
    ayahReturn = { key: key, scrollY: window.scrollY };
    openAyahIndexModal(key);
  });

  modalBody.addEventListener('click', function (e) {
    if (e.target.closest('.modal-close, [data-modal-back]')) { closeModal(); return; }
    var gear = e.target.closest('[data-open-fontpanel]');
    if (gear) { openFontPanel(); return; }
    var fpToggle = e.target.closest('[data-fp-toggle]');
    if (fpToggle) {
      var tk = fpToggle.dataset.fpToggle;
      readerPrefs[tk] = !readerPrefs[tk];
      saveReaderPrefs(true);
      return;
    }
    var fpPron = e.target.closest('[data-fp-pron]');
    if (fpPron) { readerPrefs.pron = fpPron.dataset.fpPron === 'true'; saveReaderPrefs(); return; }
    var fpTr = e.target.closest('[data-fp-tr]');
    if (fpTr) {
      var trKey = fpTr.dataset.fpTr;
      var ix = readerPrefs.translations.indexOf(trKey);
      if (ix !== -1) {
        if (readerPrefs.translations.length === 1) { showToast('অন্তত একটি অনুবাদ বেছে রাখুন'); return; }
        readerPrefs.translations.splice(ix, 1);
      } else readerPrefs.translations.push(trKey);
      saveReaderPrefs(true);
      return;
    }
    var fpSet = e.target.closest('[data-fp-set]');
    if (fpSet) {
      var ps = fpSet.dataset.fpSet.split(':');
      readerPrefs[ps[0]] = ps[0] === 'arFont' ? ps[1] : Number(ps[1]);
      saveReaderPrefs();
      return;
    }
    var colToggle = e.target.closest('[data-col-toggle]');
    if (colToggle) {
      var key2 = modalBody.dataset.colKey;
      var col = colState.cols.find(function (c) { return c.id === colToggle.dataset.colToggle; });
      if (col && key2) {
        var ci = col.v.indexOf(key2);
        if (ci >= 0) col.v.splice(ci, 1);
        else { col.v.push(key2); col.v.sort(qCmpKey); }
        saveLS(LS_COLS, colState);
        syncVerseBtns(key2);
        openColModal(key2);
      }
      return;
    }
    var act = e.target.closest('[data-act]');
    if (act) { handleAct(act); return; }
    var quiz = e.target.closest('[data-quiz]');
    if (quiz) { showToast('কুইজ এই প্রিভিউতে নেই'); return; }
    var wordButton = e.target.closest('[data-reader-word]');
    if (wordButton) { handleWord(wordButton); return; }
    var jump = e.target.closest('[data-jump]');
    if (jump) {
      if (jump.hasAttribute('data-ayah-jump')) ayahJumpKeep = true;
      jumpToProblem(jump.dataset.jump);
    }
  });
  modalBody.addEventListener('submit', function (e) {
    if (e.target.id !== 'colNewForm') return;
    e.preventDefault();
    var inp = $('#askPickName');
    var name = inp ? inp.value.trim().slice(0, 60) : '';
    if (!name) { if (inp) inp.focus(); return; }
    var key3 = modalBody.dataset.colKey;
    colState.cols.push({ id: 'c' + Date.now() + Math.floor(Math.random() * 1000), name: name, v: key3 ? [key3] : [] });
    saveLS(LS_COLS, colState);
    if (key3) syncVerseBtns(key3);
    openColModal(key3);
  });
  modalBackdrop.addEventListener('click', function (e) {
    if (e.target === modalBackdrop) closeModal();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hideSuggests();
    if (modalBackdrop.classList.contains('ak-open')) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
      if (e.key === 'Tab') {
        var f = $$('button, [href], input, [tabindex]:not([tabindex="-1"])', modalBox).filter(function (el) {
          return !el.hidden && el.offsetParent !== null;
        });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (!modalBox.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k') {
      e.preventDefault();
      focusSearch();
    }
  });

  /* ---------- search focus shortcuts ---------- */
  function focusSearch() {
    if (currentView === 'category') { catSearchInput.focus({ preventScroll: true }); return; }
    if (currentView === 'search') { searchViewInput.focus({ preventScroll: true }); return; }
    go('#/search');
    setTimeout(function () {
      if (currentView === 'search') searchViewInput.focus({ preventScroll: true });
    }, 40);
  }
  var topSearchBtn = document.getElementById('topSearchBtn');
  if (topSearchBtn) topSearchBtn.addEventListener('click', focusSearch);
  var brandBtn = $('#brandBtn');
  if (brandBtn) brandBtn.addEventListener('click', function () { window.location.hash = '#/'; });

  /* ---------- nav + tabs + scrollspy (home only) ---------- */
  var HOME_SECTIONS = ['categories', 'ayahs'];
  var navButtons = $$('.ak-tab-btn[data-target], .bn-btn[data-target]');
  var jumpTabs = $$('.home-tab[data-jump]');
  var activeHomeTab = 'categories';
  var navLock = null, navIdleTimer = 0;
  function setHomeTab(id) {
    if (id !== 'categories' && id !== 'ayahs') return;
    activeHomeTab = id;
    var bar = askRoot.querySelector('.home-tabs');
    if (bar) bar.dataset.active = id;
    ['categories', 'ayahs'].forEach(function (key) {
      var sec = document.getElementById(key);
      if (sec) sec.hidden = key !== id;
      var tab = askRoot.querySelector('.home-tab[data-jump="' + key + '"]');
      if (!tab) return;
      var on = key === id;
      tab.classList.toggle('ak-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
  }
  function setActiveNav(id) {
    navButtons.forEach(function (b) {
      var on = b.dataset.target === id;
      b.classList.toggle('ak-active', on);
      if (on) b.setAttribute('aria-current', 'location');
      else b.removeAttribute('aria-current');
    });
    jumpTabs.forEach(function (b) {
      var on = b.dataset.jump === activeHomeTab;
      b.classList.toggle('ak-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }
  function releaseNavLockSoon() {
    clearTimeout(navIdleTimer);
    navIdleTimer = setTimeout(function () {
      navLock = null;
      updateNavOnScroll();
    }, 140);
  }
  function navTo(target) {
    go('#/');
    if (target === 'about') {
      setActiveNav('about');
      setTimeout(function () {
        setActiveNav('about');
        openAboutModal();
      }, 40);
      return;
    }
    navLock = target;
    if (target === 'categories' || target === 'ayahs') setHomeTab(target);
    setActiveNav(target);
    setTimeout(function () {
      if (target === 'home') {
        window.scrollTo({ top: 0, behavior: scrollBehavior() });
      } else {
        var sec = document.getElementById(target);
        if (sec) sec.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
      }
      releaseNavLockSoon();
    }, 40);
  }
  navButtons.forEach(function (btn) {
    btn.addEventListener('click', function () { navTo(btn.dataset.target); });
  });
  jumpTabs.forEach(function (btn, idx) {
    btn.addEventListener('click', function () {
      var target = btn.dataset.jump;
      setHomeTab(target);
      go('#/');
      setActiveNav(target);
      var bar = askRoot.querySelector('.home-tabs');
      if (bar) {
        var r = bar.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) {
          bar.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
        }
      }
    });
    btn.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var next = jumpTabs[(idx + (e.key === 'ArrowRight' ? 1 : jumpTabs.length - 1)) % jumpTabs.length];
      if (next) { next.focus(); next.click(); }
    });
  });
  var navTick = false;
  function updateNavOnScroll() {
    if (currentView !== 'home') return;
    if (navLock) { releaseNavLockSoon(); return; }
    if (navTick) return;
    navTick = true;
    requestAnimationFrame(function () {
      navTick = false;
      var cur = window.scrollY < 220 ? 'home' : 'categories';
      var marker = window.scrollY + Math.min(200, window.innerHeight * 0.3);
      var visibleSections = HOME_SECTIONS.filter(function (id) {
        var el = document.getElementById(id);
        return el && !el.hidden;
      });
      visibleSections.forEach(function (id) {
        var el = document.getElementById(id);
        if (el.getBoundingClientRect().top + window.scrollY <= marker) cur = id;
      });
      if ((window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 4)) {
        cur = visibleSections[visibleSections.length - 1] || cur;
      }
      setActiveNav(cur);
    });
  }
  window.addEventListener('scroll', updateNavOnScroll, { passive: true });
  window.addEventListener('resize', updateNavOnScroll, { passive: true });
  setHomeTab('categories');
  setActiveNav('home');

  /* ---------- downloads ---------- */
  var dlJson = $('#downloadJson'), dlCsv = $('#downloadCsv');
  if (dlJson) dlJson.addEventListener('click', downloadJSON);
  if (dlCsv) dlCsv.addEventListener('click', downloadCSV);

  /* ---------- initial render ---------- */
  modalBox.classList.add('reader-host');
  applyReaderPrefs();
  renderParents();
  renderAyahIndex();
  route();
  askSetRoute(route);
  askFillAll();
})();



/* প্রশ্নসংখ্যা ডাইনামিক: masail-meta.json → (থাকলে) DATA.meta.totalQuestions → স্ট্যাটিক ফলব্যাক */
(function () {
  function bn(n) { return String(n).replace(/\d/g, function (d) { return '০১২৩৪৫৬৭৮৯'[+d]; }); }
  function apply(total) {
    if (!total) return;
    var b = bn(total);
    Array.prototype.forEach.call(askRoot.querySelectorAll('[data-count-problems]'), function (el) { el.textContent = b; });
  }
  var embedded = 0;
  if (typeof DATA !== 'undefined' && DATA) {
    embedded = (DATA.meta && DATA.meta.totalQuestions) || (DATA.problems ? DATA.problems.length : 0);
  }
  apply(embedded);
  try {
    fetch('masail-meta.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.availableQuestions) apply(j.availableQuestions); })
      .catch(function () {});
  } catch (e) {}
})();

    window.askStudy = qStudy;
  }
  window.askRoute = function () {
    if (!askBooted) {
      askBooted = true;
      askReady = askBoot().catch(function (err) { askBooted = false; askReady = null; console.error(err); });
    }
    if (askReady) askReady.then(function () { if (askRouteFn) askRouteFn(); });
  };
})();
