import fs from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { upload, list, extFor, MAX_BYTES } from "./bunny.js";
import { ALLOWED, resolveFolder, folderList, NO_FOLDER_MSG, BAD_FOLDER_MSG } from "./folders.js";
import { createTicket, getTicket, TTL_MIN } from "./uploads.js";

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (msg) => ({ isError: true, content: [{ type: "text", text: msg }] });

// returns [folder, null] or [null, errorResult]
function checkFolder(input) {
  if (!input || !String(input).trim()) return [null, fail(NO_FOLDER_MSG())];
  const f = resolveFolder(input);
  return f ? [f, null] : [null, fail(BAD_FOLDER_MSG(input))];
}

const folderArg = () =>
  z.string().optional().describe(
    `Target folder. Only ${folderList()} allowed. Use ONLY the folder the user named. If they did not name one, leave empty or ask them first — never guess or pick one yourself.`
  );

function blockedHost(u) {
  const h = u.hostname.toLowerCase();
  return h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.startsWith("[");
}

/**
 * mode "local"  -> Claude Desktop (stdio): can read files on the computer
 * mode "remote" -> Railway (HTTP): gives one-time upload links. Needs baseUrl.
 */
export function createServer({ mode = "remote", baseUrl = "", user = "" } = {}) {
  const server = new McpServer(
    { name: "bunny-images", version: "2.0.0" },
    {
      instructions:
        `Uploads images to Bunny CDN. Allowed folders: ${folderList()} — no others. ` +
        `If the user did not say which folder, ask them to choose one of these before calling any upload tool. ` +
        `If they name any other folder, do not upload; tell them only ${folderList()} are allowed. ` +
        (mode === "remote"
          ? "To upload an image attached in chat or a file on the user's computer: 1) call create_upload_link with the folder, " +
            "2) upload the file YOURSELF by running the curlCommand it returns (replace FILE_PATH with the real path; run it in your sandbox for chat attachments, or on the user's computer for local files), " +
            "3) give the user the url from the curl response. Repeat the curl for each file on the same link. " +
            "Only if you cannot run commands or the request is blocked, give the user uploadUrl to open, then call get_upload_results when they say done."
          : "For files on this computer use upload_image_from_path."),
    }
  );

  server.registerTool("list_allowed_folders", {
    title: "Allowed folders",
    description: "Show the folders images may be uploaded to.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => ok({ allowedFolders: ALLOWED }));

  if (mode === "remote") {
    server.registerTool("create_upload_link", {
      title: "Create upload link",
      description:
        `Create a one-time upload link locked to the chosen folder, for images attached in chat or on the user's computer. ` +
        `Returns curlCommand to upload files yourself, and uploadUrl (a web page) as a fallback for the user. Valid ${TTL_MIN} minutes.`,
      inputSchema: { folder: folderArg() },
    }, async ({ folder }) => {
      const [f, err] = checkFolder(folder);
      if (err) return err;
      const t = createTicket(f, user);
      return ok({
        uploadUrl: `${baseUrl}/u/${t.id}`,
        uploadId: t.id,
        folder: f,
        expiresInMinutes: TTL_MIN,
        curlCommand: `curl -sS -X POST "${baseUrl}/u/${t.id}/file" -H "x-file-name: FILE_NAME" --data-binary @"FILE_PATH"`,
        note: "Run curlCommand yourself for each file (FILE_NAME = file name with extension, URL-encoded; FILE_PATH = full path). Response JSON has the CDN url. If you can't run commands, give uploadUrl to the user instead.",
      });
    });

    server.registerTool("get_upload_results", {
      title: "Get uploaded URLs",
      description: "Get the CDN URLs of images uploaded through an upload link.",
      inputSchema: { uploadId: z.string() },
      annotations: { readOnlyHint: true },
    }, async ({ uploadId }) => {
      const t = getTicket(uploadId);
      if (!t) return fail("Upload link not found or expired.");
      return ok({ folder: t.folder, count: t.files.length, files: t.files, linkOpen: Date.now() <= t.expires });
    });
  }

  server.registerTool("upload_image_from_url", {
    title: "Upload image from URL",
    description: "Download an image from a public URL and store it in an allowed folder. Returns the CDN URL.",
    inputSchema: { imageUrl: z.string().url(), folder: folderArg(), fileName: z.string().optional() },
  }, async ({ imageUrl, folder, fileName }) => {
    const [f, err] = checkFolder(folder);
    if (err) return err;
    try {
      const u = new URL(imageUrl);
      if (!/^https?:$/.test(u.protocol) || blockedHost(u)) throw new Error("URL not allowed");
      const res = await fetch(u, { redirect: "follow" });
      if (!res.ok) throw new Error(`Download failed: ${res.status}`);
      if (Number(res.headers.get("content-length") || 0) > MAX_BYTES) throw new Error(`Image too large (max ${MAX_BYTES / 1048576}MB)`);
      const type = res.headers.get("content-type") || "";
      const name = fileName || decodeURIComponent(path.basename(u.pathname)) || "image";
      const ext = extFor(name, type) || extFor("", type);
      if (!ext) throw new Error(`Not a supported image (content-type: ${type || "unknown"})`);
      const r = await upload(Buffer.from(await res.arrayBuffer()), { folder: f, fileName: name, ext });
      console.log(`[upload] ${user || "local"} -> ${r.path}`);
      return ok(r);
    } catch (e) { return fail(`Error: ${e.message}`); }
  });

  if (mode === "local") {
    server.registerTool("upload_image_from_path", {
      title: "Upload local image files",
      description: "Upload image files from this computer to an allowed folder. Returns CDN URLs.",
      inputSchema: { filePaths: z.array(z.string()).min(1).max(50).describe("Absolute file paths"), folder: folderArg() },
    }, async ({ filePaths, folder }) => {
      const [f, err] = checkFolder(folder);
      if (err) return err;
      const results = [];
      for (const fp of filePaths) {
        try {
          const ext = extFor(fp);
          if (!ext) throw new Error("Unsupported image type");
          if ((await fs.stat(fp)).size > MAX_BYTES) throw new Error(`Too large (max ${MAX_BYTES / 1048576}MB)`);
          results.push({ file: fp, ...(await upload(await fs.readFile(fp), { folder: f, fileName: path.basename(fp), ext })) });
        } catch (e) { results.push({ file: fp, error: e.message }); }
      }
      return ok(results);
    });
  }

  server.registerTool("list_images", {
    title: "List images",
    description: "List images in an allowed folder with their CDN URLs.",
    inputSchema: { folder: folderArg() },
    annotations: { readOnlyHint: true },
  }, async ({ folder }) => {
    const [f, err] = checkFolder(folder);
    if (err) return err;
    try { return ok((await list(f)).filter((i) => i.type === "file")); } catch (e) { return fail(`Error: ${e.message}`); }
  });

  return server;
}
