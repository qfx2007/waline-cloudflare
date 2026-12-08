import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import worker from './index.js';

test('refuses requests without a configured signing secret', async () => {
  for (const token of [undefined, '', 'too-short', ' '.repeat(64)]) {
    const response = await worker.fetch(new Request('https://waline.example/'), {
      JWT_TOKEN: token,
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('serves the Waline home page with a configured signing secret', async () => {
  const response = await worker.fetch(new Request('https://waline.example/'), {
    JWT_TOKEN: randomBytes(32).toString('hex'),
  });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Waline/);
});
