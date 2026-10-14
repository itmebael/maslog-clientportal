const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

class Element {
  constructor() { this.children = []; this.events = {}; this.clientWidth = 300; this.scrollLeft = 0; this.classList = { add() {} }; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren() { this.children = []; }
  setAttribute() {}
  addEventListener(name, handler) { this.events[name] = handler; }
  scrollTo({ left }) { this.scrollLeft = left; }
}
function gallery(images) {
  const context = { window: {}, document: { createElement: () => new Element() } };
  vm.runInNewContext(fs.readFileSync('booking-gallery.js', 'utf8'), context);
  const container = new Element();
  context.window.MaslogBookingGallery.mount(container, images, 'Kubo A');
  return container;
}
test('gallery shows all photos and supports arrows, keyboard and swiping', () => {
  const images = Array.from({ length: 7 }, (_, i) => `https://example.com/${i}.jpg`);
  const [track, controls] = gallery(images).children;
  assert.deepEqual(track.children.map((slide) => slide.children[0].src), images);
  const [previous, counter, next] = controls.children;
  assert.equal(previous.disabled, true);
  next.events.click();
  assert.equal(track.scrollLeft, 300);
  assert.equal(counter.textContent, '2 / 7');
  track.events.keydown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(counter.textContent, '3 / 7');
  track.scrollLeft = 1800;
  track.events.scroll();
  assert.equal(counter.textContent, '7 / 7');
  assert.equal(next.disabled, true);
  previous.events.click();
  assert.equal(counter.textContent, '6 / 7');
});
test('missing, single and broken photos have usable states', () => {
  assert.equal(gallery([]).children[0].textContent, 'No property photos available');
  const single = gallery(['one.jpg']);
  assert.equal(single.children.length, 1);
  const slide = single.children[0].children[0];
  slide.children[0].events.error();
  assert.equal(slide.textContent, 'Photo 1 is unavailable');
});
