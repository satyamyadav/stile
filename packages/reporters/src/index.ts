/** @stile/reporters: built-in reporters */
import { ReporterFactory } from "@stile/types";
import { http } from "./http";
import { json } from "./json";
import { terminal } from "./terminal";

export const reporters: Record<string, ReporterFactory> = { terminal, json, http };

export type { HttpOptions } from "./http";
export type { JsonOptions } from "./json";
export type { TerminalOptions } from "./terminal";
