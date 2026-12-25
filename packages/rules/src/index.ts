/** @stile/rules: the default rules */
import { Rule } from "@stile/types";
import { componentUsage } from "./component-usage";
import { dependency } from "./dependency";
import { pattern } from "./pattern";
import { structure } from "./structure";
import { tokensRule } from "./tokens";

export * from "./component-usage";
export * from "./dependency";
export * from "./pattern";
export { resolveImport } from "./resolve";
export * from "./structure";
export * from "./tokens";

export const rules: Record<string, Rule> = {
  "component-usage": componentUsage,
  tokens: tokensRule,
  pattern,
  dependency,
  structure,
};
