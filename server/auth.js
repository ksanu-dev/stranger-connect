import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { parseCookie } from 'cookie';
import { AVATARS, GENDERS, fail, oneOf, str, username } from './validate.js';

const MAX_AGE = 7 * 24 * 3600;

export function makeAuth(db, config) {
  const setCookie = (res, payload) => res.cookie('sc', jwt.sign(payload, config.secret, { expiresIn: MAX_AGE }), {
    httpOnly: true, sameSite: 'lax', secure: config.secureCookie, maxAge: MAX_AGE * 1000,
  });

  // Turns a cookie header into a session, re-checking the account every time.
  async function session(cookieHeader) {
    try {
      const token = jwt.verify(parseCookie(cookieHeader || '').sc, config.secret, { algorithms: ['HS256'] });
      if (token.guest) return { id: token.sub, guest: true, username: token.name, gender: token.gender, avatar: '👤', blocked: config.guestBlocks.get(token.sub) || [] };
      const u = await db.users.one({ _id: token.sub });
      if (!u || u.suspendedUntil > Date.now()) return null;
      return { id: u._id, guest: false, username: u.username, gender: u.gender, avatar: u.avatar, bio: u.bio, privacy: u.privacy, blocked: u.blocked, email: u.email, admin: config.admins.includes(u.email) };
    } catch { return null; }
  }

  const email = (v) => {
    const s = str(v, 'Email', { min: 5, max: 254 }).toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : fail('Enter a valid email address.');
  };
  const adult = (v) => v === true || fail('You must be 18 or older to use this site.');

  async function signup(body) {
    adult(body.adult);
    const mail = email(body.email);
    const name = username(body.username);
    const gender = oneOf(body.gender, GENDERS, 'gender');
    if (typeof body.password !== 'string' || body.password.length < 8 || Buffer.byteLength(body.password) > 72) fail('Password must be 8–72 characters.');
    if (await db.users.one({ email: mail })) fail('That email is already registered.', 409);
    if (await db.users.one({ usernameLower: name.toLowerCase() })) fail('That username is taken.', 409);
    return db.users.insert({
      email: mail, passwordHash: await bcrypt.hash(body.password, 12), username: name, usernameLower: name.toLowerCase(),
      gender, bio: '', avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)],
      privacy: { showOnline: true, allowRequests: true, allowReconnect: true }, blocked: [], suspendedUntil: 0, createdAt: Date.now(),
    });
  }

  const dummy = bcrypt.hashSync('not-a-real-password', 12);
  async function login(body) {
    const u = await db.users.one({ email: email(body.email) });
    const ok = await bcrypt.compare(String(body.password || '').slice(0, 72), u?.passwordHash || dummy);
    if (!u || !ok) fail('Wrong email or password.', 401);
    if (u.suspendedUntil > Date.now()) fail('This account is suspended after a safety report.', 403);
    return u;
  }

  function guest(body) {
    adult(body.adult);
    const sub = 'g_' + randomUUID();
    return { sub, guest: true, name: 'Guest_' + sub.slice(2, 7), gender: oneOf(body.gender, GENDERS, 'gender') };
  }

  return { setCookie, session, signup, login, guest };
}
