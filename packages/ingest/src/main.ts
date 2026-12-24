import { start } from "./start";

start(process.env).then(
  ({ server, address }) => {
    console.log(`stile-ingest listening on ${address}`);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => void server.close().then(() => process.exit(0)));
    }
  },
  (error: Error) => {
    console.error(`stile-ingest: ${error.message}`);
    process.exit(1);
  }
);
