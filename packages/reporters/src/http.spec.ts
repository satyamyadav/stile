import { createServer, IncomingHttpHeaders, Server, ServerResponse } from "http";
import { AddressInfo } from "net";
import { gunzipSync } from "zlib";
import { http } from "./http";
import { testReport } from "./testReport";

const run = { project: "demo", root: "/tmp" };
const TOKEN = "s3cret-token-value";

interface Received {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

describe("http reporter", () => {
  let server: Server;
  let base: string;
  let received: Received[];
  let respond: (response: ServerResponse) => void;

  const reply = (status: number, body = "") => (response: ServerResponse) => {
    response.statusCode = status;
    response.end(body);
  };
  const send = (options: object = {}) =>
    http({ url: base, token: TOKEN, backoff: 1, ...options }, run).send(testReport());
  const failure = (options?: object): Promise<Error> =>
    send(options).then(
      () => {
        throw new Error("expected a failure");
      },
      (error) => error
    );

  beforeEach(async () => {
    received = [];
    respond = reply(201);
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => {
        const { method, url, headers } = request;
        received.push({ method, url, headers, body: Buffer.concat(chunks) });
        respond(response);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("posts the report as gzipped JSON with the token", async () => {
    await send();
    const [request] = received;
    expect(request).toMatchObject({ method: "POST", url: "/reports" });
    expect(request.headers).toMatchObject({
      "content-encoding": "gzip",
      "content-type": "application/json",
      authorization: `Bearer ${TOKEN}`,
    });
    expect(JSON.parse(gunzipSync(request.body).toString())).toEqual(testReport());
  });

  it.each([
    ["/reports", "/reports"],
    ["/reports/", "/reports"],
    ["/api/", "/api/reports"],
  ])("sends %s to %s", async (suffix, expected) => {
    await send({ url: base + suffix });
    expect(received[0].url).toBe(expected);
  });

  it("sends no authorization header without a token", async () => {
    await send({ token: undefined });
    expect(received[0].headers.authorization).toBeUndefined();
  });

  it.each([500, 503, 429])("retries status %i until it succeeds", async (status) => {
    respond = (response) => reply(received.length < 3 ? status : 200)(response);
    await send();
    expect(received).toHaveLength(3);
  });

  it("gives up after the configured retries", async () => {
    respond = reply(500);
    expect((await failure({ retries: 2 })).message).toContain("after 3 attempts: status 500");
    expect(received).toHaveLength(3);
  });

  it.each([400, 401, 413])("does not retry status %i", async (status) => {
    respond = reply(status);
    expect((await failure()).message).toContain(`status ${status}`);
    expect(received).toHaveLength(1);
  });

  it("does not follow or retry a redirect", async () => {
    respond = (response) => {
      response.writeHead(307, { Location: `${base}/elsewhere` });
      response.end();
    };
    expect((await failure()).message).toContain("redirected");
    expect(received).toHaveLength(1);
  });

  it("retries a dropped connection", async () => {
    respond = (response) => (received.length < 2 ? response.destroy() : reply(200)(response));
    await send();
    expect(received).toHaveLength(2);
  });

  it("times out", async () => {
    respond = () => undefined;
    expect((await failure({ timeout: 50, retries: 0 })).message).toContain("timed out after 50ms");
  });

  it("never leaks the token, credentials, query or report", async () => {
    respond = reply(401, JSON.stringify({ error: `bad token ${TOKEN} ${"x".repeat(500)}`, echo: "demo" }));
    const url = `${base.replace("//", "//admin:hunter2@")}?key=querysecret`;
    const error = await failure({ url });
    const everything = `${error.message}\n${error.stack}\n${JSON.stringify(error)}`;
    for (const secret of [TOKEN, "hunter2", "admin", "querysecret", "scanId", "Bearer", "echo"]) {
      expect(everything).not.toContain(secret);
    }
    expect(error.message).toContain("status 401 (bad token [redacted]");
    expect(error.message.length).toBeLessThan(350);
    expect(received[0].url).toBe("/reports?key=querysecret");
  });

  it("does not leak credentials on a network error", async () => {
    const url = base.replace("//", "//admin:hunter2@");
    await new Promise((resolve) => server.close(resolve));
    const error = await failure({ url, retries: 1 });
    expect(error.message).toContain("network error (ECONNREFUSED)");
    expect(error.message).not.toMatch(/hunter2|s3cret/);
    expect((error as { cause?: unknown }).cause).toBeUndefined();
  });

  it.each([
    [undefined, "url"],
    [{ url: "not a url" }, "url"],
    [{ url: "ftp://example.com" }, "url"],
    [{ url: "http://a", retries: -1 }, "retries"],
    [{ url: "http://a", retries: 1.5 }, "retries"],
    [{ url: "http://a", timeout: 0 }, "timeout"],
    [{ url: "http://a", token: "secret\nvalue" }, "token"],
  ])("rejects options %j", (options, field) => {
    expect(() => http(options, run)).toThrow(`http reporter: ${field}`);
  });
});
