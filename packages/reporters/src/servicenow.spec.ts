import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { servicenow } from "./servicenow";
import { testReport } from "./testReport";

const run = { project: "demo", root: "/tmp" };

describe("servicenow reporter", () => {
  let server: Server;
  let options: { url: string; table: string; username: string; password: string; backoff: number };
  let received: Array<{ url?: string; auth?: string; record: Record<string, unknown> }>;
  /** What the stand-in answers, given the record that was sent */
  let answer: (record: object) => [number, string];

  const created = (record: object): [number, string] => [201, JSON.stringify({ result: { sys_id: "1", ...record } })];
  const scores = { overall: 0.4, adoption: 0.1, tokens: 0.2, compliance: 0.3 };
  const send = () => servicenow(options, run).send(testReport({ scores }));

  beforeEach(async () => {
    received = [];
    answer = created;
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const record = JSON.parse(body);
        received.push({ url: request.url, auth: request.headers.authorization, record });
        const [status, text] = answer(record);
        response.writeHead(status).end(text);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    options = { url, table: "u_stile_scan", username: "bot", password: "s3cret", backoff: 1 };
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("adds one record per scan with basic authentication", async () => {
    await send();
    expect(received).toHaveLength(1);
    expect(received[0].url).toBe("/api/now/table/u_stile_scan");
    expect(received[0].auth).toBe(`Basic ${Buffer.from("bot:s3cret").toString("base64")}`);
    const { scan, counts } = testReport();
    expect(received[0].record).toMatchObject({ u_scan_id: scan.scanId, u_project: scan.project, u_warnings: counts.warnings });
    expect(received[0].record).toMatchObject({
      u_overall: scores.overall, u_adoption: scores.adoption, u_tokens: scores.tokens, u_compliance: scores.compliance,
    });
    expect(received[0].record["u_scanned_at"]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  });

  it("fails when the table drops a column, or the reply is not a record", async () => {
    answer = () => [201, JSON.stringify({ result: { sys_id: "1", u_project: "demo" } })];
    await expect(send()).rejects.toThrow(/has no column u_scan_id.*saved without/);
    answer = () => [200, "<html>Instance is hibernating</html>"];
    await expect(send()).rejects.toThrow("is the instance awake");
  });

  it("shows ServiceNow's message without the password", async () => {
    answer = () => [401, JSON.stringify({ error: { message: "bad s3cret" } })];
    await expect(send()).rejects.toThrow("status 401 (bad [redacted])");
    expect(received).toHaveLength(1);
  });

  it("refuses to send the password over plain http elsewhere", () => {
    expect(() => servicenow({ ...options, url: "http://example.com" }, run)).toThrow("https");
    expect(() => servicenow({ ...options, password: undefined }, run)).toThrow("password is required");
    expect(() => servicenow({ ...options, table: "a/b" }, run)).toThrow("table");
  });
});
