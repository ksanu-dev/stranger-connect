import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { openDb } from './db.js';
import { makeAuth } from './auth.js';
import { makeSocial } from './social.js';
import { makeRealtime } from './realtime.js';
import { makeRoutes } from './routes.js';

export async function createApp(options = {}) {
  const config = {
    secret: options.secret, secureCookie: false, admins: [], mongoUri: '', dir: '', trustProxy: false,
    authLimit: 30, msgLimit: 8, noMatchMs: 8000, rematchMs: 30000, graceMs: 5000,
    ai: { apiKey: '', model: 'claude-haiku-5-5' }, guestBlocks: new Map(), ...options,
  };
  if (!config.secret) throw new Error('A JWT secret is required.');
  const db = await openDb(config);
  const app = express();
  const server = createServer(app);
  const io = new Server(server, {
    maxHttpBufferSize: 10_000,
    // Refuse cross-site WebSocket connections.
    allowRequest: (req, done) => done(null, !req.headers.origin || new URL(req.headers.origin).host === req.headers.host),
  });
  const online = new Map();
  const state = { online, social: makeSocial(db, (id) => online.has(id)) };
  const auth = makeAuth(db, config);
  const rt = makeRealtime(io, { db, auth, config, state });

  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': config.secureCookie ? [] : null } } }));
  app.use(express.json({ limit: '10kb' }));
  app.use('/api', (req, res, next) => {
    // Custom header blocks cross-site form posts (CSRF).
    if (req.method !== 'GET' && req.get('X-Requested-With') !== 'sc') return res.status(403).json({ error: 'Forbidden.' });
    req.body ||= {};
    next();
  }, makeRoutes({ db, auth, rt, config, state }));
  app.use(express.static(fileURLToPath(new URL('../client/dist', import.meta.url))));
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong.' : err.message });
  });

  const close = async () => { rt.close(); await new Promise((done) => io.close(done)); await db.close(); };
  return { server, close, db };
}
