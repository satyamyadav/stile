/** Supports **, *, ? and {a,b} on forward-slash paths */
export function globToRegExp(glob: string): RegExp {
  let source = "";
  let depth = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        source += "(?:.*/)?";
      } else source += ".*";
    } else if (c === "*") source += "[^/]*";
    else if (c === "?") source += "[^/]";
    else if (c === "{") {
      depth++;
      source += "(?:";
    } else if (c === "}" && depth) {
      depth--;
      source += ")";
    } else if (c === "," && depth) source += "|";
    else source += c.replace(/[.+^$()|[\]\\{}]/, "\\$&");
  }
  return new RegExp(`^${source}${")".repeat(depth)}$`);
}
