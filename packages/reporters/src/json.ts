import { promises as fs } from "fs";
import * as path from "path";
import { API_VERSION, ReporterFactory } from "@stile/types";

export interface JsonOptions {
  /** Relative to the project root, default "stile-report.json" */
  file?: string;
}

export const json: ReporterFactory = (options: JsonOptions | undefined, run) => {
  const file = options?.file ?? "stile-report.json";
  if (typeof file !== "string" || !file) throw new Error("json reporter: file must be a non-empty string");
  const target = path.resolve(run.root, file);
  return {
    name: "json",
    apiVersion: API_VERSION,
    async send(report) {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
    },
  };
};
