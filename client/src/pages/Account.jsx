import { useState } from 'react';
import { api } from '../api.js';
import { AVATARS, Avatar, Loaded, Rating, day, go, useLoad } from '../ui.jsx';

export function Profile({ me, setMe, toast }) {
  const [form, setForm] = useState({ username: me.username, gender: me.gender, bio: me.bio || '', avatar: me.avatar, privacy: { ...me.privacy } });
  const [password, setPassword] = useState('');
  if (me.guest) return <div className="card center-card"><h2>Guest profile</h2><Avatar user={me} size={72} /><p><b>{me.username}</b></p><p className="muted">Sign up to customise your profile and privacy.</p></div>;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const privacy = (k, label) => <label className="check"><input type="checkbox" checked={!!form.privacy[k]} onChange={(e) => setForm({ ...form, privacy: { ...form.privacy, [k]: e.target.checked } })} /> {label}</label>;
  const save = async (e) => {
    e.preventDefault();
    try { setMe((await api('/profile', 'PUT', form)).user); toast('Profile saved.'); } catch (err) { toast(err.message); }
  };
  const remove = async (e) => {
    e.preventDefault();
    try { await api('/account', 'DELETE', { password }); setMe(null); go('/'); toast('Your account was deleted.'); } catch (err) { toast(err.message); }
  };
  return (
    <div className="stack narrow">
      <section className="card row">
        <Avatar user={{ avatar: me.avatar, online: me.privacy.showOnline }} size={64} />
        <div><h3>{me.username}</h3><Rating user={me} /><div className="muted">total connections: {me.connections} · <a href="#/friends">{me.friendCount} {me.friendCount === 1 ? 'friend' : 'friends'}</a> · {me.privacy.showOnline ? 'Shown as online' : 'Appearing offline'}</div></div>
      </section>
      <form className="card" onSubmit={save}>
        <h3>Edit profile</h3>
        <div className="avatars">{AVATARS.map((a) => <button type="button" key={a} aria-label={'Avatar ' + a} className={form.avatar === a ? 'on' : ''} onClick={() => setForm({ ...form, avatar: a })}>{a}</button>)}</div>
        <label>Username<input required pattern="[A-Za-z0-9_]{3,20}" value={form.username} onChange={set('username')} /></label>
        <label>Gender<select value={form.gender} onChange={set('gender')}><option value="male">Male</option><option value="female">Female</option><option value="other">Other / prefer not to say</option></select></label>
        <label>Short bio<textarea maxLength={160} value={form.bio} onChange={set('bio')} /></label>
        <h3>Privacy</h3>
        {privacy('showOnline', 'Show when I am online')}
        {privacy('allowRequests', 'Allow friend requests')}
        {privacy('allowReconnect', 'Let past partners (non-friends) reconnect or message me')}
        <button className="btn primary">Save changes</button>
      </form>
      <form className="card" onSubmit={remove}>
        <h3>Delete account</h3>
        <p className="muted">Permanently removes your profile, messages, friends and ratings. Safety reports are kept for moderation.</p>
        <label>Confirm your password<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="btn danger">Delete my account</button>
      </form>
    </div>
  );
}

export function Admin({ toast, tick }) {
  const state = useLoad('/admin/reports', tick);
  const act = async (id, action) => {
    try { await api('/admin/reports/' + id, 'POST', { action }); state.reload(); } catch (err) { toast(err.message); }
  };
  return (
    <section className="card">
      <h3>Open reports</h3>
      <Loaded state={state} isEmpty={(d) => !d.reports.length} empty="Nothing to review.">{(d) => d.reports.map((r) => (
        <div className="report" key={r.id}>
          <b>{r.reason}</b> · {r.againstName} · reported by {r.fromName} · {day(r.at)}
          {r.details && <p>{r.details}</p>}
          <details><summary>Conversation ({r.transcript.length})</summary>{r.transcript.map((t, i) => <p key={i} className="small"><b>{t.from === r.against ? r.againstName : r.fromName}:</b> {t.text}</p>)}</details>
          <div className="row"><button className="btn danger" onClick={() => act(r.id, 'suspend')}>Suspend 7 days</button><button className="btn" onClick={() => act(r.id, 'dismiss')}>Dismiss</button></div>
        </div>
      ))}</Loaded>
    </section>
  );
}
