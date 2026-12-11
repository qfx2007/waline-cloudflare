import { createWalineWorker } from '@waline/worker';

const app = createWalineWorker();

const WALINE_EMOJI_URL = /(?:https?:)?\/\/unpkg\.com\/@waline\/emojis@[^\s"'<>]+/iu;

// 将 Waline 客户端提交的表情 HTML 转成 Markdown 图片，避免被 linkify 当作普通文本。
export function normalizeEmojiMarkdown(value) {
  if (typeof value !== 'string') return value;

  return value.replace(
    /<img\s+class=["“”']wl-emoji["“”']\s+src=["“”']((?:https?:)?\/\/unpkg\.com\/@waline\/emojis@[^\s"“”'<>]+)["“”']\s+alt=["“”']([^"“”'<>]+)["“”']\s*\/?>/giu,
    (_match, src, alt) => (WALINE_EMOJI_URL.test(src) ? `![${alt}](${src})` : _match),
  );
}

// 修复旧评论已经生成的“转义 img + 链接”结果，仅接受 Waline 官方表情 CDN 地址。
export function restoreRenderedEmoji(value) {
  if (typeof value !== 'string') return value;

  return value.replace(
    /&lt;img\s+class=“wl-emoji”\s+src=“<a href="((?:https?:)?\/\/unpkg\.com\/@waline\/emojis@[^"<>]+)">\1<\/a>”\s+alt=“([^”<>]+)”&gt;/giu,
    (_match, src, alt) => `<img class="wl-emoji" src="${src}" alt="${alt}">`,
  );
}

function normalizeEmojiInValue(value, transform) {
  if (typeof value === 'string') return transform(value);
  if (Array.isArray(value)) return value.map((item) => normalizeEmojiInValue(item, transform));
  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, normalizeEmojiInValue(child, transform)]),
  );
}

async function normalizeCommentRequest(request) {
  const url = new URL(request.url);
  const isCommentRequest =
    ['POST', 'PUT'].includes(request.method) &&
    (url.pathname === '/api/comment' || url.pathname === '/comment');

  if (!isCommentRequest) return request;

  try {
    const body = await request.clone().json();

    // OAuth 用户的邮箱、网址等资料可能为空；省略 null 字段，避免触发字符串校验。
    if (body && typeof body === 'object') {
      let changed = false;

      if (typeof body.comment === 'string') {
        const normalizedComment = normalizeEmojiMarkdown(body.comment);
        if (normalizedComment !== body.comment) {
          body.comment = normalizedComment;
          changed = true;
        }
      }

      for (const field of ['link', 'mail', 'nick', 'ua', 'at']) {
        if (body[field] === null) {
          delete body[field];
          changed = true;
        }
      }

      if (changed) {
        const headers = new Headers(request.headers);
        headers.delete('content-length');
        headers.delete('content-encoding');

        return new Request(request.url, {
          method: request.method,
          headers,
          body: JSON.stringify(body),
          redirect: request.redirect,
        });
      }
    }
  } catch {
    // 非 JSON 或无法读取时交给 Waline 原始处理逻辑。
  }

  return request;
}

function githubAvatarFromLink(link) {
  try {
    const url = new URL(link);
    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split('/').filter(Boolean);

    if (!['github.com', 'www.github.com'].includes(host) || parts.length !== 1) return '';
    if (!/^[a-z\d](?:[a-z\d-]*[a-z\d])?$/iu.test(parts[0])) return '';

    return `https://github.com/${parts[0]}.png`;
  } catch {
    return '';
  }
}

function addGitHubAvatars(value) {
  if (!value || typeof value !== 'object') return false;

  let changed = false;

  if (Array.isArray(value)) {
    for (const item of value) changed = addGitHubAvatars(item) || changed;
    return changed;
  }

  if (typeof value.link === 'string') {
    const avatar = githubAvatarFromLink(value.link);

    // 评论保留了旧头像时也要覆盖，确保 GitHub 链接对应到 GitHub 当前头像。
    if (avatar && value.avatar !== avatar) {
      value.avatar = avatar;
      changed = true;
    }
  }

  for (const child of Object.values(value)) changed = addGitHubAvatars(child) || changed;
  return changed;
}

async function addGitHubAvatarsToResponse(response) {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) return response;

  try {
    const payload = await response.clone().json();
    const normalizedPayload = normalizeEmojiInValue(payload, restoreRenderedEmoji);
    const avatarChanged = addGitHubAvatars(normalizedPayload);
    const emojiChanged = JSON.stringify(normalizedPayload) !== JSON.stringify(payload);
    if (!avatarChanged && !emojiChanged) return response;

    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(JSON.stringify(normalizedPayload), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return response;
  }
}

export default {
  async fetch(request, env, ctx) {
    if (typeof env?.JWT_TOKEN !== 'string' || env.JWT_TOKEN.trim().length < 32) {
      return new Response('Configure JWT_TOKEN as a Worker secret (at least 32 characters).', {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const response = await app.fetch(await normalizeCommentRequest(request), env, ctx);
    const url = new URL(request.url);

    if (
      ['GET', 'POST', 'PUT'].includes(request.method) &&
      (url.pathname === '/api/comment' || url.pathname === '/comment')
    ) {
      return addGitHubAvatarsToResponse(response);
    }

    return response;
  },
};
