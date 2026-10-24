const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../book-online.html'), 'utf8');
const source = html.slice(html.indexOf('    let visitorCapacity = null;'), html.indexOf('    document.getElementById("entranceRows").innerHTML'));
function setup(remaining) {
  const elements = {};
  const rows = ['adult', 'child', 'senior'].map(key => {
    const controls = {};
    return { dataset: { key }, querySelector: selector => controls[selector] ||= {} };
  });
  const context = {
    booking: { date: '2026-11-05', entrance: { adult: 2, child: 1, senior: 1 } },
    document: { getElementById: id => elements[id] ||= {}, querySelectorAll: () => rows },
    MaslogDB: { getVisitorCapacity: async () => ({ daily_limit: 150, remaining }) },
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, elements, rows, check: () => vm.runInContext('checkGroupCapacity()', context) };
}
test('combined adults, children and seniors may exactly fill remaining spaces', async () => {
  const { check, rows, elements } = setup(4);
  await check();
  assert.equal(elements.nextEntrance.disabled, false);
  assert.ok(rows.every(row => row.querySelector('[data-d="1"]').disabled));
});
test('group exceeding remaining spaces cannot continue', async () => {
  const { check, elements } = setup(3);
  await assert.rejects(check(), /Only 3 visitor spaces/);
  assert.equal(elements.nextEntrance.disabled, true);
});
test('a fully booked date prevents proceeding', async () => {
  const { check, elements } = setup(0);
  await assert.rejects(check(), /Only 0 visitor spaces/);
  assert.equal(elements.nextEntrance.disabled, true);
});
test('unavailable capacity check prevents proceeding', async () => {
  const { context, check } = setup(10);
  context.MaslogDB.getVisitorCapacity = async () => { throw Error('Availability unavailable'); };
  await assert.rejects(check(), /Availability unavailable/);
});
test('reducing the group allows a refreshed capacity check to pass', async () => {
  const { context, check, elements } = setup(3);
  await assert.rejects(check());
  context.booking.entrance.child = 0;
  await check();
  assert.equal(elements.nextEntrance.disabled, false);
});
test('an entry above 99 is preserved and blocked when it exceeds remaining spaces', async () => {
  const { context, check, elements } = setup(146);
  context.booking.entrance = { adult: 147, child: 0, senior: 0 };
  await assert.rejects(check(), /Only 146 visitor spaces/);
  assert.equal(context.booking.entrance.adult, 147);
  assert.equal(elements.nextEntrance.disabled, true);
});
test('groups above 99 may continue when they fit the actual remaining capacity', async () => {
  const { context, check, elements } = setup(146);
  context.booking.entrance = { adult: 146, child: 0, senior: 0 };
  await check();
  assert.equal(elements.nextEntrance.disabled, false);
});
test('fractional and empty counts cannot proceed', async () => {
  for (const count of [1.5, NaN, -1]) {
    const { context, check, elements } = setup(146);
    context.booking.entrance.adult = count;
    await assert.rejects(check(), /whole-number/);
    assert.equal(elements.nextEntrance.disabled, true);
  }
});
