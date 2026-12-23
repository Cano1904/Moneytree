// Im Browser gibt es nur einen Betrieb, deshalb kein Kontext nötig
export class AsyncLocalStorage { getStore() { return undefined; } run(_, f, ...a) { return f(...a); } static bind(f) { return f; } }
