const assert = require('node:assert/strict');
const vm = require('node:vm');
const test = require('node:test');
const source = file => require('node:fs').readFileSync(require.resolve('../' + file), 'utf8');

test('legacy creation time, concurrent additions, deletion and clear', async () => {
  const db = { queue: [
    { id: '200-b', addedAt: 1, url: 'https://example.org/b' },
    { id: '100-a', addedAt: 2, read: true, url: 'https://example.org/a' }
  ] };
  const local = {
    get: async defaults => structuredClone({ ...defaults, ...db }),
    set: async values => Object.assign(db, structuredClone(values))
  };
  const js = source('background.js');
  const ctx = vm.createContext({ chrome: { storage: { local } }, URL,
    normalizeUrl: s => s, cleanPageTitle: s => s,
    refreshIconsForQueue() {}, updateBadge() {} });
  vm.runInContext(js.slice(0, js.indexOf('async function getPending')) +
    js.slice(js.indexOf('let additions ='), js.indexOf('async function openItemById')), ctx);
  await ctx.getState();
  assert.deepEqual(db.queue.map(i => i.serial), [2, 1]);
  const add = n => ctx.enqueue({ url: 'https://example.org/' + n, title: 'Example', fetchTitle: false });
  await Promise.all([add(3), add(4)]);
  assert.deepEqual(db.queue.map(i => i.serial), [2, 3, 4, 1]);
  await ctx.setQueue(db.queue.filter(i => i.serial !== 4));
  assert.equal((await add(5)).item.serial, 5);
  await ctx.setQueue([]);
  assert.equal((await add(6)).item.serial, 6);
});

test('stable shuffle and descending restore', () => {
  const button = {};
  const store = new Map();
  const ctx = vm.createContext({ document: { getElementById: () => button },
    localStorage: { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) } });
  vm.runInContext(source('popup.js').split('function setView')[0], ctx);
  const ids = [1, 3, 2];
  const shuffled = ctx.shuffleIds(ids.slice());
  assert.notDeepEqual(shuffled, ids);
  store.set(ctx.orderKey(), JSON.stringify(shuffled));
  const items = ids.map(id => ({ id, serial: id }));
  ctx.applyOrder(items);
  assert.equal(button.textContent, '顺序排列');
  assert.deepEqual(items.map(i => i.id), shuffled);
  ctx.applyOrder(items.reverse());
  assert.deepEqual(items.map(i => i.id), shuffled);
  store.set(ctx.orderKey(), 'serial');
  ctx.applyOrder(items);
  assert.equal(button.textContent, '随机排列');
  assert.deepEqual(items.map(i => i.id), [3, 2, 1]);
});
