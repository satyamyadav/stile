/**
 * E2E tests for rootDir resolution and export status.
 * The CLI is run from a folder other than the config's folder.
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const cliPath = path.join(__dirname, '../../../cli/bin/stile.js');

describe('CLI rootDir and export status', () => {
  let project: string;
  let elsewhere: string;
  let report: string;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'stile-project-'));
    elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'stile-cwd-'));
    report = path.join(elsewhere, 'report.json');
    write('app/A.tsx', 'export const A = 1;');
    write('app/B.tsx', 'export const B = 1;');
    write('src/C.tsx', 'export const C = 1;');
  });

  afterEach(() => {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(elsewhere, { recursive: true, force: true });
  });

  function write(file: string, content: string): void {
    const target = path.join(project, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  function config(extra: Record<string, unknown>): string {
    const value = { rules: [{ plugins: ['@stile/plugin-no-inline-style'] }], ...extra };
    write('stile.config.js', `module.exports = ${JSON.stringify(value)};`);
    return path.join(project, 'stile.config.js');
  }

  function scan(configPath: string, ...args: string[]) {
    const result = spawnSync('node', [cliPath, 'scan', '-c', configPath, '-o', report, ...args], {
      cwd: elsewhere,
      encoding: 'utf-8',
    });
    return { status: result.status, output: result.stdout + result.stderr };
  }

  function readReport() {
    return JSON.parse(fs.readFileSync(report, 'utf-8'));
  }

  describe('rootDir', () => {
    it('uses config rootDir, resolved against the config folder', () => {
      const { status } = scan(config({ rootDir: './app' }));

      expect(status).toBe(0);
      expect(readReport().summary.filesScanned).toBe(2);
      expect(readReport().meta.project).toBe('./app');
    });

    it('defaults to src next to the config', () => {
      const { status } = scan(config({}));

      expect(status).toBe(0);
      expect(readReport().summary.filesScanned).toBe(1);
    });

    it('lets --path override rootDir, resolved against the current folder', () => {
      fs.mkdirSync(path.join(elsewhere, 'other'));
      fs.writeFileSync(path.join(elsewhere, 'other/D.tsx'), 'export const D = 1;');

      const { status } = scan(config({ rootDir: './app' }), '--path', 'other');

      expect(status).toBe(0);
      expect(readReport().summary.filesScanned).toBe(1);
    });

    it('fails when the folder does not exist', () => {
      const { status, output } = scan(config({ rootDir: './nowhere' }));

      expect(status).not.toBe(0);
      expect(output).toContain('not a folder');
      expect(fs.existsSync(report)).toBe(false);
    });
  });

  describe('export status', () => {
    const failing = { enabled: true, type: 'http', endpoint: 'http://127.0.0.1:9' };

    it('reports a failed export and exits non-zero, keeping the local report', () => {
      const { status, output } = scan(config({ rootDir: './app', export: failing }));

      expect(status).not.toBe(0);
      expect(output).toContain('Export failed');
      expect(output).not.toContain('exported successfully');
      expect(readReport().summary.filesScanned).toBe(2);
    });

    it('reports a successful export once', () => {
      const exported = path.join(elsewhere, 'export.json');
      const { status, output } = scan(
        config({ rootDir: './app', export: { enabled: true, type: 'file', endpoint: exported } })
      );

      expect(status).toBe(0);
      expect(output.match(/exported successfully/g)).toHaveLength(1);
      expect(fs.existsSync(exported)).toBe(true);
    });
  });
});
