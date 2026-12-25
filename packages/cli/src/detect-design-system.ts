/** Guesses "designSystem.packages" for "stile init". Project files are read, never run. */
import * as fs from "fs";
import * as path from "path";
import { workspacePackages, WorkspacePackage } from "@stile/core";

/** Folders that hold a project's own UI components, relative to the root or a workspace */
const UI_FOLDERS = [
  "components/ui", "src/components/ui", "app/components/ui", "src/shared/ui", "src/ui", "ui",
  "components/design-system", "src/components/design-system", "src/design-system", "design-system",
  "packages/ui", "packages/design-system",
];

/** Names, without a scope, of a workspace package that is the UI library */
const UI_PACKAGE = /^(ui|ui-kit|uikit|ui-components|components|design-system)$/;

/** A dependency that shows a library is used, and the entry that covers it */
const LIBRARIES: Array<[RegExp, string?]> = [
  [/^@mui\/(material|joy)$/, "@mui"],
  [/^antd$/],
  [/^@ant-design\/(?!cssinjs$|colors$|icons)/, "@ant-design"],
  [/^@chakra-ui\/react$/, "@chakra-ui"],
  [/^@mantine\/core$/, "@mantine"],
  [/^react-bootstrap$/],
  [/^@fluentui\/react(-components)?$/, "@fluentui"],
  // Icons and Slot alone are helpers, not a component library
  [/^@radix-ui\/(react-(?!icons$|slot$)|themes$)/, "@radix-ui"],
  [/^@blueprintjs\/core$/, "@blueprintjs"],
  [/^@(nextui-org|heroui)\/react$/],
  [/^@headlessui\/react$/],
  [/^@(carbon|primer)\/react$/],
  [/^@shopify\/polaris$/],
  [/^@adobe\/react-spectrum$/],
  [/^(react-aria-components|primereact|semantic-ui-react|grommet)$/],
];

const NOT_COMPONENTS = ["node_modules", "dist", "build", "__tests__", "__mocks__"];

function countComponents(folder: string): number {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return 0;
  }
  return entries.reduce((total, entry) => {
    if (entry.isDirectory()) {
      const skip = entry.name.startsWith(".") || NOT_COMPONENTS.includes(entry.name);
      return total + (skip ? 0 : countComponents(path.join(folder, entry.name)));
    }
    return total + (/\.[jt]sx$/.test(entry.name) && !/\.(spec|test|stories)\./.test(entry.name) ? 1 : 0);
  }, 0);
}

/**
 * UI folders and UI workspace packages. A package is named by its folder, not its
 * name: imports of the name still count, and its own files are left out of adoption.
 */
function localFolders(root: string, packages: WorkspacePackage[]): string[] {
  const uiPackages = packages
    .filter(({ folder, manifest }) => {
      const name = typeof manifest.name === "string" ? manifest.name.replace(/^@[^/]+\//, "") : "";
      return folder !== root && (UI_PACKAGE.test(name) || UI_PACKAGE.test(path.basename(folder)));
    })
    .map(({ folder }) => folder);
  const uiFolders = [root, ...packages.map(({ folder }) => folder)].flatMap((base) =>
    UI_FOLDERS.map((name) => path.join(base, name))
  );
  // One component is not yet a design system
  const found = [...new Set([...uiPackages, ...uiFolders])].filter((folder) => countComponents(folder) >= 2);
  return found
    .filter((folder) => !found.some((other) => folder.startsWith(other + path.sep)))
    .map((folder) => `./${path.relative(root, folder).split(path.sep).join("/")}`)
    .sort();
}

function libraries(packages: WorkspacePackage[]): string[] {
  const dependencies = packages.flatMap(({ manifest }) =>
    Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })
  );
  const entries = dependencies.flatMap((name) => {
    const match = LIBRARIES.find(([pattern]) => pattern.test(name));
    return match ? [match[1] ?? name] : [];
  });
  return [...new Set(entries)].sort();
}

export function detectDesignSystem(root: string): { entries: string[]; reason: string } | undefined {
  const folder = path.resolve(root);
  const packages = workspacePackages(folder);

  const local = localFolders(folder, packages);
  if (local.length) return { entries: local, reason: `Found UI components in ${local.join(", ")}.` };

  const used = libraries(packages);
  if (used.length) return { entries: used, reason: `Found ${used.join(", ")} in the dependencies.` };
  return undefined;
}
