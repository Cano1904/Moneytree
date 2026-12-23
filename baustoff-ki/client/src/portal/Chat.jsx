// Rückfragen zwischen Kunde und Händler – dieselbe Ansicht für beide Seiten
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { fmtDateTime } from '../../../shared/format.js';

const utc = (s) => (/[zZ]$|\+/.test(s) ? s : `${s.replace(' ', 'T')}Z`);

export default function Chat({ messages, me, other, onSend, disabled, placeholder = 'Nachricht schreiben', empty = 'Noch keine Nachrichten. Hier klären Sie Farbe, Lieferung oder Alternativen.' }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef();
  useEffect(() => { if (end.current) end.current.scrollTop = end.current.scrollHeight; }, [messages.length]);
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try { if ((await onSend(text.trim())) !== undefined) setText(''); } finally { setBusy(false); }
  };
  return (
    <div className="chat">
      <div className="chat-list" ref={end}>
        {messages.length ? messages.map((m) => <div key={m.id} className={`msg ${m.sender === me ? 'mine' : ''}`}><div className="msg-text">{m.text}</div><small>{m.sender === me ? 'Sie' : m.who || other} · {fmtDateTime(utc(m.created_at))}</small></div>)
          : <div className="muted small">{empty}</div>}
      </div>
      {!disabled && (
        <form className="chat-form" onSubmit={send}>
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label="Nachricht" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(e); }} />
          <button className="btn primary" disabled={busy || !text.trim()} aria-label="Nachricht senden"><Icon name="send" /></button>
        </form>
      )}
    </div>
  );
}
