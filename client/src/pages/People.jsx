import { useState } from 'react';
import { api } from '../api.js';
import { Avatar, Loaded, Modal, Rating, day, time, useLoad } from '../ui.jsx';

const Locked = () => <div className="card center-card"><h2>Account needed</h2><p className="muted">Friends and chat history are for registered users. Exit guest mode to sign up.</p></div>;

export function Friends(props) {
  return props.me.guest ? <Locked /> : <FriendList {...props} />;
}

function FriendList({ open, toast, tick }) {
  const state = useLoad('/friends', tick);
  const [q, setQ] = useState('');
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const act = async (path, userId) => {
    try { await api(path, 'POST', { userId }); state.reload(); } catch (err) { toast(err.message); }
    setConfirm(null);
  };
  return (
    <div className="stack">
      <Loaded state={state}>{(d) => {
        const list = d.friends.filter((f) => f.username.toLowerCase().includes(q.toLowerCase()) && (!onlyOnline || f.online));
        return <>
          <section className="card">
            <h3>Friend requests</h3>
            {!d.incoming.length && !d.outgoing.length && <p className="muted">No pending requests.</p>}
            {d.incoming.map((u) => <div className="person" key={u.id}><Avatar user={u} /><span className="grow">{u.username}</span>
              <button className="btn primary" onClick={() => act('/friends/accept', u.id)}>Accept</button>
              <button className="btn" onClick={() => act('/friends/remove', u.id)}>Reject</button></div>)}
            {d.outgoing.map((u) => <div className="person" key={u.id}><Avatar user={u} /><span className="grow">{u.username} <small className="muted">request sent</small></span>
              <button className="btn" onClick={() => act('/friends/remove', u.id)}>Cancel request</button></div>)}
          </section>
          <section className="card">
            <h3>Friends ({d.friends.length})</h3>
            <div className="row wrap"><input aria-label="Search friends" placeholder="Search friends…" value={q} onChange={(e) => setQ(e.target.value)} />
              <label className="check"><input type="checkbox" checked={onlyOnline} onChange={(e) => setOnlyOnline(e.target.checked)} /> Online only</label></div>
            {!list.length && <div className="state">{d.friends.length ? 'No friends match that filter.' : 'No friends yet. Add someone during a chat.'}</div>}
            {list.map((u) => <div className="person" key={u.id}><Avatar user={u} />
              <span className="grow"><b>{u.username}</b><br /><small className="muted">{u.online ? 'Online' : 'Offline'} · <Rating user={u} /></small>{u.bio && <><br /><small>{u.bio}</small></>}</span>
              <button className="btn primary" onClick={() => open(u.id)}>Chat</button>
              <button className="btn" onClick={() => setConfirm({ u, path: '/friends/remove', verb: 'Remove' })}>Remove</button>
              <button className="btn danger" onClick={() => setConfirm({ u, path: '/block', verb: 'Block' })}>Block</button></div>)}
          </section>
          {!!d.blocked.length && <section className="card"><h3>Blocked</h3>
            {d.blocked.map((u) => <div className="person" key={u.id}><Avatar user={u} /><span className="grow">{u.username}</span><button className="btn" onClick={() => act('/unblock', u.id)}>Unblock</button></div>)}</section>}
        </>;
      }}</Loaded>
      {confirm && <Modal title={`${confirm.verb} ${confirm.u.username}?`} onClose={() => setConfirm(null)}>
        <div className="row"><button className="btn danger" onClick={() => act(confirm.path, confirm.u.id)}>{confirm.verb}</button><button className="btn" onClick={() => setConfirm(null)}>Cancel</button></div>
      </Modal>}
    </div>
  );
}

export function History(props) {
  return props.me.guest ? <Locked /> : <HistoryList {...props} />;
}

function HistoryList({ me, open, toast, tick }) {
  const state = useLoad('/history', tick);
  const [view, setView] = useState(null);
  const [confirm, setConfirm] = useState(null); // conversation id, or 'all'
  const read = async (c) => {
    try { setView({ ...c, ...(await api('/history/' + c.cid)) }); } catch (err) { toast(err.message); }
  };
  const remove = async () => {
    try { await api(confirm === 'all' ? '/history' : '/history/' + confirm, 'DELETE'); state.reload(); setView(null); } catch (err) { toast(err.message); }
    setConfirm(null);
  };
  return (
    <div className="stack">
      <section className="card">
        <h3>Chat history</h3>
        <Loaded state={state} isEmpty={(d) => !d.chats.length} empty="No saved conversations yet.">{(d) => <>
          {d.chats.map((c) => <div className="person" key={c.cid}>
            <Avatar user={c.peer} />
            <span className="grow ellipsis"><b>{c.peer.username}</b> <small className="muted">{day(c.lastAt)}</small><br /><small className="muted">{c.lastText}</small></span>
            <button className="btn" onClick={() => read(c)}>Read</button>
            {c.canReopen && <button className="btn primary" onClick={() => open(c.peer.id)}>Reopen</button>}
            <button className="btn danger" onClick={() => setConfirm(c.cid)}>Delete</button>
          </div>)}
          <button className="btn danger" onClick={() => setConfirm('all')}>Delete all history</button>
        </>}</Loaded>
      </section>
      {view && <Modal title={`Chat with ${view.peer.username}`} onClose={() => setView(null)}>
        <div className="messages short">{view.messages.map((m) => <div key={m.id} className={'bubble ' + (m.from === me.id ? 'mine' : '')}>{m.text}<small>{day(m.at)} {time(m.at)}</small></div>)}</div>
        <button className="btn" onClick={() => setView(null)}>Close</button>
      </Modal>}
      {confirm && <Modal title={confirm === 'all' ? 'Delete all chat history?' : 'Delete this conversation?'} onClose={() => setConfirm(null)}>
        <p>This removes it from your account only.</p>
        <div className="row"><button className="btn danger" onClick={remove}>Delete</button><button className="btn" onClick={() => setConfirm(null)}>Cancel</button></div>
      </Modal>}
    </div>
  );
}
