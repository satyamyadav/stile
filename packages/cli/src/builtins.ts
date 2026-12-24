/** The extensions shipped with Stile, reachable by name from the config */
import type { Builtins } from "@stile/core";
import { loaders, defaultLoaders } from "@stile/loaders";
import preset from "@stile/preset-react";
import { reporters } from "@stile/reporters";
import { rules } from "@stile/rules";
import { localReporter } from "@stile/store-local";
import type { StileConfig } from "@stile/types";

export const builtins: Builtins = {
  loaders,
  rules,
  plugins: {},
  reporters: { ...reporters, store: localReporter },
  presets: { "@stile/preset-react": preset },
};

export const defaults: Partial<StileConfig> = {
  loaders: defaultLoaders,
  reporters: ["terminal", "json"],
};
