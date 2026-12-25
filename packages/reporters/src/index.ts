/** @stile/reporters: built-in reporters */
import { ReporterFactory } from "@stile/types";
import { http } from "./http";
import { json } from "./json";
import { servicenow } from "./servicenow";
import { terminal } from "./terminal";

export const reporters: Record<string, ReporterFactory> = { terminal, json, http, servicenow };

export type { HttpOptions } from "./http";
export type { JsonOptions } from "./json";
export type { ServiceNowOptions } from "./servicenow";
export type { TerminalOptions } from "./terminal";
