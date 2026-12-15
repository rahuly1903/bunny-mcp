// Only these folders may be used. Set ALLOWED_FOLDERS="folder-one,folder-two"
const raw = (process.env.ALLOWED_FOLDERS || "").split(",").map((s) => s.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean);
if (!raw.length) throw new Error('Set ALLOWED_FOLDERS, e.g. ALLOWED_FOLDERS="banners,products"');

export const ALLOWED = raw;

// exact match (case-insensitive) — returns the configured name, or null
export function resolveFolder(input) {
  if (!input) return null;
  const v = String(input).trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  return ALLOWED.find((f) => f.toLowerCase() === v) || null;
}

export const folderList = () => ALLOWED.map((f) => `"${f}"`).join(" or ");

export const NO_FOLDER_MSG = () =>
  `No folder given. Ask the user which folder to upload to: ${folderList()}. Do not guess.`;
export const BAD_FOLDER_MSG = (f) =>
  `Folder "${f}" is not allowed. Only ${folderList()} can be used. Nothing was uploaded. Tell the user and ask them to pick one of these.`;
