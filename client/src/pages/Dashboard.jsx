import { useState } from 'react';
import { Avatar, Loaded, day, useLoad } from '../ui.jsx';

export function PrefPicker({ value, onChange }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Who do you want to connect with?">
      {[['male', 'Male'], ['female', 'Female'], ['any', 'Anyone']].map(([v, l]) => (
        <button type="button" role="radio" aria-checked={value === v} key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export default function Dashboard({ me, find, bot, open, tick }) {
  const [pref, setPref] = useState('any');
  const state = useLoad('/dashboard', tick);
  return (
    <div className="stack">
      <section className="card start">
        <h2>Hi {me.username} {me.avatar}</h2>
        <Loaded state={state}>{(d) => <p className="muted"><i className="dot inline" /> {d.online} {d.online === 1 ? 'person' : 'people'} online right now</p>}</Loaded>
        <p>Connect with:</p>
        <PrefPicker value={pref} onChange={setPref} />
        <p className="muted small">Gender is self-declared and not verified.</p>
        <div className="row center">
          <button className="btn primary big" onClick={() => find(pref)}>Start Random Chat</button>
          <button className="btn big" onClick={bot}>🤖 Chat with AI bot</button>
        </div>
      </section>

      <Loaded state={state}>{(d) => (
        <div className="grid">
          <section className="card">
            <h3>Today</h3>
            <p>💡 {d.daily.suggestion}</p>
            <details><summary>Optional daily challenge</summary><p>{d.daily.challenge}</p></details>
          </section>
          {me.guest ? (
            <section className="card">
              <h3>Unlock more</h3>
              <p className="muted">An account adds chat history, friends, quick reconnect, ratings and achievements. Log out of guest mode to sign up.</p>
            </section>
          ) : <>
            <section className="card">
              <h3>Quick Reconnect</h3>
              {d.reconnect.length === 0 && <p className="muted">People you chat with will appear here.</p>}
              {d.reconnect.map((u) => (
                <div className="person" key={u.id}>
                  <Avatar user={u} size={36} /><span className="grow">{u.username}<br /><small className="muted">{u.online ? 'Online' : 'Offline'}</small></span>
                  <button className="btn" onClick={() => open(u.id)}>{u.online || u.friend ? 'Reconnect' : 'Leave message'}</button>
                </div>
              ))}
            </section>
            <section className="card">
              <h3>Recent Conversations</h3>
              {d.recent.length === 0 && <p className="muted">No conversations yet.</p>}
              {d.recent.map((c) => (
                <a className="person" key={c.cid} href="#/history">
                  <Avatar user={c.peer} size={36} /><span className="grow ellipsis"><b>{c.peer.username}</b><br /><small className="muted">{c.lastText}</small></span><small className="muted">{day(c.lastAt)}</small>
                </a>
              ))}
              <a href="#/history">All chat history →</a>
            </section>
            <section className="card">
              <h3>Friends</h3>
              <p>{d.friendCount} {d.friendCount === 1 ? 'friend' : 'friends'} · {d.requestCount} pending {d.requestCount === 1 ? 'request' : 'requests'}</p>
              <a className="btn" href="#/friends">Open friends</a>
              <h3>Recommended for you</h3>
              <p className="muted">{d.recommendation}</p>
            </section>
            <section className="card">
              <h3>Achievements</h3>
              {d.achievements.map((a) => <p key={a.name} className={a.done ? '' : 'muted'}>{a.done ? '🏆' : '🔒'} <b>{a.name}</b> — {a.text}</p>)}
            </section>
            <section className="card">
              <h3>Profile and Settings</h3>
              <p className="muted">Edit your avatar, bio and privacy.</p>
              <a className="btn" href="#/profile">Open settings</a>
            </section>
          </>}
        </div>
      )}</Loaded>
    </div>
  );
}
