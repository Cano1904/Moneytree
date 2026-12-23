// Datei-Upload aus FormData (Dateiname wie bei multer als latin1, siehe fixName)
const lies = async (req) => {
  const files = []; req.body = {};
  for (const [k, v] of req.form || []) {
    if (typeof v === 'string') req.body[k] = v;
    else files.push({ originalname: Buffer.from(v.name, 'utf8').toString('latin1'), mimetype: v.type || 'application/octet-stream', size: v.size, buffer: Buffer.from(await v.arrayBuffer()) });
  }
  return files;
};
const multer = () => ({
  single: () => (req, _res, next) => lies(req).then((f) => { [req.file] = f; next(); }, next),
  array: () => (req, _res, next) => lies(req).then((f) => { req.files = f; next(); }, next),
});
multer.memoryStorage = () => null;
export default multer;
