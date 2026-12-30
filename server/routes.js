import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { pairKey } from './social.js';
import { AVATARS, GENDERS, clean, fail, oneOf, str, username } from './validate.js';

const SUGGESTIONS = ['Ask someone about a tradition from where they live.', 'Swap one song recommendation.', 'Talk about a skill you would love to learn.', 'Compare your perfect weekends.', 'Ask what they are looking forward to.', 'Trade your favourite comfort food.', 'Share one small win from this week.'];
const CHALLENGES = ['Learn how to say hello in a new language.', 'Ask three follow-up questions in one chat.', 'Give someone a genuine compliment.', 'Find one thing you have in common.', 'Discover a place you had never heard of.'];

export function makeRoutes({ db, auth, rt, config, state }) {
  const { social, online } = state;
  const r = Router();
  const authLimit = rateLimit({ windowMs: 15 * 60000, limit: config.authLimit, message: { error: 'Too many attempts. Try again in 15 minutes.' } });

  async function self(user) {
    if (user.guest) return { id: user.id, guest: true, username: user.username, avatar: user.avatar, gender: user.gender };
    const [friends, convs, rating] = await Promise.all([
      db.friendships.find({ status: 'accepted', $or: [{ a: user.id }, { b: user.id }] }),
      db.conversations.find({ members: user.id }), social.rating(user.id),
    ]);
    const { blocked, ...rest } = user;
    return { ...rest, ...rating, friendCount: friends.length, connections: new Set(convs.map((c) => c.members.find((m) => m !== user.id))).size };
  }

  const sessionUser = (res, payload) => {
    auth.setCookie(res, payload);
    return auth.session('sc=' + encodeURIComponent(String(res.getHeader('set-cookie')).match(/sc=([^;]+)/)[1]));
  };
  r.post('/signup', authLimit, async (req, res) => { const u = await auth.signup(req.body); res.json({ user: await self(await sessionUser(res, { sub: u._id })) }); });
  r.post('/login', authLimit, async (req, res) => { const u = await auth.login(req.body); res.json({ user: await self(await sessionUser(res, { sub: u._id })) }); });
  r.post('/guest', authLimit, async (req, res) => { res.json({ user: await self(await sessionUser(res, auth.guest(req.body))) }); });
  r.post('/logout', async (req, res) => {
    const user = await auth.session(req.headers.cookie);
    if (user) { rt.unqueue(user.id); await rt.leaveActive(user.id); rt.kick(user.id); }
    res.clearCookie('sc').json({});
  });

  r.use(async (req, res, next) => {
    req.user = await auth.session(req.headers.cookie);
    if (!req.user) return res.status(401).json({ error: 'Please log in.' });
    next();
  });
  const members = (req) => (req.user.guest ? fail('Create an account to use this feature.', 403) : req.user.id);

  r.get('/me', async (req, res) => res.json({ user: await self(req.user) }));

  const lists = async (uid) => {
    const rows = await db.friendships.find({ $or: [{ a: uid }, { b: uid }] });
    const load = async (list) => (await Promise.all(list.map((f) => social.get(f.a === uid ? f.b : f.a)))).filter(Boolean);
    const users = async (list) => Promise.all((await load(list)).map((u) => social.publicUser(u)));
    return {
      friends: await users(rows.filter((f) => f.status === 'accepted')),
      incoming: await users(rows.filter((f) => f.status === 'pending' && f.from !== uid)),
      outgoing: await users(rows.filter((f) => f.status === 'pending' && f.from === uid)),
    };
  };

  async function history(uid) {
    const convs = (await db.conversations.find({ members: uid }))
      .filter((c) => c.lastText && !c.hiddenFor.includes(uid)).sort((a, b) => b.lastAt - a.lastAt);
    return Promise.all(convs.map(async (c) => {
      const otherId = c.members.find((m) => m !== uid);
      const other = await social.get(otherId);
      const snap = c.snap[otherId] || { username: 'Deleted user', avatar: '👤' };
      const allowed = other && !(await social.blockedEither(uid, otherId)) && (other.privacy.allowReconnect || await social.areFriends(uid, otherId));
      return {
        cid: c._id, lastText: c.lastText, lastAt: c.lastAt, canReopen: !!allowed,
        peer: other ? await social.publicUser(other) : { id: otherId, username: snap.username, avatar: snap.avatar, online: false },
      };
    }));
  }

  r.get('/dashboard', async (req, res) => {
    const n = Math.floor(Date.now() / 86400000);
    const base = { online: new Set([...online.keys(), req.user.id]).size, daily: { suggestion: SUGGESTIONS[n % SUGGESTIONS.length], challenge: CHALLENGES[n % CHALLENGES.length] } };
    if (req.user.guest) return res.json(base);
    const uid = req.user.id;
    const [chats, l, me] = await Promise.all([history(uid), lists(uid), self(req.user)]);
    const reconnect = [...new Map(chats.filter((c) => c.canReopen).map((c) => [c.peer.id, { ...c.peer, friend: l.friends.some((f) => f.id === c.peer.id) }])).values()].slice(0, 4);
    const goals = [['First hello', 'Have your first saved conversation', me.connections >= 1], ['Explorer', 'Connect with 10 different people', me.connections >= 10], ['Friend maker', 'Add your first friend', me.friendCount >= 1], ['Great company', 'Reach a 4★ average', me.rating >= 4]];
    const candidate = reconnect.find((u) => !u.friend);
    res.json({
      ...base, reconnect, recent: chats.slice(0, 3), friendCount: l.friends.length, requestCount: l.incoming.length,
      achievements: goals.map(([name, text, done]) => ({ name, text, done })),
      recommendation: candidate ? `You chatted with ${candidate.username}. Reconnect and see if you'd like to be friends.` : 'Start a random chat to meet someone new.',
    });
  });

  r.get('/friends', async (req, res) => {
    const uid = members(req);
    const blocked = (await Promise.all(req.user.blocked.map((id) => social.get(id)))).filter(Boolean);
    res.json({ ...(await lists(uid)), blocked: blocked.map((u) => ({ id: u._id, username: u.username, avatar: u.avatar })) });
  });

  r.post('/friends/request', async (req, res) => {
    const uid = members(req);
    const other = await social.get(String(req.body.userId));
    if (!other || other._id === uid || await social.blockedEither(uid, other._id) || !other.privacy.allowRequests) fail('That person is not accepting friend requests.');
    const inLive = [...rt.live.values()].some((c) => c.members.includes(uid) && c.members.includes(other._id));
    if (!inLive && !(await social.hadChat(uid, other._id))) fail('You can only add people you have chatted with.', 403);
    if (await social.friendship(uid, other._id)) fail('You are already friends or a request is pending.', 409);
    await db.friendships.insert({ _id: pairKey(uid, other._id), a: uid, b: other._id, from: uid, status: 'pending', at: Date.now() });
    rt.emit(other._id, 'notify', { text: `${req.user.username} sent you a friend request.` });
    res.json({});
  });
  r.post('/friends/accept', async (req, res) => {
    const uid = members(req);
    const f = await social.friendship(uid, String(req.body.userId));
    if (!f || f.status !== 'pending' || f.from === uid) fail('No such request.', 404);
    await db.friendships.update({ _id: f._id }, { $set: { status: 'accepted' } });
    rt.emit(f.from, 'notify', { text: `${req.user.username} accepted your friend request.` });
    res.json({});
  });
  r.post('/friends/remove', async (req, res) => { await db.friendships.remove({ _id: pairKey(members(req), String(req.body.userId)) }); res.json({}); });
  r.post('/block', async (req, res) => {
    const uid = members(req);
    const id = String(req.body.userId);
    if (id === uid || !(await social.get(id))) fail('No such user.', 404);
    await rt.block(req.user, id);
    for (const c of rt.live.values()) if (c.members.includes(uid) && c.members.includes(id)) rt.live.delete(c.id);
    res.json({});
  });
  r.post('/unblock', async (req, res) => { await db.users.update({ _id: members(req) }, { $pull: { blocked: String(req.body.userId) } }); res.json({}); });

  r.get('/history', async (req, res) => res.json({ chats: await history(members(req)) }));
  const own = async (req) => {
    const uid = members(req);
    const c = await db.conversations.one({ _id: req.params.id });
    if (!c || !c.members.includes(uid)) fail('Conversation not found.', 404);
    return c;
  };
  r.get('/history/:id', async (req, res) => {
    const c = await own(req);
    const since = c.clearedAt?.[req.user.id] || 0;
    const list = (await db.messages.find({ cid: c._id })).filter((m) => m.at > since).sort((a, b) => a.at - b.at);
    res.json({ messages: list.map((m) => ({ id: m._id, from: m.from, text: m.text, at: m.at })) });
  });
  const hide = (c, uid) => db.conversations.update({ _id: c._id }, { $addToSet: { hiddenFor: uid }, $set: { [`clearedAt.${uid}`]: Date.now() } });
  r.delete('/history/:id', async (req, res) => { const c = await own(req); await hide(c, req.user.id); rt.live.delete(c._id); res.json({}); });
  r.delete('/history', async (req, res) => {
    const uid = members(req);
    for (const c of await db.conversations.find({ members: uid })) { await hide(c, uid); rt.live.delete(c._id); }
    res.json({});
  });

  r.post('/ratings', async (req, res) => {
    const uid = members(req);
    const cid = String(req.body.cid);
    const stars = oneOf(req.body.stars, [1, 2, 3, 4, 5], 'rating');
    const feedback = clean(str(req.body.feedback || '', 'Feedback', { max: 300 }));
    const c = await db.conversations.one({ _id: cid });
    if (!c || !c.members.includes(uid)) fail('You can only rate your own conversations.', 403);
    const to = c.members.find((m) => m !== uid);
    if (to.startsWith('g_')) fail('Guests cannot be rated.');
    const msgs = await db.messages.find({ cid });
    if (![uid, to].every((id) => msgs.some((m) => m.from === id))) fail('Both people need to have sent a message before rating.');
    // One rating per rater per person: repeat chats update it rather than stacking.
    await db.ratings.remove({ _id: `${uid}:${to}` });
    await db.ratings.insert({ _id: `${uid}:${to}`, from: uid, to, stars, feedback, at: Date.now() });
    res.json({});
  });

  r.put('/profile', async (req, res) => {
    const uid = members(req);
    const b = req.body;
    const name = b.username === req.user.username ? b.username : username(b.username);
    const clash = await db.users.one({ usernameLower: name.toLowerCase() });
    if (clash && clash._id !== uid) fail('That username is taken.', 409);
    await db.users.update({ _id: uid }, { $set: {
      username: name, usernameLower: name.toLowerCase(), gender: oneOf(b.gender, GENDERS, 'gender'),
      avatar: oneOf(b.avatar, AVATARS, 'avatar'), bio: clean(str(b.bio || '', 'Bio', { max: 160 })),
      privacy: { showOnline: !!b.privacy?.showOnline, allowRequests: !!b.privacy?.allowRequests, allowReconnect: !!b.privacy?.allowReconnect },
    } });
    res.json({ user: await self(await auth.session(req.headers.cookie)) });
  });

  r.delete('/account', async (req, res) => {
    const uid = members(req);
    const u = await social.get(uid);
    if (!(await bcrypt.compare(String(req.body.password || '').slice(0, 72), u.passwordHash))) fail('Wrong password.', 403);
    rt.unqueue(uid); await rt.leaveActive(uid);
    for (const [id, c] of rt.live) if (c.members.includes(uid)) rt.live.delete(id);
    await db.messages.remove({ from: uid });
    for (const c of await db.conversations.find({ members: uid })) {
      const msgs = await db.messages.find({ cid: c._id });
      if (!msgs.length) await db.conversations.remove({ _id: c._id });
      else await db.conversations.update({ _id: c._id }, { $set: { [`snap.${uid}`]: { username: 'Deleted user', avatar: '👤' }, lastText: msgs.sort((a, b) => b.at - a.at)[0].text.slice(0, 80) } });
    }
    await db.friendships.remove({ $or: [{ a: uid }, { b: uid }] });
    await db.ratings.remove({ $or: [{ from: uid }, { to: uid }] });
    await db.users.remove({ _id: uid });
    rt.kick(uid);
    res.clearCookie('sc').json({});
  });

  const admin = (req) => (req.user.admin ? true : fail('Not allowed.', 403));
  r.get('/admin/reports', async (req, res) => {
    admin(req);
    res.json({ reports: (await db.reports.find({ open: true })).map(({ _id, ...x }) => ({ id: _id, ...x })) });
  });
  r.post('/admin/reports/:id', async (req, res) => {
    admin(req);
    const action = oneOf(req.body.action, ['suspend', 'dismiss'], 'action');
    const report = await db.reports.one({ _id: req.params.id });
    if (!report) fail('Report not found.', 404);
    if (action === 'suspend' && !report.against.startsWith('g_')) await rt.suspend(report.against, 24 * 7);
    if (action === 'suspend' && report.against.startsWith('g_')) rt.kick(report.against);
    // Dismissing also lifts an automatic pause.
    if (action === 'dismiss') await db.users.update({ _id: report.against }, { $set: { suspendedUntil: 0 } });
    await db.reports.update({ _id: report._id }, { $set: { open: false, action } });
    res.json({});
  });

  r.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  return r;
}
