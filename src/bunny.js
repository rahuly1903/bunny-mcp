// Bunny Storage helpers
import crypto from "node:crypto";
import path from "node:path";

const ZONE = process.env.BUNNY_STORAGE_ZONE;
const KEY = process.env.BUNNY_STORAGE_KEY;
const HOST = process.env.BUNNY_STORAGE_HOST || "storage.bunnycdn.com";
const CDN = (process.env.BUNNY_CDN_URL || "").replace(/\/+$/, ""); // e.g. https://my-images.b-cdn.net
export const MAX_BYTES = Number(process.env.MAX_UPLOAD_MB || 10) * 1024 * 1024;

const MIME = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif",
};
const EXT_BY_MIME = Object.fromEntries(Object.entries(MIME).map(([e, m]) => [m, e]));

export function checkEnv() {
  const missing = ["BUNNY_STORAGE_ZONE", "BUNNY_STORAGE_KEY", "BUNNY_CDN_URL"].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing env: ${missing.join(", ")}`);
}

export function extFor(name, mime) {
  const e = path.extname(name || "").toLowerCase();
  if (MIME[e]) return e;
  if (mime && EXT_BY_MIME[mime.split(";")[0].trim()]) return EXT_BY_MIME[mime.split(";")[0].trim()];
  return null;
}

export const mimeFor = (ext) => MIME[ext] || "application/octet-stream";

// "Products/Ring 01/" -> "products/ring-01"
export function cleanFolder(folder = "") {
  return folder
    .split("/")
    .map((p) => p.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter((p) => p && p !== "." && p !== "..")
    .join("/");
}

// keeps base name readable, adds short unique suffix so nothing gets overwritten
export function makeFileName(original, ext, keepName = false) {
  const base = path.basename(original || "image", path.extname(original || ""))
    .toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "image";
  if (keepName) return base + ext;
  return `${base}-${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}${ext}`;
}

const storageUrl = (p) => `https://${HOST}/${ZONE}/${p.split("/").map(encodeURIComponent).join("/")}`;
const publicUrl = (p) => `${CDN}/${p.split("/").map(encodeURIComponent).join("/")}`;

export async function upload(buffer, { folder, fileName, ext, keepName }) {
  checkEnv();
  if (!buffer?.length) throw new Error("Empty file");
  if (buffer.length > MAX_BYTES) throw new Error(`File too large (${(buffer.length / 1048576).toFixed(1)}MB, max ${MAX_BYTES / 1048576}MB)`);
  const dir = folder; // already validated against ALLOWED_FOLDERS
  if (!dir) throw new Error("Folder required");
  const name = makeFileName(fileName, ext, keepName);
  const key = dir ? `${dir}/${name}` : name;
  const res = await fetch(storageUrl(key), {
    method: "PUT",
    headers: { AccessKey: KEY, "Content-Type": mimeFor(ext) },
    body: buffer,
  });
  if (!res.ok) throw new Error(`Bunny upload failed: ${res.status} ${await res.text()}`);
  return { url: publicUrl(key), path: key, bytes: buffer.length };
}

export async function list(folder = "") {
  checkEnv();
  const dir = folder; // already validated
  const res = await fetch(storageUrl(dir ? dir + "/" : ""), { headers: { AccessKey: KEY, Accept: "application/json" } });
  if (!res.ok) throw new Error(`Bunny list failed: ${res.status} ${await res.text()}`);
  const items = await res.json();
  return items.map((i) => {
    const p = dir ? `${dir}/${i.ObjectName}` : i.ObjectName;
    return i.IsDirectory
      ? { type: "folder", name: i.ObjectName, path: p }
      : { type: "file", name: i.ObjectName, path: p, bytes: i.Length, url: publicUrl(p), modified: i.LastChanged };
  });
}
