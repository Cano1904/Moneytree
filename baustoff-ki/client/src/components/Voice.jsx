// Sprachnachricht aufnehmen und anhören (Safari braucht zum Abspielen eine lokale Kopie der Datei)
import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useToast } from './ui.jsx';

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const MAX = 180;
export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

export function VoiceRecorder({ onFile }) {
  const [sec, setSec] = useState(null);
  const rec = useRef(null);
  const toast = useToast();
  useEffect(() => { if (sec === null) return undefined; const t = setInterval(() => setSec((s) => s + 1), 1000); return () => clearInterval(t); }, [sec === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sec >= MAX) rec.current?.stop(); }, [sec]);
  useEffect(() => () => { if (rec.current?.state === 'recording') { rec.current.onstop = null; rec.current.stop(); } rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const parts = [];
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); setSec(null);
        const type = (r.mimeType || 'audio/mp4').split(';')[0];
        if (parts.length) onFile(new File(parts, `Sprachnachricht ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }).replace(':', '.')}.${type.includes('webm') ? 'webm' : 'm4a'}`, { type }));
      };
      r.start(); rec.current = r; setSec(0);
    } catch { toast('Das Mikrofon ist nicht freigegeben. Sie können auch die Mikrofon-Taste der Handy-Tastatur zum Diktieren nutzen.', 'err', 7000); }
  };
  if (!canRecord()) return null;
  return sec === null ? <button type="button" className="btn bigpick" onClick={start}><Icon name="mic" size={24} /> Sprachnachricht</button>
    : <button type="button" className="btn bigpick recording" onClick={() => rec.current.stop()}><i /> {clock(sec)} · Aufnahme beenden</button>;
}

export function VoicePlayer({ src, name }) {
  const [url, setUrl] = useState(null);
  const [state, setState] = useState('');
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const load = async () => {
    setState('lädt …');
    try { const r = await fetch(src); if (!r.ok) throw new Error(); setUrl(URL.createObjectURL(await r.blob())); setState(''); } catch { setState('nicht abspielbar'); }
  };
  if (url) return <audio controls autoPlay src={url} onError={() => { setUrl(null); setState('auf diesem Gerät nicht abspielbar'); }} aria-label={name} />;
  return <button type="button" className="btn sm" onClick={load}><Icon name="mic" size={16} /> {state || 'Anhören'}</button>;
}
