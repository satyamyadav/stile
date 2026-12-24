import { emptyCounts, Report } from "@stile/types";

export function testReport(overrides: Partial<Report> = {}): Report {
  return {
    schemaVersion: 1,
    scan: {
      scanId: "00000000-0000-4000-8000-000000000000",
      project: "demo",
      timestamp: "2026-01-01T00:00:00.000Z",
      toolVersion: "0.1.0",
      scoringVersion: "abc",
    },
    findings: [],
    facts: [],
    counts: emptyCounts(),
    scores: { adoption: null, tokens: null, compliance: null, overall: null },
    errors: [],
    ...overrides,
  };
}
