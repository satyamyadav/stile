/** @stile/loaders: the default loaders */
import { Loader, StileConfig } from "@stile/types";
import { manifestLoader } from "./manifest";
import { tsLoader } from "./ts";

export * from "./manifest";
export * from "./ts";

export const loaders: Record<string, Loader> = { ts: tsLoader, manifest: manifestLoader };

export const defaultLoaders: NonNullable<StileConfig["loaders"]> = [
  { test: /\.[cm]?[jt]sx?$/, use: "ts" },
  { test: /(^|\/)package\.json$/, use: "manifest" },
];
