/** Contracts every extension is built against. This package has no dependencies. */

export const API_VERSION = 1;

export type Severity = "info" | "warn" | "error";

export interface Position {
  line: number;
  column: number;
}

export interface SourceFile {
  /** Relative to the project root, with forward slashes */
  path: string;
  absolutePath: string;
  content: string;
}

export interface SourceMap {
  originalPosition(position: Position): Position;
}

export interface LoadResult<T = unknown> {
  /** For example "ts-ast" or "manifest" */
  kind: string;
  data: T;
  /** Required if positions differ from the original file */
  sourceMap?: SourceMap;
}

/** A loader throws an Error with name "ParseError" for a file it cannot parse. */
export interface Loader<T = unknown> {
  name: string;
  apiVersion: number;
  load(file: SourceFile): LoadResult<T> | Promise<LoadResult<T>>;
}

export type TokenType = "color" | "spacing" | "fontSize" | "radius";

export interface Token {
  /** Dotted path, such as "color.primary" */
  name: string;
  type: TokenType;
  value: string;
  /** Other names code uses for it, such as "--primary" or "token.colorPrimary" */
  aliases?: string[];
}

export interface DesignSystem {
  /** Import sources; subpaths included */
  packages: string[];
  /** Absolute files or folders, for a design system inside the repository */
  paths?: string[];
  /** The folder of the configuration file; names "paths" entries in facts */
  root?: string;
  /** Import prefixes from tsconfig "paths", mapped to absolute folders */
  aliases?: Array<{ prefix: string; target: string }>;
  /** Packages that are not UI, left out of adoption */
  ignore: string[];
  tokens: Token[];
}

export interface FindingInput {
  message: string;
  severity?: Severity;
  line?: number;
  column?: number;
  data?: Record<string, unknown>;
  /** The rule could not read it; always "info", whatever severity the rule is set to */
  unclear?: boolean;
}

export interface Finding extends FindingInput {
  rule: string;
  severity: Severity;
  file: string;
}

export interface FactInput {
  /** For example "component", "token" or "dependency" */
  kind: string;
  name: string;
  value?: string;
  /** Defaults to 1 */
  count?: number;
  line?: number;
  data?: Record<string, string>;
}

export interface Fact extends FactInput {
  rule: string;
  file: string;
  count: number;
}

export interface RuleContext {
  file: SourceFile;
  input: LoadResult;
  designSystem: DesignSystem;
  report(finding: FindingInput): void;
  fact(fact: FactInput): void;
  /** Visible to later rules on the same file */
  share<T>(key: string, value: T): void;
  use<T>(key: string): T | undefined;
}

export interface Rule<Options = any> {
  name: string;
  apiVersion: number;
  /** LoadResult kinds this rule reads */
  accepts: string[];
  /** Rules that must run first, if they are enabled */
  after?: string[];
  /** False if the rule only records facts or "info" findings; otherwise its files count towards compliance */
  checks?: boolean;
  /**
   * Extra files to read, as globs relative to the root, outside "include".
   * A function can derive them from the project; its "!" globs leave files out.
   */
  files?: string[] | ((root: string) => string[]);
  /** Returns a message for each problem with the configured options */
  validate?(options: Options): string[];
  run(context: RuleContext, options: Options): void | Promise<void>;
}

export interface RunContext {
  project: string;
  root: string;
}

export interface Plugin {
  name: string;
  apiVersion: number;
  beforeScan?(run: RunContext): void | Promise<void>;
  /** May add to the report */
  afterScan?(run: RunContext, report: Report): void | Promise<void>;
}

export interface Reporter {
  name: string;
  apiVersion: number;
  /** True for reporters that send over the network; they run last */
  remote?: boolean;
  send(report: Report): Promise<void>;
}

export type PluginFactory = (options: any, run: RunContext) => Plugin;
export type ReporterFactory = (options: any, run: RunContext) => Reporter;

export interface Counts {
  files: number;
  checkedFiles: number;
  errors: number;
  warnings: number;
  infos: number;
  /** Sum of per-file penalties */
  penalty: number;
  dsUses: number;
  customUses: number;
  otherUses: number;
  tokenValues: number;
  hardcodedValues: number;
}

/** Each score is 0 to 1, or null when there is no data; overall also needs adoption or tokens */
export interface Scores {
  adoption: number | null;
  tokens: number | null;
  compliance: number | null;
  overall: number | null;
  /** Scores the config defines, by name */
  custom?: Record<string, number | null>;
}

export interface ScoringConfig {
  weights?: Partial<Record<"adoption" | "tokens" | "compliance", number>>;
  penalties?: Partial<Record<"error" | "warn", number>>;
  formulas?: Partial<Record<"adoption" | "tokens" | "compliance", (counts: Counts) => number | null>>;
  /** Extra scores, such as accessibility; none unless set */
  custom?: Record<string, CustomScore>;
}

export interface CustomScore {
  /** The rules whose findings count towards this score */
  rules: string[];
  /** Share in the overall score, next to the built-in weights; 0 (left out) by default */
  weight?: number;
  /** The score is the share of passed "check" facts of these rules, instead of compliance over their findings */
  checks?: boolean;
  /** Replaces the default, which is compliance over these rules; counts hold only their findings */
  formula?: (counts: Counts) => number | null;
}

export interface ScanInfo {
  scanId: string;
  project: string;
  repository?: string;
  commit?: string;
  branch?: string;
  timestamp: string;
  toolVersion: string;
  scoringVersion: string;
}

export interface RunError {
  file?: string;
  source?: string;
  message: string;
}

export interface Report {
  schemaVersion: 1;
  scan: ScanInfo;
  findings: Finding[];
  facts: Fact[];
  counts: Counts;
  scores: Scores;
  errors: RunError[];
}

export type Query =
  /** Latest scan of each project */
  | { type: "latest"; project?: string }
  /** Latest scan per project per day */
  | { type: "trend"; project?: string; days?: number }
  /** Findings in the latest scans */
  | { type: "findings"; project?: string; rule?: string; limit?: number }
  /** Facts in the latest scans, added up by name and value */
  | { type: "facts"; kind: string; project?: string; limit?: number };

export interface ProjectSummary {
  scan: ScanInfo;
  counts: Counts;
  scores: Scores;
  /** Each design system's part of the component uses, when the scan names them */
  systems?: SystemShare[];
  /** Tracked dependency versions; a monorepo can have several of one package */
  dependencies?: Array<{ name: string; version: string }>;
}

export interface SystemShare {
  system: string;
  uses: number;
  /** 0 to 1, of all component uses that count towards adoption */
  share: number;
}

export interface FactTotal {
  project: string;
  name: string;
  value?: string;
  data?: Record<string, string>;
  count: number;
}

export type QueryResult =
  | { type: "latest"; projects: ProjectSummary[]; total: { counts: Counts; scores: Scores } }
  | { type: "trend"; points: Array<ProjectSummary & { day: string }> }
  | { type: "findings"; findings: Array<Finding & { project: string }>; total: number }
  /** "total" counts all rows, also those the limit left out */
  | { type: "facts"; facts: FactTotal[]; total?: number };

export interface Store {
  name: string;
  apiVersion: number;
  /** Saving the same scanId twice changes nothing */
  save(report: Report): Promise<void>;
  query(query: Query): Promise<QueryResult>;
  close?(): Promise<void>;
}

export type RuleOptions = false | Record<string, any> | any[];

export interface StileConfig {
  /** Stable name of the project, the same on every machine */
  project: string;
  extends?: Array<string | Partial<StileConfig>>;
  include?: string[];
  exclude?: string[];
  designSystem?: { packages?: string[]; ignore?: string[] };
  /** Path to a token file */
  tokens?: string;
  loaders?: Array<{ test: RegExp; use: string }>;
  rules?: Record<string, RuleOptions>;
  plugins?: Array<string | [string, any]>;
  reporters?: Array<string | [string, any]>;
  scoring?: ScoringConfig;
}
