// Remote mode — Railway. Team adds it as a custom connector in claude.ai (web + desktop + mobile).
// Connector URL per person: https://your-app.up.railway.app/mcp/<their-secret>
import crypto from "node:crypto";
import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto; // Node 18 fix
import { checkEnv, upload, extFor, MAX_BYTES } from "./bunny.js";
import { getTicket, isOpen, MAX_FILES } from "./uploads.js";
import { uploadPage } from "./page.js";

checkEnv();

// MCP_SECRETS="rahul:longsecret1,kunal:longsecret2"  (one per person, so you can revoke one)
const USERS = (process.env.MCP_SECRETS || "").split(",").map((p) => p.trim()).filter(Boolean).map((p) => {
  const i = p.indexOf(":");
  return { name: p.slice(0, i), secret: p.slice(i + 1) };
});
if (!USERS.length || USERS.some((u) => !u.name || u.secret.length < 24)) {
  throw new Error('Set MCP_SECRETS="name:secret,name2:secret2" (each secret 24+ chars)');
}

const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const findUser = (s) => (s ? USERS.find((u) => safeEq(s, u.secret)) : null);

const baseUrl = (req) =>
  (process.env.PUBLIC_URL || `${req.headers["x-forwarded-proto"] || req.protocol}://${req.headers["x-forwarded-host"] || req.get("host")}`).replace(/\/+$/, "");

const app = express();
app.set("trust proxy", true);

// ---------- MCP endpoint ----------
function auth(req, res, next) {
  const u = findUser(req.params.secret) || findUser((req.headers.authorization || "").replace(/^Bearer\s+/i, ""));
  if (!u) return res.status(401).json({ error: "Unauthorized" });
  req.user = u.name;
  next();
}

async function handleMcp(req, res) {
  try {
    const server = createServer({ mode: "remote", baseUrl: baseUrl(req), user: req.user });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); // stateless
    res.on("close", () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
  }
}
const notAllowed = (_q, res) => res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });

app.post(["/mcp/:secret", "/mcp"], express.json({ limit: "1mb" }), auth, handleMcp);
app.get(["/mcp", "/mcp/:secret"], notAllowed);
app.delete(["/mcp", "/mcp/:secret"], notAllowed);

// ---------- Upload page (one-time link) ----------
app.get("/u/:id", (req, res) => {
  const t = getTicket(req.params.id);
  res.set("Cache-Control", "no-store").set("X-Robots-Tag", "noindex");
  if (!t) return res.status(404).send(uploadPage({ error: "This upload link is invalid or has expired. Ask Claude for a new one." }));
  res.send(uploadPage({ ticket: t, open: isOpen(t), maxMb: MAX_BYTES / 1048576 }));
});

app.post("/u/:id/file", express.raw({ type: () => true, limit: MAX_BYTES + 1024 }), async (req, res) => {
  const t = getTicket(req.params.id);
  if (!t) return res.status(404).json({ error: "Link expired" });
  if (!isOpen(t)) return res.status(410).json({ error: t.files.length >= MAX_FILES ? `Max ${MAX_FILES} files per link` : "Link expired" });
  try {
    const name = decodeURIComponent(req.get("x-file-name") || "image");
    const ext = extFor(name, req.get("content-type")); // curl sends no image type, so the extension decides
    if (!ext) throw new Error("Only .jpg .png .webp .gif .avif allowed");
    const r = await upload(req.body, { folder: t.folder, fileName: name, ext }); // folder is locked to the ticket
    t.files.push({ originalName: name, ...r });
    console.log(`[upload] ${t.user} -> ${r.path}`);
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/", (_q, res) => res.send("bunny-images MCP ok"));
app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.type === "entity.too.large" ? `File too large (max ${MAX_BYTES / 1048576}MB)` : "Server error" }));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`bunny-images MCP on :${port} — users: ${USERS.map((u) => u.name).join(", ")}`));
