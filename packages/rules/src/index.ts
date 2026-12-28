/** @stile/rules: the default rules */
import { Rule } from "@stile/types";
import { a11y } from "./a11y";
import { componentUsage } from "./component-usage";
import { dependency } from "./dependency";
import { deprecated } from "./deprecated";
import { pattern } from "./pattern";
import { structure } from "./structure";
import { tokensRule } from "./tokens";

export * from "./a11y";
export * from "./component-usage";
export * from "./dependency";
export * from "./deprecated";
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
  deprecated,
  a11y,
};
