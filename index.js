import { createWalineWorker } from '@waline/worker';

const app = createWalineWorker();

async function normalizeCommentRequest(request) {
  const url = new URL(request.url);
  const isCommentRequest =
    request.method === 'POST' && (url.pathname === '/api/comment' || url.pathname === '/comment');

  if (!isCommentRequest) return request;

  try {
    const body = await request.clone().json();

    // QQ OAuth 可能返回空邮箱；省略 null 字段，让 Waline 按可选邮箱处理。
    if (body && body.mail === null) {
      delete body.mail;
      return new Request(request, { body: JSON.stringify(body) });
    }
  } catch {
    // 非 JSON 或无法读取时交给 Waline 原始处理逻辑。
  }

  return request;
}

export default {
  async fetch(request, env, ctx) {
    if (typeof env?.JWT_TOKEN !== 'string' || env.JWT_TOKEN.trim().length < 32) {
      return new Response('Configure JWT_TOKEN as a Worker secret (at least 32 characters).', {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    return app.fetch(await normalizeCommentRequest(request), env, ctx);
  },
};
