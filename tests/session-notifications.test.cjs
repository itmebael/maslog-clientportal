const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('notification deletion persists, preserves bookings and scopes database deletion to the user', async () => {
  const localStorage = storage();
  const calls = [];
  let databaseRows = [{ id: 12, title: 'Notice', created_at: '2026-01-01' }];
  function page() {
    const context = { localStorage, Intl, Date, MaslogConfig: {
      getSession: () => ({ userId: 7 }),
      getClient: () => ({ from(table) {
        assert.equal(table, 'notifications');
        return {
          select: () => ({ eq: () => ({ order: async () => ({ data: databaseRows }) }) }),
          delete: () => ({ eq: (column, userId) => ({ in: async (idColumn, ids) => {
            calls.push({ column, userId, ids });
            databaseRows = databaseRows.filter((n) => !ids.includes(String(n.id)));
            return {};
          } }) }),
        };
      } }),
    } };
    vm.runInNewContext(fs.readFileSync('maslog-db.js', 'utf8'), context);
    context.MaslogDB.listClientBookings = async () => [{ dbId: 2, id: 'BK2', status: 'confirmed', createdAt: '2026-01-01' }];
    return context.MaslogDB;
  }
  const db = page();
  const notices = await db.listNotifications(7);
  assert.equal(notices.length, 2);
  await db.deleteNotifications(7, notices.map((n) => n.id));
  assert.equal(calls[0].column, 'user_id');
  assert.equal(calls[0].userId, 7);
  assert.deepEqual(Array.from(calls[0].ids), ['12']);
  assert.equal((await page().listNotifications(7)).length, 0);
  assert.equal((await page().listNotifications(8)).length, 1);
  await assert.rejects(db.deleteNotifications(8, ['12']), /Sign in/);
});

function storage() {
  const entries = new Map();
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: (key) => entries.delete(key) };
}

test('session survives a new page context until explicit logout', () => {
  const localStorage = storage();
  function page() {
    const context = { localStorage };
    vm.runInNewContext(fs.readFileSync('supabase-config.js', 'utf8'), context);
    return context.MaslogConfig;
  }
  page().saveSession({ userId: 7, role: 'client' });
  assert.equal(page().getSession().userId, 7);
  page().clearSession();
  assert.equal(page().getSession(), null);
});

test('login restores the saved account, but permits logout and OAuth callbacks', () => {
  for (const [session, search, redirected] of [
    [{ userId: 7, role: 'client' }, '', true],
    [null, '', false],
    [{ userId: 7, role: 'client' }, '?code=oauth-code', false],
  ]) {
    let target = null;
    const context = { URLSearchParams, location: { search, hash: '', replace: (url) => { target = url; } }, window: { MaslogConfig: { getSession: () => session }, addEventListener() {} } };
    vm.runInNewContext(fs.readFileSync('restore-client-session.js', 'utf8'), context);
    assert.equal(target, redirected ? 'user-dashboard.html' : null);
  }
});

for (const status of ['confirmed', 'checked_in']) {
test(`${status} popup stays seen after navigation${status === 'checked_in' ? ' even without dismissal' : ' after Got it'}`, async () => {
  const localStorage = storage();
  const session = { userId: 7, role: 'client' };
  async function page() {
    let dialog = null;
    let displayed = false;
    const element = () => ({ dataset: {}, listeners: {}, addEventListener(name, listener) { this.listeners[name] = listener; }, classList: { add() {} }, setAttribute() {}, focus() {} });
    const context = { localStorage, URLSearchParams, console, setInterval() {}, clearInterval() {},
      MaslogConfig: { getSession: () => session },
      MaslogDB: { listClientBookings: async () => [{ id: 'BK1', date: '2099-01-01', status: 'confirmed', checkedInAt: status === 'checked_in' ? '2099-01-01T01:00:00Z' : null }] },
      document: { hidden: false, head: { appendChild() {} }, body: { appendChild() {} }, addEventListener() {},
        createElement(tag) {
          if (tag !== 'dialog') return element();
          const nodes = new Map();
          dialog = { ...element(), querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, element()); return nodes.get(selector); },
            querySelectorAll() { return [element(), element(), element()]; },
            showModal() { displayed = true; },
            close() { assert.equal(localStorage.getItem(`maslog_booking_${status === 'checked_in' ? 'check_in' : 'approval'}_seen_7_BK1`), '1'); },
          };
          return dialog;
        },
      },
      addEventListener() {},
    };
    context.window = context;
    vm.runInNewContext(fs.readFileSync('booking-notifications.js', 'utf8'), context);
    await new Promise((resolve) => setImmediate(resolve));
    return { dialog, displayed };
  }
  const first = await page();
  assert.equal(first.displayed, true);
  if (status === 'checked_in') assert.equal((await page()).displayed, false);
  first.dialog.querySelector('button').listeners.click();
  assert.equal((await page()).displayed, false);
});
}
