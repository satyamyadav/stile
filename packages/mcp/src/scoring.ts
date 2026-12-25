/** The "scoring" of a project, so that totals match "stile report" */
import { existsSync } from "fs";
import { loadScoring } from "@stile/core";
import preset from "@stile/preset-react";
import type { ScoringConfig } from "@stile/types";

export const DEFAULT_CONFIG = "stile.config.js";

/** From STILE_CONFIG, or stile.config.js in the current folder if there is one */
export function projectScoring(env: Record<string, string | undefined> = process.env): ScoringConfig {
  const file = env["STILE_CONFIG"] || DEFAULT_CONFIG;
  if (!env["STILE_CONFIG"] && !existsSync(file)) return {};
  return loadScoring(file, {
    loaders: {}, rules: {}, plugins: {}, reporters: {},
    presets: { "@stile/preset-react": preset },
  });
}
