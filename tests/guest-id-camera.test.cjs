const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('Take Photo saves the ID to the selected senior guest and closes the camera', () => {
  const source = fs.readFileSync('book-online.html', 'utf8');
  const start = source.indexOf('    function renderGuestDetails()');
  const end = source.indexOf('    document.getElementById("entranceRows")', start);
  const handlers = {};
  const video = { videoWidth: 1920, videoHeight: 1080 };
  const status = { textContent: 'Required' };
  const nativeInput = { dataset: { type: 'senior', index: '1' } };
  const panel = { querySelector: () => video };
  const preview = { hidden: true }, image = {};
  const viewButton = {
    hidden: true,
    addEventListener: (event, handler) => { handlers.view = handler; },
    setAttribute(name, value) { this[name] = value; },
  };
  const row = { querySelector(selector) {
    if (selector === '.guest-id-preview') return preview;
    if (selector === '.guest-id-preview img') return image;
    if (selector === '.guest-id-view') return viewButton;
    if (selector === '.guest-id-native') return nativeInput;
    if (selector === '.guest-id-camera') return panel;
    if (selector === '.guest-id-status') return status;
    return { addEventListener: (event, handler) => { handlers[selector] = handler; } };
  } };
  const open = { closest: () => row, addEventListener() {} };
  const wrap = { querySelectorAll: (selector) => selector === '.guest-id-open' ? [open] : [] };
  let stopped = 0, drawn = false;
  const canvas = {
    getContext: () => ({ drawImage: (frame) => { assert.equal(frame, video); drawn = true; } }),
    toDataURL: () => 'data:image/jpeg;base64,captured',
  };
  const booking = { entrance: { adult: 1, senior: 2 }, guestDetails: { senior: [{ idData: 'existing' }, { idData: '' }] } };
  const messages = [];
  vm.runInNewContext(source.slice(start, end) + '\nrenderGuestDetails();', {
    booking, syncGuestDetails() {}, stopGuestIdCamera() { stopped++; },
    showToast: (message) => messages.push(message),
    document: { getElementById: () => wrap, createElement: () => canvas },
  });
  handlers['.guest-id-take']();
  assert.equal(drawn, true);
  assert.equal(canvas.width, 1200);
  assert.equal(canvas.height, 675);
  assert.equal(booking.guestDetails.senior[0].idData, 'existing');
  assert.equal(booking.guestDetails.senior[1].idData, 'data:image/jpeg;base64,captured');
  assert.equal(status.textContent, 'ID captured');
  assert.equal(viewButton.hidden, false);
  assert.equal(image.src, booking.guestDetails.senior[1].idData);
  handlers.view();
  assert.equal(preview.hidden, false);
  assert.equal(viewButton['aria-expanded'], 'true');
  handlers.view();
  assert.equal(preview.hidden, true);
  assert.equal(viewButton.textContent, 'View ID');
  assert.equal(stopped, 2);
  video.videoWidth = 0;
  handlers['.guest-id-take']();
  assert.match(messages[0], /Camera is starting/);
  assert.equal(stopped, 2);
});
