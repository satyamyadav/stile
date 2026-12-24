/**
 * E2E tests: a failed export must not print secrets or the report body.
 */

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

const cliPath = path.join(__dirname, '../../../cli/bin/stile.js');
const exporterPath = path.join(__dirname, '../../../exporter/bin/stile-exporter.js');
const TOKEN = 'secret-token-value';
const BODY_MARKER = 'BodyMarkerComponent';

describe('failed export output', () => {
  let server: http.Server;
  let project: string;
  let endpoint: string;

  beforeAll((done) => {
    server = http.createServer((request, response) => {
      request.resume();
      request.on('end', () => {
        response.statusCode = 401;
        response.end();
      });
    });
    server.listen(0, '127.0.0.1', () => {
      endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      done();
    });
  });

  afterAll((done) => {
    server.close(() => done());
  });

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'stile-leak-'));
    fs.mkdirSync(path.join(project, 'src'));
    // The component name ends up in the report body
    fs.writeFileSync(
      path.join(project, 'src/A.tsx'),
      `export const A = () => <${BODY_MARKER} />;`
    );
  });

  afterEach(() => {
    fs.rmSync(project, { recursive: true, force: true });
  });

  // spawn, not spawnSync: the stub server runs in this process
  function run(args: string[]): Promise<{ status: number | null; output: string }> {
    return new Promise((resolve) => {
      const child = spawn('node', args, { cwd: project });
      let output = '';
      child.stdout.on('data', (chunk) => (output += chunk));
      child.stderr.on('data', (chunk) => (output += chunk));
      child.on('close', (status) => resolve({ status, output }));
    });
  }

  function exportConfig(type: 'bearer' | 'api-key' | 'basic') {
    return { enabled: true, type: 'http', endpoint, auth: { type, value: TOKEN } };
  }

  function expectNoLeak(output: string): void {
    expect(output).toContain('401');
    expect(output).not.toContain(TOKEN);
    expect(output).not.toContain(Buffer.from(TOKEN).toString('base64'));
    expect(output).not.toContain(BODY_MARKER);
  }

  it.each(['bearer', 'api-key', 'basic'] as const)('stile scan with %s auth', async (type) => {
    fs.writeFileSync(
      path.join(project, 'stile.config.js'),
      `module.exports = ${JSON.stringify({
        rules: [{ plugins: ['@stile/plugin-react-component-analysis'] }],
        export: exportConfig(type),
      })};`
    );

    const { status, output } = await run([cliPath, 'scan']);

    expect(status).not.toBe(0);
    expectNoLeak(output);
  });

  it('stile-exporter push', async () => {
    fs.writeFileSync(
      path.join(project, 'exporter.config.js'),
      `module.exports = ${JSON.stringify(exportConfig('bearer'))};`
    );
    fs.writeFileSync(
      path.join(project, 'report.json'),
      JSON.stringify({ meta: {}, findings: [], components: [{ component: BODY_MARKER }] })
    );

    const { status, output } = await run([
      exporterPath, 'push', '-c', 'exporter.config.js', '-f', 'report.json',
    ]);

    expect(status).not.toBe(0);
    expectNoLeak(output);
  });
});
