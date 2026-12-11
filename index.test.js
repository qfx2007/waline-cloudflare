import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import worker, { normalizeEmojiMarkdown, restoreRenderedEmoji } from './index.js';

test('normalizes Waline emoji HTML before Markdown rendering', () => {
  const input = '<img class="wl-emoji" src="//unpkg.com/@waline/emojis@1/weibo/weibo_smile.png" alt="weibo_smile">';
  assert.equal(normalizeEmojiMarkdown(input), '![weibo_smile](//unpkg.com/@waline/emojis@1/weibo/weibo_smile.png)');
});

test('restores emoji HTML in comments rendered by older deployments', () => {
  const input = '&lt;img class=“wl-emoji” src=“<a href="//unpkg.com/@waline/emojis@1/weibo/weibo_smile.png">//unpkg.com/@waline/emojis@1/weibo/weibo_smile.png</a>” alt=“weibo_smile”&gt;';
  assert.equal(
    restoreRenderedEmoji(input),
    '<img class="wl-emoji" src="//unpkg.com/@waline/emojis@1/weibo/weibo_smile.png" alt="weibo_smile">',
  );
});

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
