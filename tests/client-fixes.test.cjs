const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadDb(client = {}, clock = Date) {
  const context = { Intl, Date: clock, console, MaslogConfig: { getClient: () => client, getSession: () => ({ userId: 1, role: 'client' }) } };
  vm.runInNewContext(fs.readFileSync('maslog-db.js', 'utf8'), context);
  return context.MaslogDB;
}

test('all page scripts and shared scripts parse', () => {
  for (const file of fs.readdirSync('.')) {
    if (file.endsWith('.js')) new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
    if (!file.endsWith('.html')) continue;
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
      new vm.Script(match[1], { filename: file });
    }
  }
});

test('selfie upload uses gallery picker while open camera requests front camera', () => {
  const html = fs.readFileSync('create-account.html', 'utf8');
  const input = html.match(/<input[^>]+id="selfieFile"[^>]+>/)?.[0] || '';
  const openCamera = html.match(/async function openCamera\(\) \{([\s\S]*?)\n    \}/)?.[1] || '';

  assert.match(input, /type="file"/);
  assert.match(input, /accept="[^"]*image\/jpeg[^"]*image\/png[^"]*image\/heic[^"]*image\/heif[^"]*image\/\*/);
  assert.doesNotMatch(input, /\bcapture=/);
  assert.match(openCamera, /facingMode:\s*"user"/);
  assert.doesNotMatch(openCamera, /selfieFile\.click\(\)/);
});


test('dashboard names use initial capitals', () => {
  assert.equal(loadDb().formatName('neneth f. fabella'), 'Neneth F. Fabella');
});


test('reservation fetch is scoped to the chosen service date', async () => {
  const db = loadDb({ from(table) {
    assert.equal(table, 'resource_reservations');
    return { select: () => ({ eq: async (column, date) => {
      assert.equal(column, 'service_date');
      return { data: date === '2099-01-01' ? [{ resource_key: 'property:3', hours: '[0,24)' }] : [] };
    } }) };
  } });
  assert.equal(db.isResourceFree(await db.listResourceAvailability('2099-01-01'), 'property:3'), false);
  assert.equal(db.isResourceFree(await db.listResourceAvailability('2099-01-02'), 'property:3'), true);
});







test('multiple cottages and entrance fees are persisted as separate charges', async () => {
  const writes = [];
  const client = { from(table) {
    return { insert(value) {
      writes.push({ table, value });
      return { error: null, select() { return { single: async () => ({ data: { id: 10, booking_code: 'BKTEST' }, error: null }) }; } };
    } };
  } };
  const db = loadDb(client);
  db.assertVisitorCapacity = async () => {};
  db.listResourceAvailability = async () => [];
  db.listBookedPropertyIds = async () => [];
  db.loadFees = async () => ({ properties: [{ id: '1', name: 'A', price: 100, available: true }, { id: '2', name: 'B', price: 200, available: true }] });
  db.getBookingSettings = async () => ({ entranceFees: { adult: 20, child: 10, senior: 15 } });
  const booking = { date: '2099-01-01', propertyIds: ['1', '2'], propertyName: 'A, B', entrance: { adult: 1 }, total: 320 };
  await db.createBooking(booking);
  assert.deepEqual(Array.from(writes[0].value.property_ids), [1, 2]);
  const lines = writes.find((w) => w.table === 'booking_line_items').value;
  assert.equal(lines.filter((line) => line.item_type === 'property').length, 2);
  assert.equal(lines.find((line) => line.item_type === 'entrance').line_total, 20);
  assert.equal(lines.reduce((sum, line) => sum + line.line_total, 0), 320);
  await assert.rejects(db.createBooking({ ...booking, total: 1 }), /Rates have changed/);
  db.listBookedPropertyIds = async () => ['2'];
  await assert.rejects(db.createBooking(booking), /already booked/);
});

test('property catalog loads independently and preserves rental photos and prices', async () => {
  const db = loadDb({ from(table) {
    assert.equal(table, 'staff_properties');
    return { select: () => ({ order: async () => ({ data: [{
      id: 3, name: 'Cottage A', price: '200', is_available: true,
      property_types: { code: 'cottage' },
      staff_property_photos: [{ photo_path: 'cottage.png', sort_order: 1 }],
    }] }) }) };
  } });
  const fees = await db.loadFees();
  assert.deepEqual(Object.keys(fees), ['properties']);
  assert.equal(fees.properties[0].price, 200);
  assert.equal(fees.properties[0].pictures[0], 'cottage.png');
});

test('booking panels match the five booking steps', () => {
  const html = fs.readFileSync('book-online.html', 'utf8');
  const panels = [...html.matchAll(/id="panel-([^"]+)" data-step="(\d+)"/g)];
  assert.deepEqual(panels.map(m => [m[1], Number(m[2])]), [
    ['date', 0], ['props', 1], ['entrance', 2], ['summary', 3], ['payment', 4], ['success', 5],
  ]);
  assert.match(html, /if \(step === 3\) renderSummary\(\)/);
  assert.match(html, /if \(step === 4\) renderPayment\(\)/);
  assert.match(html, /"nextSummary"\).*goStep\(4\)/);
});
