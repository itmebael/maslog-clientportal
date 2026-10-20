const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('booking errors have a toast element before the booking script executes', () => {
  const html = fs.readFileSync('book-online.html', 'utf8');
  const lookup = html.indexOf('const toast = document.getElementById("toast")');
  const element = html.indexOf('id="toast"');
  assert.ok(element >= 0 && element < lookup);
  const toast = { textContent: '', classList: { add() {}, remove() {} } };
  const source = html.match(/    function showToast\(msg\) \{[\s\S]*?\n    \}/)[0];
  vm.runInNewContext(`${source}; showToast('Database rejected booking');`, {
    toast, clearTimeout() {}, setTimeout() { return 1; },
  });
  assert.equal(toast.textContent, 'Database rejected booking');
});
