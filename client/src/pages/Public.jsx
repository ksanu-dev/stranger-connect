import { useState } from 'react';
import { api } from '../api.js';
import { go } from '../ui.jsx';

export function Landing() {
  const features = [
    ['🎲', 'Random matching', 'Meet someone new, filtered by the gender you prefer. Skip any time.'],
    ['🤝', 'Friends & reconnect', 'Keep the good conversations. Add friends and find past chats again.'],
    ['🛡️', 'Safety built in', 'Block and report in one tap, rate limits, and link filtering with strangers.'],
    ['🤖', 'Always someone to talk to', 'When nobody is free, chat with a clearly labelled AI bot.'],
  ];
  return (
    <div className="landing">
      <section className="hero">
        <h1>Say hello to <em>someone new</em>.</h1>
        <p>One-to-one text chat with people around the world. For adults aged 18 and over.</p>
        <div className="row center">
          <a className="btn primary big" href="#/signup">Create free account</a>
          <a className="btn big" href="#/guest">Continue as Guest</a>
        </div>
      </section>
      <section className="grid">
        {features.map(([icon, title, text]) => <article className="card feature" key={title}><span>{icon}</span><h3>{title}</h3><p className="muted">{text}</p></article>)}
      </section>
      <p className="muted center-text">Never share passwords, money, your address or private photos with a stranger.</p>
    </div>
  );
}

export function Auth({ mode, setMe }) {
  const [form, setForm] = useState({ email: '', password: '', username: '', gender: 'other', adult: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const { user } = await api('/' + mode, 'POST', form);
      setMe(user); go('/home');
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  const title = { login: 'Welcome back', signup: 'Create your account', guest: 'Continue as Guest' }[mode];
  return (
    <form className="card auth" onSubmit={submit}>
      <h2>{title}</h2>
      {mode === 'guest' && <p className="muted">Guests can random-chat and use the AI bot. History, friends and reconnect need an account.</p>}
      {mode !== 'guest' && <>
        <label>Email<input type="email" required autoComplete="email" value={form.email} onChange={set('email')} /></label>
        <label>Password<input type="password" required minLength={mode === 'signup' ? 8 : 1} maxLength={72} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={form.password} onChange={set('password')} /></label>
      </>}
      {mode === 'signup' && <label>Username<input required pattern="[A-Za-z0-9_]{3,20}" title="3–20 letters, numbers or underscores" value={form.username} onChange={set('username')} /></label>}
      {mode !== 'login' && <>
        <label>Your gender
          <select value={form.gender} onChange={set('gender')}><option value="male">Male</option><option value="female">Female</option><option value="other">Other / prefer not to say</option></select>
        </label>
        <label className="check"><input type="checkbox" required checked={form.adult} onChange={set('adult')} /> I am 18 or older and will treat people respectfully.</label>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary big" disabled={busy}>{busy ? 'Please wait…' : { login: 'Log in', signup: 'Sign up', guest: 'Start as guest' }[mode]}</button>
      <p className="muted">{mode === 'login' ? <>New here? <a href="#/signup">Sign up</a> or <a href="#/guest">try as guest</a></> : <>Have an account? <a href="#/login">Log in</a></>}</p>
    </form>
  );
}
