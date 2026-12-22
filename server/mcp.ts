import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { dbPath, openDb } from "./db.ts";
import { createMcpServer } from "./mcp-server.ts";

await createMcpServer(openDb(dbPath())).connect(new StdioServerTransport());
