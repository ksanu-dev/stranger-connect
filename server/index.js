import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';

try { process.loadEnvFile(); } catch { /* no .env file */ }
const env = process.env;
const production = env.NODE_ENV === 'production';
if (production && (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || !env.MONGODB_URI)) {
  console.error('Production needs MONGODB_URI and a JWT_SECRET of at least 32 characters.');
  process.exit(1);
}
const { server } = await createApp({
  secret: env.JWT_SECRET || randomBytes(32).toString('hex'),
  mongoUri: env.MONGODB_URI,
  dir: env.MONGODB_URI ? '' : (env.DATA_DIR || 'data'),
  secureCookie: production,
  trustProxy: env.TRUST_PROXY === '1',
  admins: (env.ADMIN_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean),
  ai: { apiKey: env.ANTHROPIC_API_KEY, model: env.AI_MODEL || 'claude-haiku-5-5' },
});
const port = env.PORT || 3000;
server.listen(port, () => console.log(`Stranger Connect on http://localhost:${port} (${env.MONGODB_URI ? 'MongoDB' : 'local file database'})`));
