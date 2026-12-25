import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./index";
import { openStore } from "./store";

// stdout carries the protocol only
console.log = console.info = console.debug = console.error;

async function main() {
  await createMcpServer(await openStore(process.env)).connect(new StdioServerTransport());
}

main().catch((error: Error) => {
  console.error(`stile-mcp: ${error.message}`);
  process.exit(1);
});
