// „Verloren“ mit Grund: ein Tipp genügt, die Auswertung lebt davon
import { useState } from 'react';
import { LOST_REASONS } from '../../../shared/order.js';
import { Field, Modal } from './ui.jsx';

export default function LostDialog({ name, busy, onSave, onClose, initialNote = '' }) {
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState(initialNote);
  return (
    <Modal title="Woran lag es?" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" disabled={busy || !reason} onClick={() => onSave({ lost_reason: reason, note: note.trim() || null })}>Als verloren speichern</button></>}>
      <div className="stack">
        <div className="muted">{name}</div>
        <div className="reasons">{LOST_REASONS.map((r) => <button key={r.id} type="button" className={`btn ${reason === r.id ? 'primary' : ''}`} aria-pressed={reason === r.id} onClick={() => setReason(r.id)}>{r.label}</button>)}</div>
        <Field label="Notiz (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. 8 % unter uns" /></Field>
      </div>
    </Modal>
  );
}
