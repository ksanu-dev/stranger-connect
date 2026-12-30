import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Avatar, Modal, Rating, time } from '../ui.jsx';
import { PrefPicker } from './Dashboard.jsx';

const STARTERS = ['What made you smile this week?', 'If you could live anywhere for a year, where would it be?', 'What are you learning right now?', 'Which film could you watch again and again?', 'What food should everyone try once?'];
const TICKS = { sent: '✓ Sent', delivered: '✓✓ Delivered', read: '✓✓ Read' };

export default function Chat({ me, chat, setChat, search, send, toast, socket, find, cancel, bot, leave }) {
  const [text, setText] = useState('');
  const [pref, setPref] = useState('any');
  const [modal, setModal] = useState(null);
  const end = useRef(null);
  const typing = useRef(null);

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [chat?.messages.length, chat?.typing]);
  useEffect(() => { setText(''); setModal(null); if (chat && socket) socket.emit('chat:read', { cid: chat.cid }); }, [chat?.cid, socket]);

  if (search) return (
    <div className="card center-card">
      <div className="radar"><span /><span /><span />🌍</div>
      <h2>Finding someone for you…</h2>
      {search.noMatch && <div className="notice"><p>Nobody suitable is free yet. You can keep waiting or talk to the AI bot.</p><button className="btn primary" onClick={bot}>🤖 Chat with AI bot</button></div>}
      <button className="btn" onClick={cancel}>Cancel</button>
    </div>
  );

  if (!chat) return (
    <div className="card center-card">
      <h2>No active chat</h2>
      <p className="muted">Pick who you'd like to meet.</p>
      <PrefPicker value={pref} onChange={setPref} />
      <div className="row center"><button className="btn primary" onClick={() => find(pref)}>Start Random Chat</button><button className="btn" onClick={bot}>🤖 AI bot</button></div>
    </div>
  );

  const { cid, type, peer, messages, ended } = chat;
  const isBot = type === 'bot';
  const saved = !me.guest && !peer.guest && !isBot;

  const stopTyping = () => { clearTimeout(typing.current); typing.current = null; socket?.emit('chat:typing', { cid, on: false }); };
  const onType = (e) => {
    setText(e.target.value);
    if (!typing.current) socket?.emit('chat:typing', { cid, on: true });
    clearTimeout(typing.current);
    typing.current = setTimeout(stopTyping, 1500);
  };
  const submit = async (e) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    setText(''); stopTyping();
    const r = await send('chat:send', { cid, text: value });
    if (r.error) setText(value);
  };
  const next = () => { leave(); find(chat.pref || pref); };
  const finish = async () => { await send('chat:end', { cid }); if (messages.some((m) => m.from === me.id) && messages.some((m) => m.from !== me.id) && saved) setModal('rate'); };
  const block = async () => {
    const r = await send('user:block', { cid });
    if (!r.error) { toast(`${peer.username} is blocked.`); setModal(null); setChat(null); }
  };
  const addFriend = async () => {
    try { await api('/friends/request', 'POST', { userId: peer.id }); toast('Friend request sent.'); } catch (err) { toast(err.message); }
  };

  return (
    <div className="card chat">
      <div className="chat-head">
        <Avatar user={peer} />
        <div className="grow">
          <b>{peer.username}</b> {isBot && <span className="badge">AI BOT</span>} {peer.guest && <span className="badge">Guest</span>}
          <div className="muted small">{isBot ? 'You are talking to a computer program' : <>{peer.online ? '● Online' : '○ Offline'} · {peer.gender} · <Rating user={peer} /></>}</div>
          {peer.bio && <div className="small ellipsis">{peer.bio}</div>}
        </div>
        <div className="row wrap">
          {saved && !peer.friend && <button className="btn" onClick={addFriend}>Add friend</button>}
          {!isBot && <button className="btn" onClick={() => setModal('report')}>Report</button>}
          {!isBot && <button className="btn" onClick={() => setModal('block')}>Block</button>}
          {!ended && type !== 'friend' && <button className="btn danger" onClick={finish}>{isBot ? 'Exit bot' : 'End'}</button>}
          {type === 'random' && <button className="btn primary" onClick={next}>Next ⏭</button>}
        </div>
      </div>

      <div className="messages" aria-live="polite">
        {messages.length === 0 && <div className="state">Say hello! 👋</div>}
        {messages.map((m) => (
          <div key={m.id} className={'bubble ' + (m.from === me.id ? 'mine' : '')}>
            {m.text}
            <small>{time(m.at)}{m.from === me.id && !isBot ? ' · ' + TICKS[m.status] : ''}</small>
          </div>
        ))}
        {chat.typing && <div className="bubble typing"><i /><i /><i /></div>}
        <div ref={end} />
      </div>

      {ended ? (
        <div className="ended">
          <span>{ended}</span>
          {saved && messages.some((m) => m.from === me.id) && messages.some((m) => m.from !== me.id) && <button className="btn" onClick={() => setModal('rate')}>Rate chat</button>}
          {isBot ? <button className="btn primary" onClick={() => find('any')}>Find a human</button> : <button className="btn primary" onClick={() => find(chat.pref || pref)}>Find someone new</button>}
        </div>
      ) : (
        <>
          {isBot && <div className="ended"><button className="btn" onClick={() => { leave(); find('any'); }}>Return to human matching</button></div>}
          <form className="composer" onSubmit={submit}>
            <button type="button" className="btn icon" title="Conversation starter" aria-label="Conversation starter" onClick={() => setText(STARTERS[Math.floor(Math.random() * STARTERS.length)])}>💡</button>
            <input aria-label="Message" placeholder="Type a message…" maxLength={1000} value={text} onChange={onType} />
            <button className="btn primary" disabled={!text.trim()}>Send</button>
          </form>
        </>
      )}

      {modal === 'report' && <ReportModal onClose={() => setModal(null)} onSend={async (data) => {
        const r = await send('user:report', { cid, ...data });
        if (!r.error) { toast('Report sent. That person is now blocked for you.'); setModal(null); setChat(null); }
      }} />}
      {modal === 'block' && (
        <Modal title={`Block ${peer.username}?`} onClose={() => setModal(null)}>
          <p>You won't be matched or messaged by them again.</p>
          <div className="row"><button className="btn danger" onClick={block}>Block</button><button className="btn" onClick={() => setModal(null)}>Cancel</button></div>
        </Modal>
      )}
      {modal === 'rate' && <RateModal cid={cid} toast={toast} onClose={() => setModal(null)} />}
    </div>
  );
}

function ReportModal({ onClose, onSend }) {
  const [reason, setReason] = useState('harassment');
  const [details, setDetails] = useState('');
  return (
    <Modal title="Report this person" onClose={onClose}>
      <label>Reason<select value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="harassment">Harassment or hate</option><option value="sexual">Unwanted sexual content</option><option value="underage">Appears under 18</option><option value="spam">Spam or scam</option><option value="other">Something else</option>
      </select></label>
      <label>Details (optional)<textarea maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} /></label>
      <div className="row"><button className="btn danger" onClick={() => onSend({ reason, details })}>Send report</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

function RateModal({ cid, toast, onClose }) {
  const [stars, setStars] = useState(0);
  const [feedback, setFeedback] = useState('');
  const submit = async () => {
    try { await api('/ratings', 'POST', { cid, stars, feedback }); toast('Thanks for your rating.'); } catch (err) { toast(err.message); }
    onClose();
  };
  return (
    <Modal title="How was this conversation?" onClose={onClose}>
      <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} stars`} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}</div>
      <label>Feedback (optional, seen only by moderators)<textarea maxLength={300} value={feedback} onChange={(e) => setFeedback(e.target.value)} /></label>
      <div className="row"><button className="btn primary" disabled={!stars} onClick={submit}>Submit</button><button className="btn" onClick={onClose}>Skip</button></div>
    </Modal>
  );
}
