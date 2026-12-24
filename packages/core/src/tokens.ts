/**
 * Token file: top-level groups "color", "spacing", "fontSize" and "radius",
 * nested as needed, with leaves written as { "$value": "..." } (W3C design tokens).
 * "$aliases" lists other names code uses for the token.
 */
import * as fs from "fs";
import { Token, TokenType } from "@stile/types";

const TYPES: TokenType[] = ["color", "spacing", "fontSize", "radius"];

export function readTokens(file: string): Token[] {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch (error) {
    throw new Error(`Cannot read token file ${file}: ${(error as Error).message}`);
  }

  const tokens: Token[] = [];
  const walk = (node: unknown, type: TokenType, name: string) => {
    if (typeof node !== "object" || node === null) {
      throw new Error(`Token "${name}" must be a group or have a "$value"`);
    }
    if ("$value" in node) {
      const { $value, $aliases } = node as { $value: unknown; $aliases?: unknown };
      if ($aliases !== undefined && !(Array.isArray($aliases) && $aliases.every((a) => typeof a === "string"))) {
        throw new Error(`"$aliases" of token "${name}" must be a list of names`);
      }
      tokens.push({ name, type, value: String($value), ...($aliases ? { aliases: $aliases as string[] } : {}) });
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (!key.startsWith("$")) walk(child, type, `${name}.${key}`);
    }
  };

  for (const [group, node] of Object.entries(data)) {
    if (group.startsWith("$")) continue;
    if (!TYPES.includes(group as TokenType)) {
      throw new Error(`Unknown token group "${group}". Use one of: ${TYPES.join(", ")}`);
    }
    walk(node, group as TokenType, group);
  }
  return tokens;
}
