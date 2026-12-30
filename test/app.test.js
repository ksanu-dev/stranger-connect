import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createApp } from '../server/app.js';

let app, base;
const sockets = [];
before(async () => {
  app = await createApp({ secret: 's'.repeat(40), authLimit: 1000, noMatchMs: 300, rematchMs: 0, graceMs: 100, admins: ['admin@x.com'] });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://localhost:${app.server.address().port}`;
});
after(async () => { sockets.forEach((s) => s.close()); await app.close(); });

async function call(client, path, method = 'GET', body) {
  const res = await fetch(base + '/api' + path, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'sc', cookie: client?.cookie || '' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
async function join(kind, data) {
  const res = await call(null, '/' + kind, 'POST', { adult: true, gender: 'other', password: 'password123', ...data });
  assert.equal(res.status, 200, res.body.error);
  const client = { cookie: res.cookie, user: res.body.user, events: [] };
  client.socket = io(base, { extraHeaders: { cookie: res.cookie }, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(client.socket);
  client.socket.onAny((name, value) => client.events.push({ name, value }));
  await new Promise((r, j) => { client.socket.on('connect', r); client.socket.on('connect_error', j); });
  client.send = (e, d = {}) => client.socket.timeout(3000).emitWithAck(e, d);
  client.next = async (name, check = () => true) => {
    for (let i = 0; i < 300; i++) {
      const at = client.events.findIndex((e) => e.name === name && check(e.value));
      if (at >= 0) return client.events.splice(at, 1)[0].value;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('Timed out waiting for ' + name);
  };
  return client;
}
const user = (name, gender = 'other') => join('signup', { email: name + '@x.com', username: name, gender });
async function pair(a, b) {
  await a.send('queue:join', { pref: 'any' });
  await b.send('queue:join', { pref: 'any' });
  const chat = await a.next('matched');
  await b.next('matched');
  return chat.cid;
}

test('auth: validation, age gate, CSRF header, login', async () => {
  const bad = { email: 'z@x.com', username: 'zed', password: 'password123', gender: 'male', adult: true };
  assert.equal((await call(null, '/signup', 'POST', { ...bad, adult: false })).status, 400);
  assert.equal((await call(null, '/signup', 'POST', { ...bad, password: 'short' })).status, 400);
  assert.equal((await call(null, '/signup', 'POST', bad)).status, 200);
  assert.equal((await call(null, '/signup', 'POST', bad)).status, 409);
  assert.equal((await call(null, '/login', 'POST', { email: 'z@x.com', password: 'nope' })).status, 401);
  assert.equal((await call(null, '/login', 'POST', { email: 'z@x.com', password: 'password123' })).status, 200);
  assert.equal((await fetch(base + '/api/logout', { method: 'POST' })).status, 403);
  assert.equal((await call(null, '/me')).status, 401);
  const stored = await app.db.users.one({ email: 'z@x.com' });
  assert.match(stored.passwordHash, /^\$2/);
});

test('matching respects gender preference; guests are limited; bot is labelled', async () => {
  const m = await join('guest', { gender: 'male' });
  const f = await join('guest', { gender: 'female' });
  await m.send('queue:join', { pref: 'male' });
  await f.send('queue:join', { pref: 'any' });
  await m.next('queue:nomatch');
  assert.equal(m.events.some((e) => e.name === 'matched'), false);
  await m.send('queue:join', { pref: 'female' });
  assert.equal((await m.next('matched')).peer.gender, 'female');
  for (const path of ['/friends', '/history']) assert.equal((await call(m, path)).status, 403);
  await m.send('bot:start');
  const bot = await m.next('matched', (c) => c.type === 'bot');
  assert.equal(bot.peer.username, 'AI Bot');
  await f.next('chat:ended');
  await m.send('chat:send', { cid: bot.cid, text: 'hello' });
  await m.next('chat:msg', (e) => e.message.from === 'bot');
});

test('chat, status, typing, rating, friends, history, reconnect, block', async () => {
  const a = await user('alice', 'female');
  const b = await user('bobby', 'male');
  const c = await user('carol');
  const cid = await pair(a, b);
  assert.equal((await call(c, '/friends/request', 'POST', { userId: a.user.id })).status, 403);
  await a.send('chat:typing', { cid, on: true });
  await b.next('chat:typing');
  const sent = await a.send('chat:send', { cid, text: 'hi bob' });
  await b.next('chat:msg');
  await b.send('chat:delivered', { cid, id: sent.id });
  await a.next('chat:status', (s) => s.status === 'delivered');
  await b.send('chat:read', { cid });
  await a.next('chat:status', (s) => s.status === 'read');
  assert.match((await a.send('chat:send', { cid, text: 'see www.spam.com' })).error, /friends/);
  assert.match((await c.send('chat:send', { cid, text: 'intrude' })).error, /no longer/);
  assert.equal((await call(a, '/ratings', 'POST', { cid, stars: 5 })).status, 400);
  await b.send('chat:send', { cid, text: 'hi alice' });
  assert.equal((await call(a, '/ratings', 'POST', { cid, stars: 5 })).status, 200);
  assert.equal((await call(c, '/ratings', 'POST', { cid, stars: 1 })).status, 403);

  assert.equal((await call(a, '/friends/request', 'POST', { userId: b.user.id })).status, 200);
  await b.next('notify');
  assert.equal((await call(a, '/friends/accept', 'POST', { userId: b.user.id })).status, 404);
  assert.equal((await call(b, '/friends/accept', 'POST', { userId: a.user.id })).status, 200);
  const list = (await call(a, '/friends')).body;
  assert.equal(list.friends[0].username, 'bobby');
  assert.equal(list.friends[0].email, undefined);

  await a.send('chat:end', { cid });
  await b.next('chat:ended');
  let history = (await call(a, '/history')).body.chats;
  assert.equal(history.length, 1);
  assert.equal((await call(a, '/history/' + cid)).body.messages.length, 2);
  assert.equal((await call(c, '/history/' + cid)).status, 404);
  assert.equal((await call(a, '/dashboard')).body.reconnect.length, 1);

  await a.send('chat:open', { userId: b.user.id });
  const direct = await a.next('matched', (x) => x.type === 'friend');
  await a.send('chat:send', { cid: direct.cid, text: 'friend message' });
  await b.send('chat:open', { userId: a.user.id });
  assert.equal((await b.next('matched', (x) => x.type === 'friend')).messages.length, 1);

  assert.equal((await call(a, '/history/' + cid, 'DELETE')).status, 200);
  history = (await call(a, '/history')).body.chats;
  assert.equal(history.some((h) => h.cid === cid), false);
  assert.equal((await call(b, '/history')).body.chats.some((h) => h.cid === cid), true);
  assert.equal((await call(a, '/history', 'DELETE')).status, 200);
  assert.equal((await call(a, '/history')).body.chats.length, 0);

  assert.equal((await call(a, '/friends/remove', 'POST', { userId: b.user.id })).status, 200);
  assert.equal((await call(a, '/block', 'POST', { userId: b.user.id })).status, 200);
  assert.equal((await call(a, '/friends')).body.blocked.length, 1);
  assert.match((await b.send('chat:open', { userId: a.user.id })).error, /not available/);
  await a.send('queue:join', { pref: 'any' });
  await b.send('queue:join', { pref: 'any' });
  await a.next('queue:nomatch');
  await a.send('queue:leave'); await b.send('queue:leave');
  assert.equal((await call(a, '/unblock', 'POST', { userId: b.user.id })).status, 200);
});

test('reconnect invite needs consent', async () => {
  const a = await user('dina');
  const b = await user('evan');
  const cid = await pair(a, b);
  await a.send('chat:send', { cid, text: 'hey' });
  await a.send('chat:end', { cid });
  assert.equal((await a.send('chat:open', { userId: b.user.id })).invited, true);
  await b.next('invite');
  await b.send('invite:answer', { from: a.user.id, accept: true });
  await a.next('matched', (x) => x.type === 'friend');
});

test('profile, rate limit, reports, moderation, account deletion', async () => {
  const boss = await join('signup', { email: 'admin@x.com', username: 'boss' });
  const bad = await user('troll');
  const a = await user('fiona');
  const profile = { username: 'fiona2', gender: 'female', bio: 'hi', avatar: '🐼', privacy: { showOnline: false } };
  assert.equal((await call(a, '/profile', 'PUT', profile)).body.user.username, 'fiona2');
  assert.equal((await call(a, '/profile', 'PUT', { ...profile, username: 'troll' })).status, 409);
  const cid = await pair(a, bad);
  const results = [];
  for (let i = 0; i < 10; i++) results.push(await bad.send('chat:send', { cid, text: 'msg ' + i }));
  assert.match(results.at(-1).error, /too fast/);
  await a.send('user:report', { cid, reason: 'spam', details: 'flooding' });
  await bad.next('chat:ended');
  assert.equal((await call(a, '/admin/reports')).status, 403);
  const { reports } = (await call(boss, '/admin/reports')).body;
  assert.equal(reports[0].againstName, 'troll');
  assert.equal((await call(boss, '/admin/reports/' + reports[0].id, 'POST', { action: 'suspend' })).status, 200);
  assert.equal((await call(bad, '/me')).status, 401);
  assert.equal((await call(a, '/account', 'DELETE', { password: 'wrong' })).status, 403);
  assert.equal((await call(a, '/account', 'DELETE', { password: 'password123' })).status, 200);
  assert.equal((await call(a, '/me')).status, 401);
  assert.equal(await app.db.users.one({ email: 'fiona@x.com' }), null);
});
