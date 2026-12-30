import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafePublicImageUrl,
  parseBodyObject,
  handleStatus,
  handleGeneratePrompt,
  handleTestPrompt,
  handleReversePrompt,
  type ApiResponseLike,
} from './prompt-engine.js';

function createMockRes() {
  const state: {
    statusCode: number;
    body: unknown;
    headers: Record<string, string | string[]>;
    ended: boolean;
  } = {
    statusCode: 200,
    body: undefined,
    headers: {},
    ended: false,
  };

  const res: ApiResponseLike = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
    setHeader(name: string, value: string | string[]) {
      state.headers[name] = value;
      return res;
    },
    end() {
      state.ended = true;
      return res;
    },
  };

  return { res, state };
}

test('isSafePublicImageUrl allows valid public http/https URLs and blocks private/internal targets', () => {
  assert.equal(isSafePublicImageUrl('https://images.unsplash.com/photo-12345.jpg'), true);
  assert.equal(isSafePublicImageUrl('http://example.com/render.png'), true);

  const blocked = [
    'http://localhost:3000/secret',
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/internal.png',
    'http://172.16.5.10/test.png',
    'http://192.168.1.2/cam.jpg',
    'http://[::1]/loopback.png',
    'http://[fe80::1]/linklocal.png',
    'http://2130706433/int-ip.png',
    'http://0x7f000001/hex-ip.png',
    'https://user:pass@example.com/img.png',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'not-a-url',
  ];

  for (const url of blocked) {
    assert.equal(isSafePublicImageUrl(url), false, `Expected blocked URL: ${url}`);
  }
});

test('parseBodyObject handles objects, JSON strings, empty values, and rejects invalid JSON', () => {
  assert.deepEqual(parseBodyObject({ a: 1 }), { a: 1 });
  assert.deepEqual(parseBodyObject('{"input":"hi"}'), { input: 'hi' });
  assert.deepEqual(parseBodyObject(''), {});
  assert.deepEqual(parseBodyObject(undefined), {});
  assert.equal(parseBodyObject('{bad json'), null);
  assert.equal(parseBodyObject(['array']), null);
});

test('handleStatus responds 200 on GET and 405 on POST', async () => {
  const ok = createMockRes();
  await handleStatus({ method: 'GET' }, ok.res);
  assert.equal(ok.state.statusCode, 200);
  assert.equal((ok.state.body as any).status, 'online');

  const wrong = createMockRes();
  await handleStatus({ method: 'POST' }, wrong.res);
  assert.equal(wrong.state.statusCode, 405);
  assert.equal(wrong.state.headers['Allow'], 'GET');
});

test('handleGeneratePrompt validates input and synthesizes structured prompt without API key', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const empty = createMockRes();
    await handleGeneratePrompt({ method: 'POST', body: { input: '   ' } }, empty.res);
    assert.equal(empty.state.statusCode, 400);

    const valid = createMockRes();
    await handleGeneratePrompt(
      {
        method: 'POST',
        body: { input: 'Build a TypeScript security reviewer', targetModel: 'claude-3-7-sonnet' },
      },
      valid.res
    );
    assert.equal(valid.state.statusCode, 200);
    const body = valid.state.body as any;
    assert.equal(body.targetModel, 'claude-3-7-sonnet');
    assert.ok(body.fullPrompt.length > 50);
    assert.ok(body.metrics.tokenCount > 10);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('handleTestPrompt rejects empty payloads and runs deterministic dry run', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const empty = createMockRes();
    await handleTestPrompt({ method: 'POST', body: {} }, empty.res);
    assert.equal(empty.state.statusCode, 400);

    const ok = createMockRes();
    await handleTestPrompt(
      { method: 'POST', body: { systemInstruction: 'Return JSON only.', testInput: 'sample' } },
      ok.res
    );
    assert.equal(ok.state.statusCode, 200);
    assert.ok(String((ok.state.body as any).output).includes('TEST COMPLETED SUCCESSFULLY'));
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('handleReversePrompt blocks unsafe URLs and classifies explicit asset types cleanly', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const ssrf = createMockRes();
    await handleReversePrompt(
      { method: 'POST', body: { imageUrl: 'http://169.254.169.254/latest/meta-data/' } },
      ssrf.res
    );
    assert.equal(ssrf.state.statusCode, 400);

    const ui = createMockRes();
    await handleReversePrompt(
      {
        method: 'POST',
        body: {
          imageData: 'data:image/png;base64,iVBORw0KGgo=',
          assetType: '3d-model',
          targetModel: 'flux-midjourney',
        },
      },
      ui.res
    );
    assert.equal(ui.state.statusCode, 200);
    assert.equal((ui.state.body as any).detectedDomain, '3D Spatial Modeling & Hard-Surface Rendering');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});
