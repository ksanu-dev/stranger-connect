import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from './api.js';
import { go } from './ui.jsx';
import { Landing, Auth } from './pages/Public.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Chat from './pages/Chat.jsx';
import { Friends, History } from './pages/People.jsx';
import { Profile, Admin } from './pages/Account.jsx';

function useHash() {
  const [hash, setHash] = useState(location.hash.slice(1) || '/');
  useEffect(() => {
    const on = () => setHash(location.hash.slice(1) || '/');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export default function App() {
  const route = useHash();
  const [me, setMe] = useState(undefined);
  const [theme, setTheme] = useState(() => {
    try { return localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch { return 'light'; }
  });
  const [socket, setSocket] = useState(null);
  const [chat, setChat] = useState(null); // {cid, type, peer, messages, ended, typing}
  const [search, setSearch] = useState(null); // {pref, noMatch}
  const [invite, setInvite] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [tick, setTick] = useState(0);
  const chatRef = useRef(null);
  chatRef.current = chat;

  const toast = useCallback((text) => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-2), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.theme = theme; } catch { /* storage unavailable */ }
  }, [theme]);

  useEffect(() => { api('/me').then((d) => setMe(d.user), () => setMe(null)); }, []);

  useEffect(() => {
    if (!me?.id) return;
    const s = io();
    const patch = (cid, fn) => setChat((c) => (c && c.cid === cid ? { ...c, ...fn(c) } : c));
    s.on('matched', (c) => { setSearch(null); setInvite(null); setChat(c); go('/chat'); });
    s.on('queue:nomatch', () => setSearch((q) => q && { ...q, noMatch: true }));
    s.on('chat:msg', ({ cid, message }) => {
      patch(cid, (c) => ({ messages: [...c.messages, message], typing: false }));
      if (message.from !== me.id) {
        s.emit('chat:delivered', { cid, id: message.id });
        if (chatRef.current?.cid === cid && location.hash === '#/chat') s.emit('chat:read', { cid });
        else { toast('New message'); setTick((n) => n + 1); }
      }
    });
    s.on('chat:status', ({ cid, ids, status }) =>
      patch(cid, (c) => ({ messages: c.messages.map((m) => (ids.includes(m.id) && m.status !== 'read' ? { ...m, status } : m)) })));
    s.on('chat:typing', ({ cid, on }) => patch(cid, () => ({ typing: on })));
    s.on('chat:ended', ({ cid, reason }) => patch(cid, () => ({ ended: reason, typing: false })));
    s.on('presence', ({ id, online }) => {
      setChat((c) => (c?.peer.id === id ? { ...c, peer: { ...c.peer, online } } : c));
      setTick((n) => n + 1);
    });
    s.on('invite', setInvite);
    s.on('notify', ({ text }) => { toast(text); setTick((n) => n + 1); });
    s.on('connect_error', () => toast('Connection lost. Reconnecting…'));
    s.on('disconnect', () => { setSearch(null); setChat((c) => (c?.type === 'random' && !c.ended ? { ...c, ended: 'Connection lost' } : c)); });
    setSocket(s);
    return () => { s.disconnect(); setSocket(null); };
  }, [me?.id, toast]);

  const send = useCallback((event, data = {}) => new Promise((resolve) => {
    if (!socket) return resolve({ error: 'Not connected' });
    socket.timeout(20000).emit(event, data, (err, res) => {
      const out = err ? { error: 'The server did not respond. Try again.' } : res;
      if (out?.error) toast(out.error);
      resolve(out);
    });
  }), [socket, toast]);

  const actions = {
    find: async (pref) => {
      setChat(null); setSearch({ pref }); go('/chat');
      const r = await send('queue:join', { pref });
      if (r.error) setSearch(null);
    },
    cancel: () => { send('queue:leave'); setSearch(null); go('/home'); },
    bot: async () => { setSearch(null); await send('bot:start'); },
    open: async (userId) => {
      const r = await send('chat:open', { userId });
      if (r.invited) toast('Invitation sent. Waiting for them to accept.');
    },
    leave: () => { if (chat && !chat.ended && chat.type !== 'friend') send('chat:end', { cid: chat.cid }); setChat(null); },
  };

  const logout = async () => { await api('/logout', 'POST'); setMe(null); setChat(null); setSearch(null); go('/'); };

  if (me === undefined) return <div className="state full"><span className="spinner" /> Loading…</div>;

  const themeBtn = (
    <button className="btn icon" aria-label="Toggle dark mode" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
      {theme === 'dark' ? '☀️' : '🌙'}
    </button>
  );
  const ctx = { me, setMe, socket, chat, setChat, search, send, toast, tick, setTick, logout, ...actions };

  let page;
  if (!me) page = route === '/login' || route === '/signup' || route === '/guest'
    ? <Auth mode={route.slice(1)} setMe={setMe} /> : <Landing />;
  else if (route === '/chat') page = <Chat {...ctx} />;
  else if (route === '/friends') page = <Friends {...ctx} />;
  else if (route === '/history') page = <History {...ctx} />;
  else if (route === '/profile') page = <Profile {...ctx} />;
  else if (route === '/admin' && me.admin) page = <Admin {...ctx} />;
  else page = <Dashboard {...ctx} />;

  const links = me ? [['/home', '🏠', 'Home'], ['/chat', '💬', 'Chat'], ['/friends', '👥', 'Friends'], ['/history', '🕘', 'History'], ['/profile', '⚙️', 'Profile'], ...(me.admin ? [['/admin', '🛡️', 'Reports']] : [])] : [];

  return (
    <>
      <header className="nav">
        <a className="brand" href={me ? '#/home' : '#/'}>💬 <span>Stranger Connect</span></a>
        {me && <nav>{links.map(([to, icon, label]) => (
          <a key={to} href={'#' + to} className={route === to ? 'active' : ''}><b>{icon}</b>{label}</a>
        ))}</nav>}
        <div className="row">
          {themeBtn}
          {me ? <button className="btn" onClick={logout}>{me.guest ? 'Exit guest' : 'Log out'}</button> : <a className="btn" href="#/login">Log in</a>}
        </div>
      </header>
      <main key={route}>{page}</main>
      {invite && (
        <div className="banner card" role="alert">
          <span>{invite.from.avatar} <b>{invite.from.username}</b> wants to chat again.</span>
          <button className="btn primary" onClick={() => { send('invite:answer', { from: invite.from.id, accept: true }); setInvite(null); }}>Accept</button>
          <button className="btn" onClick={() => { send('invite:answer', { from: invite.from.id, accept: false }); setInvite(null); }}>Decline</button>
        </div>
      )}
      <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}</div>
    </>
  );
}
