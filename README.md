# Bunny Images MCP (team)

Lets your team upload images to Bunny CDN from Claude (web, desktop, mobile), but **only into the folders you allow**.

## How it behaves
- The user names a folder, Claude uploads there.
- No folder named: Claude asks "banners or products?"
- Any other folder (or a subfolder like `banners/x`): **blocked on the server**, nothing uploaded.
- **Image attached in chat or on the device**: Claude gives a one-time upload link (30 min, locked to that folder). The user picks the images and gets CDN URLs, and Claude can read the URLs back.
- **Image URL**: Claude uploads it directly.
- No delete tool. File names get a unique suffix, so nothing gets overwritten.
- Types: jpg, png, webp, gif, avif · max 10MB.

## Tools
`list_allowed_folders`, `create_upload_link`, `get_upload_results`, `upload_image_from_url`, `list_images`
(local Desktop mode adds `upload_image_from_path` instead of the upload-link tools)

## Deploy (Railway)
1. Push this folder to GitHub, then create a new Railway project from the repo (start command `npm start`).
2. Add variables from `.env.example`: Bunny details, `ALLOWED_FOLDERS`, `MCP_SECRETS`.
3. Generate a domain in Railway → Settings → Networking. Set `PUBLIC_URL` to it.

## Give access to a team member
1. Add them to `MCP_SECRETS` with `name:<openssl rand -hex 24>` and redeploy.
2. Send them their own URL: `https://your-app.up.railway.app/mcp/<their-secret>`
3. They add it in claude.ai → Settings → Connectors → **Add custom connector** (name: Bunny Images, URL: the one above).
   It then works in Claude web, Desktop and mobile.
   - On a Team or Enterprise plan, only an owner can add custom connectors. The owner adds it once for the org; in that case use one shared secret.
4. To remove someone, delete their entry from `MCP_SECRETS` and redeploy.

Uploads are logged with the person's name in the Railway logs.

## Optional: local Desktop mode (upload files straight from disk)
`npm install`, then in `claude_desktop_config.json`:
```json
"bunny-images": {
  "command": "node",
  "args": ["/full/path/bunny-mcp/src/stdio.js"],
  "env": { "BUNNY_STORAGE_ZONE": "...", "BUNNY_STORAGE_KEY": "...", "BUNNY_CDN_URL": "...", "ALLOWED_FOLDERS": "banners,products" }
}
```
Note: this puts the Bunny password on that person's computer. Use the Railway connector for the team.
