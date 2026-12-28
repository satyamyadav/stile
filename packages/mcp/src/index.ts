/** Read-only MCP server over any store's query method (TRD section 10). */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { Query, Store } from "@stile/types";

export { projectScoring } from "./scoring";
export { serveStdio } from "./serve";

const project = z.string().optional().describe("Only this project; all projects if left out");
const limit = z.number().int().min(1).max(1000).optional().describe("Most rows to return (default 100)");

export function createMcpServer(store: Pick<Store, "query">): McpServer {
  const server = new McpServer({ name: "stile", version: "0.5.0" });

  // The SDK's generic signature over zod shapes is too deep for the compiler
  const register = server.registerTool.bind(server) as (
    name: string,
    config: object,
    handler: (input: any) => Promise<object>
  ) => void;

  const tool = (name: string, description: string, shape: z.ZodRawShape, toQuery: (input: any) => Query) => {
    register(
      name,
      { description, inputSchema: shape, annotations: { readOnlyHint: true } },
      async (input: any) => {
        try {
          const result = await store.query(toQuery(input));
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (error) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: `Query failed: ${(error as Error).message}` }],
          };
        }
      }
    );
  };

  tool(
    "latest_scores",
    "Design system adoption, token coverage, compliance and overall scores (0 to 1, null means no data) " +
      "from the latest scan of each project, with a total. `systems` gives each design system's " +
      "share of component uses.",
    { project },
    (input) => ({ type: "latest", project: input.project })
  );
  tool(
    "score_trend",
    "Scores over time: the latest scan of each project on each day, with each design system's " +
      "share of component uses in `systems` and tracked versions in `dependencies`.",
    { project, days: z.number().int().min(1).optional().describe("Only the last N days") },
    (input) => ({ type: "trend", project: input.project, days: input.days })
  );
  tool(
    "findings",
    "Violations in the latest scan of each project; `total` counts all matches.",
    { project, rule: z.string().optional().describe('Only this rule, such as "tokens"'), limit },
    (input) => ({ type: "findings", project: input.project, rule: input.rule, limit: input.limit })
  );
  tool(
    "component_usage",
    "Component use counts in the latest scans; data.category is ds, custom, other or ignored. " +
      "A custom one with value built-on-system uses the design system and is at most 30% custom inside. " +
      "`total` counts all rows.",
    { project, limit },
    (input) => ({ type: "facts", kind: "component", project: input.project, limit: input.limit })
  );
  tool(
    "dependency_versions",
    "Versions of tracked dependencies in the latest scan of each project; all of them unless `limit` is set.",
    { project, limit: z.number().int().min(1).max(1000).optional().describe("Most rows to return (default all)") },
    (input) => ({ type: "facts", kind: "dependency", project: input.project, limit: input.limit ?? Number.MAX_SAFE_INTEGER })
  );

  return server;
}
