/** The MCP server over stdio, on the store the environment names */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./index";
import { openStore } from "./store";

export async function serveStdio(): Promise<void> {
  // stdout carries the protocol only
  console.log = console.info = console.debug = console.error;
  await createMcpServer(await openStore(process.env)).connect(new StdioServerTransport());
}
