import { promisify } from "util";
import { gzip } from "zlib";
import { API_VERSION, ReporterFactory } from "@stile/types";

export interface HttpOptions {
  /** Base URL of the ingester; "/reports" is added if missing */
  url: string;
  token?: string;
  /** Milliseconds per attempt, default 30000 */
  timeout?: number;
  /** Extra attempts after the first, default 3 */
  retries?: number;
  /** Milliseconds before the first retry, doubling each time, default 500 */
  backoff?: number;
}

const MAX_DELAY = 10000;
const MAX_SERVER_ERROR = 200;
const compress = promisify(gzip);

interface Failure {
  reason: string;
  retry: boolean;
}

/** Problems are reported here, before any request, and never echo a value */
function parseOptions(options: HttpOptions | undefined) {
  const fail = (problem: string): never => {
    throw new Error(`http reporter: ${problem}`);
  };
  const { url, token, timeout = 30000, retries = 3, backoff = 500 } = options ?? ({} as HttpOptions);

  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return fail("url must be a valid http or https URL");
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") fail("url must be a valid http or https URL");
  // fetch refuses URLs with credentials, and its error repeats them
  target.username = "";
  target.password = "";
  target.hash = "";
  const base = target.pathname.replace(/\/+$/, "");
  target.pathname = base.endsWith("/reports") ? base : `${base}/reports`;

  // A header error from fetch would repeat the token
  if (token !== undefined && (typeof token !== "string" || !/^[\x21-\x7e]*$/.test(token))) {
    fail("token must be printable ASCII without spaces");
  }
  if (!Number.isFinite(timeout) || timeout <= 0) fail("timeout must be a number above 0");
  if (!Number.isInteger(retries) || retries < 0) fail("retries must be an integer of 0 or more");
  if (!Number.isFinite(backoff) || backoff < 0) fail("backoff must be a number of 0 or more");

  return { target, token, timeout, retries, backoff };
}

/** The "error" field of a JSON response, shortened, with the token removed */
async function serverError(response: Response, token?: string): Promise<string> {
  try {
    const { error } = (await response.json()) as { error?: unknown };
    // ServiceNow sends { error: { message } }
    const text = typeof error === "string" ? error : (error as { message?: unknown } | undefined)?.message;
    if (typeof text !== "string") return "";
    const safe = token ? text.split(token).join("[redacted]") : text;
    return safe.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").slice(0, MAX_SERVER_ERROR);
  } catch {
    return "";
  }
}

/** Only a code or a fixed phrase: fetch messages can repeat request details */
function networkFailure(error: unknown, timeout: number): Failure {
  const { name, cause } = error as { name?: string; cause?: { code?: string; message?: string } };
  if (name === "TimeoutError") return { reason: `timed out after ${timeout}ms`, retry: true };
  if (cause?.message === "unexpected redirect") return { reason: "the server redirected", retry: false };
  return { reason: cause?.code ? `network error (${cause.code})` : "network error", retry: true };
}

export interface Delivery {
  target: URL;
  headers: Record<string, string>;
  body: string | Buffer;
  timeout: number;
  retries: number;
  backoff: number;
  /** Removed from any error text the server sends back */
  secret?: string;
  /** Why an accepted response is still a failure, if it is */
  check?: (response: Response) => Promise<string | undefined>;
}

/** Posts the body, retrying what may pass on another try */
export async function deliver({ target, headers, body, timeout, retries, backoff, secret, check }: Delivery): Promise<void> {
  // The query string is left out of messages, as it may hold a secret
  const shown = `${target.origin}${target.pathname}`;

  const attempt = async (): Promise<Failure | undefined> => {
    try {
      const response = await fetch(target, {
        method: "POST",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(timeout),
      });
      if (response.ok) {
        const reason = await check?.(response);
        await response.body?.cancel().catch(() => undefined);
        return reason ? { reason, retry: false } : undefined;
      }
      const detail = await serverError(response, secret);
      return {
        reason: `status ${response.status}${detail ? ` (${detail})` : ""}`,
        retry: response.status >= 500 || response.status === 429,
      };
    } catch (error) {
      return networkFailure(error, timeout);
    }
  };

  for (let tries = 1; ; tries++) {
    const failure = await attempt();
    if (!failure) return;
    if (!failure.retry || tries > retries) {
      throw new Error(`POST ${shown} failed after ${tries} attempt${tries === 1 ? "" : "s"}: ${failure.reason}`);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(backoff * 2 ** (tries - 1), MAX_DELAY)));
  }
}

export const http: ReporterFactory = (options?: HttpOptions) => {
  const { target, token, timeout, retries, backoff } = parseOptions(options);
  const headers: Record<string, string> = { "Content-Type": "application/json", "Content-Encoding": "gzip" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  return {
    name: "http",
    apiVersion: API_VERSION,
    remote: true,
    async send(report) {
      const body = await compress(JSON.stringify(report));
      await deliver({ target, headers, body, timeout, retries, backoff, secret: token });
    },
  };
};
