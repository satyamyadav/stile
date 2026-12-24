/** HTTP service that receives reports and saves them to a store (TRD section 9). */
import { createHash, timingSafeEqual } from "crypto";
import fastify, { FastifyError, FastifyInstance, FastifyRequest } from "fastify";
import { promisify } from "util";
import { gunzip } from "zlib";
import { Store, validateReport } from "@stile/types";

export interface IngestOptions {
  store: Store;
  /** Bearer tokens that may send reports */
  tokens: string[];
  /** Largest report in bytes, both as sent and decompressed */
  bodyLimit?: number;
}

export const DEFAULT_BODY_LIMIT = 50 * 1024 * 1024;

const inflate = promisify(gunzip);
const digest = (value: string) => createHash("sha256").update(value).digest();
const httpError = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

export function createIngestServer(options: IngestOptions): FastifyInstance {
  const tokens = options.tokens.filter((token) => token.trim() !== "").map(digest);
  if (!tokens.length) throw new Error("The ingester requires at least one token");

  const bodyLimit = options.bodyLimit ?? DEFAULT_BODY_LIMIT;
  const server = fastify({ bodyLimit });

  /** Compares digests of equal length against every token, so timing tells nothing */
  const authorized = (header: string | undefined): boolean => {
    const match = /^Bearer (.+)$/i.exec(header ?? "");
    if (!match) return false;
    const given = digest(match[1] as string);
    return tokens.reduce((ok, token) => timingSafeEqual(given, token) || ok, false);
  };

  server.removeAllContentTypeParsers();
  server.addContentTypeParser("application/json", { parseAs: "buffer" }, async (request: FastifyRequest, body: Buffer) => {
    let data = body;
    const encoding = request.headers["content-encoding"]?.toLowerCase() ?? "identity";
    if (encoding === "gzip") {
      try {
        data = await inflate(data, { maxOutputLength: bodyLimit });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") {
          throw httpError(413, "Report is too large");
        }
        throw httpError(400, "Body is not valid gzip");
      }
    } else if (encoding !== "identity") {
      throw httpError(415, "Unsupported content encoding");
    }
    try {
      return JSON.parse(data.toString("utf8"));
    } catch {
      // The parser's own message would quote the body
      throw httpError(400, "Body is not valid JSON");
    }
  });

  server.setErrorHandler((error: FastifyError, _request, reply) => {
    const status = error.statusCode ?? 500;
    reply.code(status).send({ error: status < 500 ? error.message : "Internal error" });
  });

  server.get("/health", async () => ({ status: "ok" }));

  server.post(
    "/reports",
    {
      // Runs before the body is read, so strangers cannot make the server decompress anything
      onRequest: async (request, reply) => {
        if (!authorized(request.headers.authorization)) {
          return reply.code(401).header("www-authenticate", "Bearer").send({ error: "Unauthorized" });
        }
      },
    },
    async (request, reply) => {
      const { report, problems } = validateReport(request.body);
      if (!report) return reply.code(400).send({ error: "Invalid report", problems });
      try {
        await options.store.save(report);
      } catch (error) {
        console.error(`stile-ingest: saving a report failed: ${String((error as Error)?.message).slice(0, 300)}`);
        return reply.code(503).send({ error: "The report could not be saved; try again later" });
      }
      return { saved: true, scanId: report.scan.scanId };
    }
  );

  return server;
}
