/** @stile/reporters: built-in reporters */
import { ReporterFactory } from "@stile/types";
import { http } from "./http";
import { json } from "./json";
import { kafka } from "./kafka";
import { s3 } from "./s3";
import { terminal } from "./terminal";

export const reporters: Record<string, ReporterFactory> = { terminal, json, http, s3, kafka };

export type { HttpOptions } from "./http";
export type { JsonOptions } from "./json";
export type { KafkaOptions } from "./kafka";
export type { S3Options } from "./s3";
export type { TerminalOptions } from "./terminal";
