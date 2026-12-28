import { Severity } from "@stile/types";

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** Such as "Button" or "Menu.Item" */
export const isComponentName = (name: string) => /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(name);

export const isSeverity = (value: unknown): value is Severity => value === "info" || value === "warn" || value === "error";

/** Problems with the settings every entry of a list shares */
export function entryProblems(entry: unknown, index: number, label: string, keys: string[]): string[] {
  const at = `${label}[${index}]`;
  if (!isObject(entry)) return [`${at} must be an object`];
  const problems: string[] = [];
  if (!isText(entry["id"])) problems.push(`${at} needs an "id"`);
  if (entry["severity"] !== undefined && !isSeverity(entry["severity"])) problems.push(`${at}.severity must be info, warn or error`);
  if (entry["message"] !== undefined && !isText(entry["message"])) problems.push(`${at}.message must be text`);
  for (const key of Object.keys(entry)) {
    if (!["id", "severity", "message", ...keys].includes(key)) problems.push(`${at} has an unknown setting "${key}"`);
  }
  return problems;
}
