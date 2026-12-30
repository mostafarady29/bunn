'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const start = require('./server.cjs');

async function main() {
  const server = start(0, true);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
  // 1) Page is served and the inline script parses.
  const page = await (await fetch(origin)).text();
  assert.match(page, /بنّ • نقطة البيع/);
  new Function(page.split('<script>')[1].split('</script>')[0]);

  // 2) Health check.
  const health = await fetch(`${origin}/healthz`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).app, 'bunn');

  async function api(data, status = 200, headers = {}) {
    const r = await fetch(`${origin}/api`, data
      ? { method: 'POST', headers: { origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) }
      : {});
    assert.equal(r.status, status);
    return r.json();
  }

  // 3) CSRF / content-type guards.
  await api({}, 403, { origin: 'https://evil.example' });
  await api({}, 403, { 'Content-Type': 'text/plain' });
  await api({}, 400);

  // 4) Seed data: 9 drinks with ascending stock.
  const initial = await api();
  assert.equal(initial.items.length, 9);
  assert.deepEqual(initial.items.map((i) => i.stock), [12, 13, 14, 15, 16, 17, 18, 19, 20]);
  assert.deepEqual(initial.sales, []);

  // 5) A sale exceeding stock is rejected and leaves the state untouched.
  await api({ cart: [[0, 2], [1, 99]] }, 400);
  assert.deepEqual(await api(), initial);

  // 6) Valid checkout decrements stock, computes the total, and stores receipt lines.
  const sale = await api({ cart: [[0, 2], [1, 1]] });
  assert.equal(sale.sales.length, 1);
  assert.equal(sale.sales[0].total, 270);
  assert.deepEqual(sale.sales[0].lines, [
    { name: 'لاتيه مثلّج', n: 2, price: 95 },
    { name: 'كابتشينو', n: 1, price: 80 },
  ]);
  assert.equal(sale.items[0].stock, 10);
  assert.equal(sale.items[1].stock, 12);

  // 7) Empty / malformed carts are rejected.
  await api({ cart: [] }, 400);
  await api({ cart: [[0, 0]] }, 400);
  await api({ cart: [[0, 1.5]] }, 400);

  // 8) Restock adds 5 units; unknown ids are rejected.
  const restocked = await api({ refill: 0 });
  assert.equal(restocked.items[0].stock, 15);
  await api({ refill: 99 }, 400);

    console.log('Bunn PASS');
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
