/** @stile/loaders: the default loaders */
import { Loader, StileConfig } from "@stile/types";
import { cssLoader } from "./css";
import { manifestLoader } from "./manifest";
import { tsLoader } from "./ts";

export * from "./css";
export * from "./manifest";
export * from "./ts";

export const loaders: Record<string, Loader> = { ts: tsLoader, css: cssLoader, manifest: manifestLoader };

export const defaultLoaders: NonNullable<StileConfig["loaders"]> = [
  { test: /\.[cm]?[jt]sx?$/, use: "ts" },
  { test: /\.(css|scss|sass|less)$/, use: "css" },
  { test: /(^|\/)package\.json$/, use: "manifest" },
];
