import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

export const AVATARS = ['🦊', '🐼', '🐯', '🐸', '🐙', '🦉', '🐧', '🦁', '🐨', '🦄', '🐝', '🐳'];
export const go = (hash) => { location.hash = hash; };
export const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });

export function Avatar({ user, size = 44 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.55 }}>
      {user?.avatar || '👤'}
      {user?.online && <i className="dot" title="Online" />}
    </span>
  );
}

export const Rating = ({ user }) => (
  <span className="muted">{user?.rating ? `★ ${user.rating.toFixed(1)} (${user.ratingCount})` : 'Not enough ratings yet'}</span>
);

export function useLoad(path, tick = 0) {
  const [state, setState] = useState({ loading: true });
  const load = useCallback(() => {
    api(path).then((data) => setState({ data }), (e) => setState({ error: e.message }));
  }, [path]);
  useEffect(load, [load, tick]);
  return { ...state, reload: load };
}

export function Loaded({ state, empty, isEmpty, children }) {
  if (state.loading) return <div className="state"><span className="spinner" /> Loading…</div>;
  if (state.error) return <div className="state error">{state.error} <button className="btn" onClick={state.reload}>Retry</button></div>;
  if (isEmpty?.(state.data)) return <div className="state">{empty}</div>;
  return children(state.data);
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="card modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}
