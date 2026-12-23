// Mitteilungen auf diesem Gerät ein- und ausschalten (Web-Push)
import { api } from './api.js';
import { TEST } from './testversion.js';

const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const pushSupport = () => {
  if (TEST) return 'test';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return Notification.permission === 'denied' ? 'gesperrt' : 'ja';
  return iPhone() && !installed() ? 'iphone' : 'nein';
};
const registration = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => { setTimeout(() => no(new Error('Bitte die Seite neu laden und noch einmal versuchen')), 6000); })]);
const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function currentSub() { try { return await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() || null; } catch { return null; } }

export async function pushOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Mitteilungen wurden nicht erlaubt');
  const reg = await registration();
  const { key } = await api.get('/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); } catch { throw new Error('Dieser Browser konnte sich nicht für Mitteilungen anmelden'); }
  }
  await api.post('/push', { subscription: sub.toJSON() });
}
export async function pushOff() {
  const sub = await currentSub();
  if (!sub) return;
  await api.request('DELETE', '/push', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}
/** Beim Start: ein schon angemeldetes Gerät gehört immer dem Konto, das gerade offen ist. */
export async function pushRenew() {
  if (pushSupport() !== 'ja' || Notification.permission !== 'granted') return;
  const sub = await currentSub();
  if (sub) api.request('POST', '/push', { subscription: sub.toJSON() }, { track: false }).catch(() => {});
}
