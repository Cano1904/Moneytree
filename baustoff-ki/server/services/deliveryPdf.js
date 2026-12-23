// Lieferschein als PDF: Positionen, Abweichungen, Unterschrift, Fotos. Lieferantennamen stehen bewusst nicht darauf (geht an den Kunden).
import PDFKit from 'pdfkit';
import { fmtDate, fmtDateTime, fmtQty } from '../../shared/format.js';
import { issueLabel } from '../../shared/order.js';

const safe = (s) => String(s ?? '').replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff€–—‘’“”„•…Ø]/g, '?');
export function deliveryPdf({ number, project, customer, settings, items, note, receiver, signature, photos = [], date = new Date() }) {
  const doc = new PDFKit({ size: 'A4', margins: { top: 50, bottom: 50, left: 50, right: 50 }, info: { Title: `Lieferschein ${number}` } });
  const chunks = [];
  const done = new Promise((ok, no) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => ok(Buffer.concat(chunks))); doc.on('error', no); });
  const X = { text: 50, qty: 365, state: 450 };
  let y = 50;
  const room = (h) => { if (y + h > 780) { doc.addPage(); y = 50; } };
  doc.font('Helvetica-Bold').fontSize(13).text(safe(settings.company_name), 50, y);
  doc.font('Helvetica').fontSize(9).fillColor('#555').text(safe(String(settings.company_address || '').replace(/\n/g, ', ')), 50, y + 17).fillColor('#000');
  y = 100;
  doc.font('Helvetica-Bold').fontSize(20).text(`Lieferschein ${safe(number)}`, 50, y); y += 34;
  doc.fontSize(10);
  for (const [k, v] of [['Bauvorhaben', project.name], ['Baustelle', project.site], ['Kunde', customer], ['Geliefert am', fmtDate(date)]]) if (v) { doc.font('Helvetica').fillColor('#555').text(k, 50, y); doc.fillColor('#000').text(safe(v), 150, y, { width: 395 }); y = Math.max(doc.y, y + 14) + 2; }
  y += 14;
  doc.font('Helvetica-Bold').fontSize(9).text('Material', X.text, y).text('Angekommen', X.qty, y, { width: 75, align: 'right' }).text('Bemerkung', X.state, y);
  y += 14; doc.moveTo(50, y).lineTo(545, y).strokeColor('#999').lineWidth(0.5).stroke(); y += 6;
  for (const i of items) {
    const remark = i.issue ? `${issueLabel(i.issue)}: ${fmtQty(i.issue_qty)} ${i.unit || ''}${i.note ? `\n${i.note}` : ''}` : 'in Ordnung';
    doc.font('Helvetica').fontSize(9);
    const h = Math.max(doc.heightOfString(safe(i.text), { width: 305 }), doc.heightOfString(safe(remark), { width: 95 }));
    room(h + 10);
    doc.text(safe(i.text), X.text, y, { width: 305 }).text(`${fmtQty(i.qty)} ${safe(i.unit || '')}`, X.qty, y, { width: 75, align: 'right' });
    doc.font(i.issue ? 'Helvetica-Bold' : 'Helvetica').text(safe(remark), X.state, y, { width: 95 });
    y += h + 5; doc.moveTo(50, y).lineTo(545, y).strokeColor('#ddd').stroke(); y += 5;
  }
  if (note) { doc.font('Helvetica').fontSize(9); const h = doc.heightOfString(safe(note), { width: 495 }); room(h + 24); y += 8; doc.text(safe(note), 50, y, { width: 495 }); y += h + 6; }
  room(130); y += 18;
  if (signature) { doc.image(signature, 50, y, { fit: [220, 70] }); y += 74; } else { doc.font('Helvetica').fontSize(9).fillColor('#555').text('Ohne Unterschrift erfasst', 50, y + 50).fillColor('#000'); y += 74; }
  doc.moveTo(50, y).lineTo(290, y).strokeColor('#333').stroke();
  doc.font('Helvetica').fontSize(9).text(safe([receiver && `Angenommen von ${receiver}`, `${fmtDateTime(date)} Uhr`].filter(Boolean).join(', ')), 50, y + 5);
  let shown = 0;
  for (const p of photos) {
    let img; try { img = doc.openImage(p); } catch { continue; } // andere Bildformate liegen als Datei in der Projektakte
    if (shown % 2 === 0) doc.addPage();
    doc.image(img, 50, 50 + (shown % 2) * 365, { fit: [495, 345], align: 'center' });
    shown++;
  }
  doc.end();
  return done;
}
