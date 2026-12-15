#!/usr/bin/env node
// Local mode — Claude Desktop. Reads image files from the computer.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

const server = createServer({ mode: "local" });
await server.connect(new StdioServerTransport());
console.error("bunny-images MCP running (stdio)");
