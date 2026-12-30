export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (message, status = 400) => { throw new HttpError(status, message); };

export const str = (v, name, { min = 0, max }) => {
  if (typeof v !== 'string') fail(`${name} is required.`);
  const s = v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
  if (s.length < min || s.length > max) fail(`${name} must be ${min}–${max} characters.`);
  return s;
};
export const oneOf = (v, list, name) => (list.includes(v) ? v : fail(`Invalid ${name}.`));

export const AVATARS = ['🦊', '🐼', '🐯', '🐸', '🐙', '🦉', '🐧', '🦁', '🐨', '🦄', '🐝', '🐳'];
export const GENDERS = ['male', 'female', 'other'];
export const username = (v) => {
  const s = str(v, 'Username', { min: 3, max: 20 });
  if (!/^[A-Za-z0-9_]+$/.test(s)) fail('Username may use letters, numbers and underscores only.');
  if (/^(guest|admin|moderator|aibot)/i.test(s)) fail('That username is reserved.');
  return s;
};

// Deliberately small starter list: extend it, or plug in a moderation service.
const BANNED = /\b(fuck\w*|cunt|bitch\w*|nigg\w*|fagg\w*|retard\w*)\b/gi;
export const clean = (text) => text.replace(BANNED, (w) => '*'.repeat(w.length));
export const hasLink = (text) => /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|in|ru|xyz|ly|me)\b)/i.test(text);

// Sliding-window limiter keyed by any string.
export function limiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) return false;
    list.push(now);
    hits.set(key, list);
    if (hits.size > 10000) hits.clear();
    return true;
  };
}
