# Stranger Connect

Random one-to-one text chat with friends, history, ratings, quick reconnect and an AI bot.
React, Node/Express, Socket.IO and MongoDB. For adults (18+).

## Run it
Needs Node 20.12 or newer.

    npm install
    npm run build
    npm start          # http://localhost:3000

With no settings, data is saved to a local file database in `data/`.
To try matching, open a normal window and a private window and start a chat in both.

## Configure (copy `.env.example` to `.env`)
| Setting | Purpose |
|---|---|
| `MONGODB_URI` | Use MongoDB. Remove the line to use the local file database. |
| `JWT_SECRET` | 32+ random characters. Required in production. |
| `ANTHROPIC_API_KEY` | Enables real AI answers. Without it the bot gives a few scripted replies and says so. API use is billed. |
| `ADMIN_EMAILS` | Accounts that see the Reports page. Register these yourself before launch: emails are not verified. |
| `TRUST_PROXY=1` | Set when behind one reverse proxy, so rate limits see real IPs. |

## Layout
    client/src/   React app (pages/, styles.css)
    server/       db, auth, routes, realtime (matching and chat), bot, social rules
    test/         API and Socket.IO integration tests (npm test)

## Rules built in
- Gender is self-declared and not verified.
- Strangers cannot send links. Messages are rate limited and filtered with a short word list.
- You can only send friend requests to people you have chatted with.
- Online non-friends must accept a reconnect. Offline ones get one note until they reply.
- Ratings need both people to have spoken, count once per pair, and show after 3 ratings. Written feedback is stored but not shown in the app.
- Three reports from different registered users pause an account for 24 hours.
- The server can read messages (stored for history and report review). Chats are not end-to-end encrypted.

## Before a public launch
- Test against your real MongoDB; automated tests use the local database.
- Set `NODE_ENV=production` and serve over HTTPS.
- Add email verification and password reset (not included).
- Add real age assurance and stronger moderation. A checkbox and a word list will not stop determined abusers, and guests can return under a new identity.
- Publish terms and a privacy policy, set a data retention period, and get legal advice for your markets (in India, the DPDP Act and IT Rules).
- Run a single server instance. Queue, presence and guest blocks are held in memory; scaling out needs Redis.
