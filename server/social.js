// Shared rules about who may see and contact whom.
export const pairKey = (a, b) => [a, b].sort().join(':');

export function makeSocial(db, isOnline) {
  const get = (id) => db.users.one({ _id: id });
  const blockedEither = async (a, b) => {
    const [x, y] = await Promise.all([get(a), get(b)]);
    return !!(x?.blocked.includes(b) || y?.blocked.includes(a));
  };
  const friendship = (a, b) => db.friendships.one({ _id: pairKey(a, b) });
  const areFriends = async (a, b) => (await friendship(a, b))?.status === 'accepted';
  const rating = async (id) => {
    const list = await db.ratings.find({ to: id });
    // An average is only shown after 3 ratings, so no single person can be identified or sink a score.
    return list.length >= 3
      ? { rating: list.reduce((s, r) => s + r.stars, 0) / list.length, ratingCount: list.length }
      : { rating: null, ratingCount: list.length };
  };
  // The only shape of another user that ever leaves the server: no email, no private fields.
  const publicUser = async (u) => ({
    id: u._id, username: u.username, avatar: u.avatar, gender: u.gender, bio: u.bio,
    online: u.privacy.showOnline && isOnline(u._id), ...(await rating(u._id)),
  });
  const hadChat = async (a, b) => (await db.conversations.find({ members: a })).some((c) => c.members.includes(b));
  return { get, blockedEither, friendship, areFriends, rating, publicUser, hadChat };
}
