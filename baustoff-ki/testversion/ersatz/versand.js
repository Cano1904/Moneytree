// Mitteilungen aufs Display und Mails brauchen einen Server und sind in der Testversion aus
const aus = () => { throw new Error('In der Testversion nicht verfügbar'); };
export default { createTransport: aus, generateVAPIDKeys: () => ({ publicKey: '', privateKey: '' }), setVapidDetails() {}, sendNotification: aus };
