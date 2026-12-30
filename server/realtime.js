import { randomUUID } from 'node:crypto';
import { botReply } from './bot.js';
import { clean, fail, hasLink, limiter, str, oneOf } from './validate.js';
import { pairKey } from './social.js';

const REASONS = ['harassment', 'sexual', 'underage', 'spam', 'other'];
export const BOT = { id: 'bot', username: 'AI Bot', avatar: '🤖', online: true, gender: 'bot', bio: 'Automated AI chat' };

export function makeRealtime(io, { db, auth, config, state }) {
  const { online, social } = state;
  const queue = new Map();   // userId -> {user, pref, timer}
  const live = new Map();    // cid -> {id, type, members, users, messages, ended}
  const active = new Map();  // userId -> cid of their current random/bot chat
  const skipped = new Map(); // pairKey -> time, to avoid instant rematches
  const invites = new Map(); // "from:to" -> expiry
  const grace = new Map();
  const msgLimit = limiter(config.msgLimit, 10000);
  const actionLimit = limiter(40, 60000);

  const emit = (uid, event, data) => io.to('u:' + uid).emit(event, data);
  const isOnline = (uid) => online.has(uid);
  const inQueue = (uid) => queue.get(uid);
  const unqueue = (uid) => { clearTimeout(queue.get(uid)?.timer); queue.delete(uid); };

  // What `viewerId` is allowed to know about the other person in a chat.
  async function peerView(user, viewerId) {
    if (user.id === 'bot') return BOT;
    if (user.guest) return { id: user.id, username: user.username, avatar: user.avatar, gender: user.gender, guest: true, online: isOnline(user.id) };
    const u = await social.get(user.id);
    if (!u) return { id: user.id, username: 'Deleted user', avatar: '👤', online: false };
    return { ...(await social.publicUser(u)), friend: await social.areFriends(viewerId, user.id) };
  }
  const view = async (chat, uid) => ({
    cid: chat.id, type: chat.type, pref: chat.prefs?.[uid],
    peer: await peerView(chat.users.find((u) => u.id !== uid), uid),
    messages: chat.messages.slice(-200),
  });

  async function end(cid, byId, reason = 'The other person left the chat.') {
    const chat = live.get(cid);
    if (!chat || chat.ended) return;
    chat.ended = true;
    for (const m of chat.members) {
      if (active.get(m) === cid) active.delete(m);
      emit(m, 'chat:ended', { cid, reason: m === byId ? 'You ended this chat.' : reason });
    }
    if (chat.type === 'random') skipped.set(pairKey(...chat.members), Date.now());
    // Kept briefly so people can still report or block after it ends.
    setTimeout(() => live.delete(cid), 10 * 60000).unref();
  }
  const leaveActive = async (uid) => { if (active.has(uid)) await end(active.get(uid), uid); };

  async function start(type, users, extra = {}) {
    const chat = { id: randomUUID(), type, users, members: users.map((u) => u.id), messages: [], ...extra };
    live.set(chat.id, chat);
    for (const u of users) {
      if (u.id === 'bot') continue;
      unqueue(u.id);
      active.set(u.id, chat.id);
    }
    for (const u of users) if (u.id !== 'bot') emit(u.id, 'matched', await view(chat, u.id));
    return chat;
  }

  const wants = (pref, gender) => pref === 'any' || pref === gender;
  let matching = Promise.resolve();
  const matchNow = () => (matching = matching.then(async () => {
    for (const [aid, a] of queue) {
      for (const [bid, b] of queue) {
        if (aid === bid || !queue.has(aid) || !queue.has(bid)) continue;
        if (!wants(a.pref, b.user.gender) || !wants(b.pref, a.user.gender)) continue;
        if (a.user.blocked.includes(bid) || b.user.blocked.includes(aid)) continue;
        if (Date.now() - (skipped.get(pairKey(aid, bid)) || 0) < config.rematchMs) continue;
        queue.delete(aid); queue.delete(bid); clearTimeout(a.timer); clearTimeout(b.timer);
        await start('random', [a.user, b.user], { prefs: { [aid]: a.pref, [bid]: b.pref } });
        break;
      }
    }
  }).catch((e) => console.error(e)));
  const sweep = setInterval(matchNow, 3000); sweep.unref();

  // A friend/reconnect chat is one persistent conversation per pair.
  async function direct(me, other) {
    let conv = (await db.conversations.find({ members: me.id })).find((c) => c.type === 'friend' && c.members.includes(other._id));
    conv ||= await db.conversations.insert({
      type: 'friend', members: [me.id, other._id], lastText: '', lastAt: Date.now(), hiddenFor: [], clearedAt: {},
      snap: { [me.id]: { username: me.username, avatar: me.avatar }, [other._id]: { username: other.username, avatar: other.avatar } },
    });
    const since = conv.clearedAt?.[me.id] || 0;
    const saved = (await db.messages.find({ cid: conv._id })).filter((m) => m.at > since).sort((x, y) => x.at - y.at);
    const chat = {
      id: conv._id, type: 'friend', members: conv.members,
      users: [me, { id: other._id, guest: false }],
      messages: saved.map((m) => ({ id: m._id, from: m.from, text: m.text, at: m.at, status: m.status })),
    };
    live.set(chat.id, chat);
    return chat;
  }

  async function membership(uid, cid) {
    const chat = live.get(cid);
    if (!chat || !chat.members.includes(uid)) fail('That chat is no longer available.');
    return chat;
  }

  async function persist(chat, msg) {
    if (chat.type === 'bot' || chat.users.every((u) => u.guest)) return;
    if (!(await db.conversations.one({ _id: chat.id }))) {
      await db.conversations.insert({
        _id: chat.id, type: chat.type, members: chat.members, hiddenFor: [], clearedAt: {},
        snap: Object.fromEntries(chat.users.map((u) => [u.id, { username: u.username, avatar: u.avatar, guest: u.guest }])),
      });
    }
    await db.messages.insert({ _id: msg.id, cid: chat.id, from: msg.from, text: msg.text, at: msg.at, status: msg.status });
    await db.conversations.update({ _id: chat.id }, { $set: { lastText: msg.text.slice(0, 80), lastAt: msg.at, hiddenFor: [] } });
  }

  function push(chat, from, text) {
    const msg = { id: randomUUID(), from, text, at: Date.now(), status: 'sent' };
    chat.messages.push(msg);
    for (const m of chat.members) if (m !== 'bot') emit(m, 'chat:msg', { cid: chat.id, message: msg });
    return msg;
  }

  const handlers = {
    async 'queue:join'(me, { pref }) {
      oneOf(pref, ['male', 'female', 'any'], 'preference');
      await leaveActive(me.id);
      unqueue(me.id);
      const timer = setTimeout(() => emit(me.id, 'queue:nomatch', {}), config.noMatchMs);
      queue.set(me.id, { user: me, pref, timer });
      matchNow();
    },
    async 'queue:leave'(me) { unqueue(me.id); },
    async 'bot:start'(me) {
      unqueue(me.id);
      await leaveActive(me.id);
      await start('bot', [me, { id: 'bot' }]);
    },
    async 'chat:send'(me, { cid, text }) {
      const chat = await membership(me.id, cid);
      if (chat.ended) fail('This chat has ended.');
      if (!msgLimit(me.id)) fail('You are sending messages too fast. Wait a few seconds.');
      let body = str(text, 'Message', { min: 1, max: 1000 });
      const mine = chat.messages.filter((m) => m.from === me.id);
      if (mine.length >= 3 && mine.slice(-3).every((m) => m.text === clean(body))) fail('Please do not repeat the same message.');
      if (chat.type !== 'bot') {
        const peerId = chat.members.find((m) => m !== me.id);
        const friends = !me.guest && await social.areFriends(me.id, peerId);
        if (hasLink(body) && !friends) fail('Links can only be sent to friends.');
        if (await social.blockedEither(me.id, peerId) || me.blocked.includes(peerId)) fail('You cannot message this person.');
        if (chat.type === 'friend' && !friends) {
          const other = await social.get(peerId);
          if (!other?.privacy.allowReconnect) fail('This person is not accepting messages.');
          // One unanswered note only, for people who are not friends.
          if (chat.messages.at(-1)?.from === me.id) fail('Wait for a reply, or send a friend request.');
        }
        body = clean(body);
      }
      const msg = push(chat, me.id, body);
      await persist(chat, msg);
      if (chat.type === 'bot') {
        emit(me.id, 'chat:typing', { cid, on: true });
        const history = chat.messages.slice(-12).map((m) => ({ role: m.from === 'bot' ? 'assistant' : 'user', content: m.text }));
        while (history[0]?.role !== 'user') history.shift();
        botReply(history, config.ai).then((reply) => { if (!chat.ended) push(chat, 'bot', reply); emit(me.id, 'chat:typing', { cid, on: false }); });
      }
      return { id: msg.id };
    },
    async 'chat:typing'(me, { cid, on }) {
      const chat = await membership(me.id, cid);
      if (!chat.ended) for (const m of chat.members) if (m !== me.id) emit(m, 'chat:typing', { cid, on: !!on });
    },
    async 'chat:delivered'(me, { cid, id }) { await setStatus(me, cid, 'delivered', (m) => m.id === id); },
    async 'chat:read'(me, { cid }) { await setStatus(me, cid, 'read', () => true); },
    async 'chat:end'(me, { cid }) { await membership(me.id, cid); await end(cid, me.id); },
    async 'user:report'(me, { cid, reason, details }) {
      const chat = await membership(me.id, cid);
      const against = chat.members.find((m) => m !== me.id);
      if (against === 'bot') fail('The bot cannot be reported.');
      const them = chat.users.find((u) => u.id === against);
      const theirName = them.username || (await social.get(against))?.username || 'Unknown';
      if (!(await db.reports.one({ from: me.id, against, open: true }))) {
        await db.reports.insert({
          from: me.id, fromName: me.username, against, againstName: theirName, open: true, at: Date.now(),
          reason: oneOf(reason, REASONS, 'reason'), details: str(details || '', 'Details', { max: 500 }),
          transcript: chat.messages.slice(-30).map((m) => ({ from: m.from, text: m.text })),
        });
      }
      await handlers['user:block'](me, { cid });
      // Three different registered reporters pause an account until a moderator looks.
      const reporters = new Set((await db.reports.find({ against, open: true })).map((r) => r.from).filter((id) => !id.startsWith('g_')));
      if (reporters.size >= 3) await suspend(against, 24);
    },
    async 'user:block'(me, { cid }) {
      const chat = await membership(me.id, cid);
      const other = chat.members.find((m) => m !== me.id);
      if (other === 'bot') fail('Use Exit to leave the bot.');
      await block(me, other);
      await end(cid, me.id);
    },
    async 'chat:open'(me, { userId }) {
      if (me.guest) fail('Create an account to reconnect.');
      const other = await social.get(String(userId));
      if (!other || other._id === me.id || await social.blockedEither(me.id, other._id)) fail('That person is not available.');
      const friends = await social.areFriends(me.id, other._id);
      if (!friends) {
        if (!(await social.hadChat(me.id, other._id)) || !other.privacy.allowReconnect) fail('That person is not available.');
        // Online strangers must agree before a live chat starts.
        if (other.privacy.showOnline && isOnline(other._id)) {
          invites.set(`${me.id}:${other._id}`, Date.now() + 60000);
          emit(other._id, 'invite', { from: { id: me.id, username: me.username, avatar: me.avatar } });
          return { invited: true };
        }
      }
      await leaveActive(me.id);
      unqueue(me.id);
      emit(me.id, 'matched', await view(await direct(me, other), me.id));
    },
    async 'invite:answer'(me, { from, accept }) {
      const key = `${from}:${me.id}`;
      const valid = invites.get(key) > Date.now();
      invites.delete(key);
      if (!valid) fail('That invitation has expired.');
      if (!accept) return void emit(from, 'notify', { text: `${me.username} declined your invitation.` });
      const sender = [...(await io.in('u:' + from).fetchSockets())][0]?.data.user;
      if (!sender || await social.blockedEither(me.id, from)) fail('They are no longer available.');
      await leaveActive(me.id); await leaveActive(from);
      const chat = await direct(me, await social.get(from));
      for (const id of chat.members) emit(id, 'matched', await view(chat, id));
    },
  };

  async function setStatus(me, cid, status, match) {
    const chat = await membership(me.id, cid);
    const ids = chat.messages.filter((m) => m.from !== me.id && m.status !== 'read' && m.status !== status && match(m)).map((m) => { m.status = status; return m.id; });
    if (!ids.length) return;
    await db.messages.update({ _id: { $in: ids } }, { $set: { status } });
    for (const m of chat.members) if (m !== me.id) emit(m, 'chat:status', { cid, ids, status });
  }

  async function block(me, otherId) {
    if (me.guest) {
      me.blocked.push(otherId);
      config.guestBlocks.set(me.id, me.blocked);
    } else {
      await db.users.update({ _id: me.id }, { $addToSet: { blocked: otherId } });
      me.blocked.push(otherId);
      await db.friendships.remove({ _id: pairKey(me.id, otherId) });
    }
  }

  function kick(uid) { io.in('u:' + uid).disconnectSockets(true); }
  async function suspend(uid, hours) {
    await db.users.update({ _id: uid }, { $set: { suspendedUntil: Date.now() + hours * 3600000 } });
    unqueue(uid); await leaveActive(uid); kick(uid);
  }

  async function presence(uid) {
    if (uid.startsWith('g_')) return;
    const u = await social.get(uid);
    if (!u?.privacy.showOnline) return;
    for (const c of await db.friendships.find({ status: 'accepted', $or: [{ a: uid }, { b: uid }] })) {
      emit(c.a === uid ? c.b : c.a, 'presence', { id: uid, online: isOnline(uid) });
    }
    for (const chat of live.values()) if (!chat.ended && chat.members.includes(uid)) for (const m of chat.members) if (m !== uid) emit(m, 'presence', { id: uid, online: isOnline(uid) });
  }

  io.use(async (socket, next) => {
    const user = await auth.session(socket.handshake.headers.cookie);
    if (!user) return next(new Error('unauthorised'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const uid = socket.data.user.id;
    socket.join('u:' + uid);
    clearTimeout(grace.get(uid));
    if (!online.has(uid)) online.set(uid, new Set());
    online.get(uid).add(socket.id);
    presence(uid).catch(console.error);

    for (const [event, handler] of Object.entries(handlers)) {
      socket.on(event, async (data, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
          if (!['chat:send', 'chat:typing', 'chat:delivered', 'chat:read'].includes(event) && !actionLimit(uid)) fail('Slow down a little.');
          // Reload the account so blocks, privacy and suspensions apply immediately.
          if (!socket.data.user.guest) {
            const fresh = await auth.session(socket.handshake.headers.cookie);
            if (!fresh) return socket.disconnect(true);
            socket.data.user = fresh;
          }
          reply((await handler(socket.data.user, data || {})) || {});
        } catch (err) {
          if (!err.status) console.error(err);
          reply({ error: err.status ? err.message : 'Something went wrong.' });
        }
      });
    }

    socket.on('disconnect', () => {
      const set = online.get(uid);
      set?.delete(socket.id);
      if (set?.size) return;
      online.delete(uid);
      unqueue(uid);
      presence(uid).catch(console.error);
      grace.set(uid, setTimeout(() => leaveActive(uid), config.graceMs).unref());
    });
  });

  return { emit, kick, block, suspend, live, leaveActive, unqueue, inQueue, close: () => clearInterval(sweep) };
}
