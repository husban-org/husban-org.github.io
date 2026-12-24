const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('assets/app.js', 'utf8');
const start = source.indexOf('    const homeGroups = [');
const end = source.indexOf('    function xOpenHomeGroup', start);
assert(start >= 0 && end > start, 'home groups not found');
const groups = vm.runInNewContext(source.slice(start, end) + '\nhomeGroups');
assert.deepEqual(Array.from(groups, g => g.bn), ['একটু থামুন', 'নিজেকে গড়ুন', 'জানুন ও ভাবুন']);
assert.deepEqual(Array.from(groups, g => Array.from(g.actions, a => a[0])), [
  ['openOneMinute()', 'logUrge()'],
  ['xOpenAmal()', 'xOpenMis()'],
  ['xOpenAsma()', 'xOpenTf()']
]);
for (const group of groups) {
  assert.equal(group.actions.length, 2);
  for (const action of group.actions) {
    assert(source.includes('function ' + action[0].slice(0, -2) + '('), action[0] + ' is not defined');
    assert(action[3], action[0] + ' has no icon');
  }
}
console.log('Home groups: 3 cards and 6 existing actions verified.');
