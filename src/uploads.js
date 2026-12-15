// One-time upload links (in memory — fine for a single Railway instance)
import crypto from "node:crypto";

const TTL_MIN = Number(process.env.UPLOAD_LINK_MINUTES || 30);
const MAX_FILES = Number(process.env.UPLOAD_LINK_MAX_FILES || 50);
const store = new Map();

export function createTicket(folder, user) {
  const id = crypto.randomBytes(18).toString("base64url");
  const t = { id, folder, user, files: [], created: Date.now(), expires: Date.now() + TTL_MIN * 60_000 };
  store.set(id, t);
  return t;
}

export function getTicket(id) {
  const t = store.get(id);
  if (!t) return null;
  if (Date.now() > t.expires + 6 * 3600_000) { store.delete(id); return null; } // keep results 6h after expiry
  return t;
}

export const isOpen = (t) => t && Date.now() <= t.expires && t.files.length < MAX_FILES;
export { TTL_MIN, MAX_FILES };

setInterval(() => { for (const [id] of store) getTicket(id); }, 10 * 60_000).unref();
