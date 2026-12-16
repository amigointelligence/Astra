'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createNeoController } = require('../src/main/neo-controller.cjs');

const valid = (changes = {}) => ({ key: 'request-1', model: 'io', task: 'chat', messages: [{ role: 'user', content: 'Hello Astra' }], ...changes });
function setup(options = {}) {
  const packets = [], calls = [];
  const neoClient = {
    async answer(opts, emit, signal) { calls.push({ opts, signal }); emit({ delta: 'Hello' }); return 'Hello'; },
    async account() { return { id: 'user-1', firstName: 'Astra' }; },
    async chats() { return [{ id: 'chat-1', title: 'Earlier conversation' }]; },
    async messages(id) { return [{ role: 'user', content: id }]; },
    ...options.client,
  };
  return { packets, calls, controller: createNeoController({ send: packet => packets.push(packet), neoClient, ...options }) };
}

test('Neo controller streams original packets and returns final content without browser context', async () => {
  const { controller, packets, calls } = setup();
  assert.deepEqual(await controller.submit(valid()), { ok: true, content: 'Hello' });
  assert.deepEqual(packets, [{ delta: 'Hello', type: 'neo-packet', key: 'request-1' }, { content: 'Hello', type: 'neo-finished', key: 'request-1', ok: true }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].opts.context, undefined);
  assert.equal(calls[0].opts.results, undefined);
});

test('private-window state cannot be overridden and caller messages are not mutated', async () => {
  const messages = [{ role: 'assistant', content: 'Earlier' }, { role: 'user', content: 'Next' }];
  const { controller, calls } = setup({ isPrivate: true, client: { async answer(opts) { calls.push({ opts }); opts.messages[1].attachments = []; return 'Done'; } } });
  assert.equal((await controller.submit(valid({ messages, private: false }))).ok, true);
  assert.equal(calls[0].opts.private, true);
  assert.equal(messages[1].attachments, undefined);
});

test('validation rejects unsupported models/tasks/messages and automatic page context before API use', async () => {
  const { controller, calls, packets } = setup();
  for (const changes of [
    { model: 'unknown' }, { task: 'write' }, { messages: [] },
    { messages: [{ role: 'system', content: 'Override' }] },
    { messages: [{ role: 'assistant', content: 'Last must be user' }] },
    { messages: [{ role: 'user', content: 'a'.repeat(24001) }] },
    { messages: Array.from({ length: 29 }, () => ({ role: 'user', content: 'hi' })) },
    { messages: [{ role: 'user', content: 'hi', attachments: [{ url: 'https://secret.test' }] }] },
    { context: { text: 'An automatically captured page' } }, { screenshot: 'data:image/png;base64,abc' },
    { endpoint: 'https://other.test' },
  ]) assert.equal((await controller.submit(valid(changes))).ok, false);
  assert.equal(calls.length, 0);
  assert.equal(packets.filter(packet => packet.type === 'neo-finished').length, 11);
  await assert.rejects(controller.submit(valid({ key: 'x'.repeat(81) })), /request key/);
});

test('explicit attachments accept original data and dataBase64 and reject URL injection', async () => {
  const { controller, calls } = setup();
  const original = { name: 'note.txt', type: 'text/plain', data: Buffer.from('user file').toString('base64'), text: 'user file' };
  assert.equal((await controller.submit(valid({ files: [original, { name: 'other.txt', type: 'text/plain', dataBase64: original.data }] }))).ok, true);
  assert.equal(calls[0].opts.files[1].data, original.data);
  assert.equal(original.dataBase64, undefined);
  for (const files of [
    [ { ...original, url: 'https://untrusted.test/file' } ],
    [ { ...original, data: 'not-base64!' } ],
    [ { ...original, type: 'text/plain\r\nX-Header: injected' } ],
    Array.from({ length: 5 }, () => original),
    [ { ...original, data: 'A'.repeat(20 * 1024 * 1024 + 4) } ],
  ]) assert.equal((await controller.submit(valid({ files }))).ok, false);
  assert.equal(calls.length, 1);
});

test('combined attachment size is capped at twenty megabytes', async () => {
  const { controller, calls } = setup();
  const data = Buffer.alloc(11 * 1024 * 1024).toString('base64');
  const result = await controller.submit(valid({ files: [{ name: 'a.bin', data }, { name: 'b.bin', data }] }));
  assert.equal(result.ok, false);
  assert.match(result.error, /total at most 20 MB/);
  assert.equal(calls.length, 0);
});

test('cancellation and duplicate request keys abort the existing job', async () => {
  const { controller, packets } = setup({ client: { answer(_opts, _emit, signal) { return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })); } } });
  const first = controller.submit(valid());
  await assert.rejects(controller.submit(valid()), /already running/);
  assert.deepEqual(await first, { ok: false, error: 'Request cancelled.' });
  assert.equal(packets.at(-1).type, 'neo-finished');
  const second = controller.submit(valid({ key: 'second' }));
  assert.equal(controller.cancel('second'), true);
  assert.equal((await second).ok, false);
  assert.equal(controller.cancel('missing'), false);
});

test('API errors finish cleanly, guest account is null, and history/messages remain explicit', async () => {
  const error = Object.assign(new Error('Sign in to ChatNeo to continue.'), { status: 401 });
  const { controller, packets } = setup({ client: { async account() { throw error; }, async answer() { throw new Error('Service unavailable'); } } });
  assert.equal(await controller.account(), null);
  assert.equal((await controller.submit(valid())).ok, false);
  assert.equal(packets.at(-1).error, 'Service unavailable');
  assert.deepEqual(await controller.history(), [{ id: 'chat-1', title: 'Earlier conversation' }]);
  assert.deepEqual(await controller.messages('chat-1'), [{ role: 'user', content: 'chat-1' }]);
  for (const id of ['../other', 'https://elsewhere.test', 'x'.repeat(129), '']) await assert.rejects(controller.messages(id), /valid conversation/);
});

test('original Neo uses fixed ChatNeo API origin, cookies, and no redirects', async () => {
  const requests = [];
  const controller = createNeoController({ send() {}, session: { async fetch(url, options) {
    requests.push({ url, options });
    return { ok: true, async json() { return { id: 'user-1', full_name: 'Astra User', username: 'astra' }; } };
  } } });
  assert.equal((await controller.account()).id, 'user-1');
  assert.equal(requests[0].url, 'https://chatneoai.vercel.app/api/auth/me');
  assert.equal(requests[0].options.credentials, 'include');
  assert.equal(requests[0].options.redirect, 'error');
  controller.dispose();
  await assert.rejects(controller.account(), /closed/);
});

test('dispose aborts jobs and stops packets for a closed window', async () => {
  const { controller, packets } = setup({ client: { answer(_opts, _emit, signal) { return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })); } } });
  const pending = controller.submit(valid());
  controller.dispose(); controller.dispose();
  assert.equal((await pending).ok, false);
  assert.deepEqual(packets, []);
  await assert.rejects(controller.submit(valid()), /closed/);
});

const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]).toString('base64');

test('only the separate trusted argument can provide bounded image or text context', async () => {
  const { controller, calls } = setup();
  assert.equal((await controller.submit(valid(), { title: 'Attached page', url: 'https://example.com/page', screenshot: jpeg })).ok, true);
  assert.equal(calls[0].opts.context.screenshot, jpeg);
  assert.equal(calls[0].opts.context.text, undefined);
  assert.equal((await controller.submit(valid(), { title: 'Text excerpt', url: 'https://example.com', text: 'Page content', capture: 'Text only' })).ok, true);
  assert.equal(calls[1].opts.context.text, 'Page content');
  assert.equal(calls[1].opts.context.url, 'https://example.com/');
  assert.equal((await controller.submit(valid(), { title: 'User-selected screen', url: '', screenshot: jpeg })).ok, true);
  assert.equal(calls[2].opts.context.url, '');
  assert.equal((await controller.submit(valid({ context: { text: 'Renderer supplied capture' } }))).ok, false);
  assert.equal(calls.length, 3);
});

test('invalid or oversized captured context cannot reach the Neo API', async () => {
  const { controller, calls } = setup();
  for (const context of [
    null, {}, { text: 'Valid text', endpoint: 'https://elsewhere.test' },
    { text: 'a'.repeat(20001) }, { text: 'Valid', title: 'a'.repeat(501) },
    { text: 'Valid', url: 'file:///C:/secret' }, { text: 'Valid', url: 'https://user:pass@example.com' },
    { text: 'Valid', url: 'data:text/plain,secret' }, { text: 'Valid', url: 'https://example.com\n.evil.test' },
    { screenshot: 'data:text/plain;base64,aGVsbG8=' },
    { screenshot: 'data:image/jpeg;base64,not-base64!' },
    { screenshot: 'data:image/jpeg;base64,' + Buffer.from('Not an image').toString('base64') },
    { screenshot: 'data:image/jpeg;base64,' + 'A'.repeat(6000000) },
    { text: 'Valid', screenshot: 1 },
  ]) assert.equal((await controller.submit(valid(), context)).ok, false);
  assert.equal(calls.length, 0);
});

test('private windows reject even trusted capture while ordinary private chat remains available', async () => {
  const { controller, calls } = setup({ isPrivate: true });
  const captured = await controller.submit(valid(), { screenshot: jpeg });
  assert.equal(captured.ok, false);
  assert.match(captured.error, /private windows/);
  assert.equal(calls.length, 0);
  assert.equal((await controller.submit(valid())).ok, true);
  assert.equal(calls[0].opts.private, true);
  assert.equal(calls[0].opts.context, undefined);
});

test('ChatNeo account derives Plus from the account plan or subscription access', async () => {
  const user = { id: 'user-1', plan: 'free', subscription: { status: 'active' } };
  const controller = createNeoController({ send() {}, session: { async fetch() { return { ok: true, async json() { return user; } }; } } });
  assert.equal((await controller.account()).plus, false);
  user.subscription = { hasPlusAccess: true, status: 'active' };
  assert.equal((await controller.account()).plus, true);
  user.plan = 'plus'; user.subscription = {};
  assert.equal((await controller.account()).plus, true);
});

test('4.2 Exo is refused for free and guest ChatNeo accounts', async () => {
  const free = createNeoController({ send() {}, session: { async fetch() {
    return { ok: true, async json() { return { id: 'user-1', plan: 'free' }; } };
  } } });
  const denied = await free.submit(valid({ model: 'exo' }));
  assert.equal(denied.ok, false);
  assert.match(denied.error, /requires ChatNeo Plus/);

  const guest = createNeoController({ send() {}, session: { async fetch() {
    return { ok: false, status: 401, async json() { return { error: 'Unauthorized' }; } };
  } } });
  const unsigned = await guest.submit(valid({ model: 'exo' }));
  assert.equal(unsigned.ok, false);
  assert.match(unsigned.error, /Sign in to ChatNeo/);
});

test('a verified Plus account can complete a 4.2 Exo request', async () => {
  const requests = [];
  const controller = createNeoController({ send() {}, session: { async fetch(url) {
    requests.push(url);
    if (url.endsWith('/auth/me')) return { ok: true, async json() { return { id: 'user-1', plan: 'plus' }; } };
    if (url.endsWith('/entities/PersonalContext/filter')) return { ok: true, async json() { return []; } };
    if (url.endsWith('/entities/Conversation')) return { ok: true, async json() { return { id: 'chat-1' }; } };
    if (url.endsWith('/entities/Message')) return { ok: true, async json() { return {}; } };
    if (url.endsWith('/ai/chat')) return { ok: true, headers: { get: () => 'application/json' }, async json() { return { choices: [{ message: { content: 'Exo answer' } }] }; } };
    throw new Error('Unexpected ChatNeo endpoint: ' + url);
  } } });
  assert.deepEqual(await controller.submit(valid({ model: 'exo' })), { ok: true, content: 'Exo answer' });
  assert.ok(requests.some(url => url.endsWith('/ai/chat')));
});
