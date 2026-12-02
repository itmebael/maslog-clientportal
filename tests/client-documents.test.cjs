const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const document = { readyState: 'loading', addEventListener() {} };

function setup(uploadError) {
  const uploads = [];
  const inserts = [];
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'auth-uid', email: 'client@gmail.com' } } }),
      signOut: async () => {},
    },
    storage: { from(bucket) {
      assert.equal(bucket, 'client-documents');
      return { upload: async (path, blob, options) => {
        uploads.push({ path, blob, options });
        return { error: uploadError };
      } };
    } },
    from(table) {
      const query = {
        select() { return query; },
        eq() { return query; },
        maybeSingle: async () => ({ data: table === 'roles' ? { id: 2 } : null }),
        insert(record) { inserts.push({ table, record }); return query; },
        single: async () => ({ data: { id: 42 } }),
        then(resolve) { return Promise.resolve({ error: null }).then(resolve); },
      };
      return query;
    },
  };
  const context = { console, Date, fetch, document, crypto: { randomUUID }, MaslogConfig: {
    getClient: () => client, sha256: async () => 'hash',
  } };
  vm.runInNewContext(fs.readFileSync('maslog-db.js', 'utf8'), context);
  return { db: context.MaslogDB, uploads, inserts };
}

const payload = {
  email: 'client@gmail.com', gmailVerified: true, firstName: 'Client', lastName: 'Test',
  phone: '09123456789', password: 'Q7#mP2x!',
  address: {
    region: { code: '130000000', name: 'NCR' },
    province: { code: null, name: 'No province (independent city / NCR)' },
    city: { code: '137404000', name: 'Quezon City' },
    barangay: { code: '137404001', name: 'Test Barangay' },
  },
  selfie: 'data:image/jpeg;base64,AQID', validId: 'data:image/png;base64,AQID',
};

test('registration uploads both documents under Auth UID and persists bucket paths', async () => {
  const { db, uploads, inserts } = setup();
  await db.signUpClient(payload);
  assert.equal(uploads.length, 2);
  assert.match(uploads[0].path, /^auth-uid\/USR-.*-selfie-.*\.jpg$/);
  assert.match(uploads[1].path, /^auth-uid\/USR-.*-valid-id-.*\.png$/);
  assert.equal(uploads[0].options.upsert, false);
  assert.equal(uploads[0].options.contentType, 'image/jpeg');
  const profile = inserts.find(entry => entry.table === 'client_profiles').record;
  assert.equal(profile.selfie_path, uploads[0].path);
  assert.equal(profile.valid_id_path, uploads[1].path);
  const user = inserts.find(entry => entry.table === 'users').record;
  assert.equal(user.address_region, 'NCR');
  assert.equal(user.address_province_code, null);
  assert.equal(user.address_city_code, payload.address.city.code);
  assert.equal(user.address_barangay, 'Test Barangay');
});

test('incomplete address prevents uploads and account creation', async () => {
  const { db, uploads, inserts } = setup();
  await assert.rejects(db.signUpClient({ ...payload, address: null }), /complete address/);
  assert.equal(uploads.length, 0);
  assert.equal(inserts.length, 0);
});

test('storage rejection prevents account creation and surfaces the error', async () => {
  const { db, inserts } = setup({ message: 'Access denied' });
  await assert.rejects(db.signUpClient(payload), /Could not upload selfie: Access denied/);
  assert.equal(inserts.length, 0);
});

test('unsupported documents cannot be submitted', async () => {
  const { db, uploads, inserts } = setup();
  await assert.rejects(db.signUpClient({ ...payload, selfie: 'data:application/pdf;base64,AQID' }), /JPEG, PNG, or WebP/);
  assert.equal(uploads.length, 0);
  assert.equal(inserts.length, 0);
});

test('profile and booking retain account details and verification when document URLs cannot be signed', async () => {
  const profile = {
    user_id: 42, review_status: 'approved', gmail_verified: true,
    camera_verified: true, id_verified: true, selfie_path: 'private/selfie.jpg',
    valid_id_path: 'private/id.png',
  };
  const client = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: table === 'client_profiles' ? profile : { full_name: 'Client Test' } };
        },
      };
    },
    storage: { from: () => ({
      createSignedUrl: async () => ({ error: new Error('Object not found') }),
    }) },
  };
  const context = { document, MaslogConfig: { getSession: () => ({ userId: 42 }), getClient: () => client } };
  vm.runInNewContext(fs.readFileSync('maslog-db.js', 'utf8'), context);
  const db = context.MaslogDB;
  const user = await db.getCurrentClient();
  assert.equal(user.fullName, 'Client Test');
  assert.equal(user.selfie, '');
  assert.equal(user.idImage, '');
  assert.equal(db.isUserVerified(user), true);
  assert.equal(db.isUserVerified(await db.getCurrentClient({ includeDocuments: false })), true);
  profile.review_status = 'pending';
  assert.equal(db.isUserVerified(await db.getCurrentClient({ includeDocuments: false })), false);
  assert.match(fs.readFileSync('book-online.html', 'utf8'), /getCurrentClient\(\{ includeDocuments: false \}\)/);
});
