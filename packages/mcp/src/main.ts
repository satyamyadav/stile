import { serveStdio } from "./serve";

serveStdio().catch((error: Error) => {
  console.error(`stile-mcp: ${error.message}`);
  process.exit(1);
});
