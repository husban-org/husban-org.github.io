// Exercise the actual inline search functions against a supplied catalog.
// Usage: node tools/test_subjective_search.js /path/to/qtopics.json
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// The app script moved out of index.html into assets/app.js (see agent.md).
const html = fs.readFileSync('assets/app.js', 'utf8');
const start = html.indexOf('    const qTopicVariants');
const end = html.indexOf('    function qTopicIcon', start);
assert(start >= 0 && end > start, 'search functions not found');
const context = {};
vm.createContext(context);
vm.runInContext(html.slice(start, end) + '\nthis.find = qTopicFind;', context);
const catalog = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const find = (query, category = null) =>
  Array.from(context.find(catalog, query, query.toLowerCase(), category),
    i => catalog.topics[i]);
const keys = query => find(query).map(t => t.k);

for (const [query, expected] of [
  ['ওজু', 'Ablution'],
  ['ওযু', 'Ablution'],
  ['সালাত', 'Prayer'],
  ['নামাজ', 'Prayer'],
  ['সুদ', 'Usury (Riba)'],
  ['রিবা', 'Usury (Riba)'],
  ['prayer', 'Prayer'],
  ['জুয়া', 'Gambling'],
  ['ইদরীস', 'Idris'],
  ['সন্তান', 'Children'],
]) assert.equal(keys(query)[0], expected, `${query}: unexpected first result`);

assert.deepEqual(keys('ওজু'), keys('ওযু'));
assert.deepEqual(keys('সুদ'), keys('রিবা'));
assert(!find('সালাত').some(t => t.bn.includes('রিসালাত')));
assert(!find('সুদ').some(t => t.bn.includes('সুদিন')));
assert.equal(find('!!!').length, 0);
assert.equal(find('অস্তিত্বহীনবিষয়xyz').length, 0);
assert.deepEqual(keys('নামাজ'), keys('সালাত'));
const prayer = find('সালাত')[0];
assert(find('সালাত', prayer.cat).length > 0);
assert(find('সালাত', prayer.cat).every(t => t.cat === prayer.cat));
const other = catalog.cats.find(c => c.id !== prayer.cat);
assert(find('সালাত', other.id).every(t => t.cat === other.id));
console.log('Subject search regression tests passed:', process.argv[2]);
