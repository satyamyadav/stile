/**
 * Values are only read in style contexts: stylesheets, style-like JSX attributes,
 * color and size props, style objects, CSS-in-JS templates and class names.
 */
import * as ts from "typescript";
import { Position, Rule, RuleContext, TokenType } from "@stile/types";
import { positionAt, readImports, resolveTag, walk } from "./ast";
import { categorizer } from "./categorize";
import { categoryOf, fontSizePart, HOLE, scanValue, tokenFor } from "./style-values";
import { classValues } from "./tailwind";
import { reference as resolveReference } from "./token-names";

const STYLE_ATTRIBUTE = /^(style|styles|sx|css)$|Style$/;
const VALUE_ATTRIBUTE = /^(color|bg|background|backgroundColor|borderColor|textColor|tintColor|fill|stroke|fontSize|borderRadius|radius|padding(Top|Right|Bottom|Left)?|margin(Top|Right|Bottom|Left)?|gap|rowGap|columnGap)$/;
const STYLE_TYPE = /\b(CSSProperties|CSSObject|ViewStyle|TextStyle|ImageStyle|SxProps)\b/;
const STYLE_CALL = /^(css|createGlobalStyle|keyframes|injectGlobal|createStyles|makeStyles|StyleSheet\.create|stylex\.create)$/;
const STYLE_TAG = /^(css|createGlobalStyle|keyframes|injectGlobal)$/;
const CLASS_ATTRIBUTE = /^(class|className)$|ClassName$/;
/** Props and properties whose values are class names per part, as in classNames={{ root }} */
const CLASS_SLOTS = /^(classNames|classes)$|ClassNames$/;
const CLASS_KEY = /^(className|[a-z]\w*ClassName)$/;
const CLASS_KEYS = /^(classNames|[a-z]\w*ClassNames)$/;
/** Modules that hold a theme, such as "./theme" */
const THEME_MODULE = /(?:^|\/)(theme|tokens)(?:\/index)?(?:\.[jt]sx?)?$/;
const THEME_HOOK = /^(useTheme|useTokens?)$|\.useToken$/;
const THEME_ROOT = /^(theme|token|tokens)$/;
const THEME_GROUP = /^(palette|colors|spacing|space|typography|fontSizes|shape|radii|radius|borderRadius)$/;
const CLASS_CALL = /^(clsx|cn|cva|cx|classnames|classNames|twMerge|twJoin)$/;
const CLASS_PACKAGE = /^(clsx|classnames|tailwind-merge|class-variance-authority)(\/|$)/;
/** MUI system names, read in "sx" and design system props only */
const SHORTHAND = /^([pm][xytrbl]?|bgcolor)$/;

function systemCategory(name: string): TokenType | undefined {
  if (!SHORTHAND.test(name)) return undefined;
  return name === "bgcolor" ? "color" : "spacing";
}

/** The declarations of a stylesheet, as the css loader gives them */
interface Stylesheet {
  declarations: Array<{ property: string; value: string; offset: number }>;
}

/** True for styled.div, styled(Button), styled.div.attrs({}) and the like */
function isStyled(node: ts.Expression): boolean {
  if (ts.isIdentifier(node)) return node.text === "styled";
  if (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)) return isStyled(node.expression);
  return false;
}

/** The segments of a.b["c"], or undefined for anything else */
function accessPath(node: ts.Expression): string[] | undefined {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) {
    const base = accessPath(node.expression);
    return base && [...base, node.name.text];
  }
  if (ts.isElementAccessExpression(node) && (ts.isStringLiteralLike(node.argumentExpression) || ts.isNumericLiteral(node.argumentExpression))) {
    const base = accessPath(node.expression);
    return base && [...base, node.argumentExpression.text];
  }
  return undefined;
}

function returned(fn: ts.FunctionLikeDeclaration): ts.Expression[] {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const results: ts.Expression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) results.push(node.expression);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return results;
}

function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)
  ) node = node.expression;
  return node;
}

/** The operands of a + b + c, without recursing down its left side, which can be thousands deep */
function operands(node: ts.Expression, joins: (operator: ts.SyntaxKind) => boolean): ts.Expression[] {
  const rights: ts.Expression[] = [];
  while (ts.isBinaryExpression(node) && joins(node.operatorToken.kind)) {
    rights.push(node.right);
    node = node.left;
  }
  return [node, ...rights.reverse()];
}

const isArithmetic = (operator: ts.SyntaxKind) =>
  operator >= ts.SyntaxKind.PlusToken && operator <= ts.SyntaxKind.PercentToken;

type Binding =
  | { kind: "variable"; node: ts.VariableDeclaration }
  | { kind: "element"; node: ts.BindingElement }
  | { kind: "parameter"; node: ts.ParameterDeclaration }
  | { kind: "function"; node: ts.FunctionDeclaration }
  | { kind: "import"; source: string; imported: string };

/** The names a node declares for what is inside it */
function declarations(scope: ts.Node): Map<string, Binding> {
  const names = new Map<string, Binding>();
  const bind = (name: ts.BindingName, binding: Binding) => {
    if (ts.isIdentifier(name)) return void names.set(name.text, binding);
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) bind(element.name, { kind: "element", node: element });
    }
  };
  const variables = (list: ts.VariableDeclarationList) =>
    list.declarations.forEach((node) => bind(node.name, { kind: "variable", node }));

  if (ts.isFunctionLike(scope)) scope.parameters.forEach((node) => bind(node.name, { kind: "parameter", node }));
  else if (ts.isForOfStatement(scope) || ts.isForInStatement(scope) || ts.isForStatement(scope)) {
    if (scope.initializer && ts.isVariableDeclarationList(scope.initializer)) variables(scope.initializer);
  } else if (ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope) || ts.isCaseClause(scope) || ts.isDefaultClause(scope)) {
    for (const statement of scope.statements) {
      if (ts.isVariableStatement(statement)) variables(statement.declarationList);
      else if (ts.isFunctionDeclaration(statement) && statement.name) {
        names.set(statement.name.text, { kind: "function", node: statement });
      } else if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        const source = statement.moduleSpecifier.text;
        const clause = statement.importClause;
        const imported = (name: ts.Identifier, exported: string) => names.set(name.text, { kind: "import", source, imported: exported });
        if (clause?.name) imported(clause.name, "default");
        const bindings = clause?.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) imported(bindings.name, "*");
        else bindings?.elements.forEach((element) => imported(element.name, (element.propertyName ?? element.name).text));
      }
    }
  }
  return names;
}

/** The name a binding element reads from what it destructures */
function elementKey(element: ts.BindingElement): string | undefined {
  if (element.dotDotDotToken) return undefined;
  if (ts.isArrayBindingPattern(element.parent)) return String(element.parent.elements.indexOf(element));
  const name = element.propertyName ?? element.name;
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : undefined;
}

/**
 * Follows names within one file: which declaration a name means, which
 * expressions can end up in it, and which theme path it stands for.
 */
function follower(sourceFile: ts.SourceFile) {
  const scopes = new Map<ts.Node, Map<string, Binding>>();
  const lookup = (name: ts.Identifier): Binding | undefined => {
    for (let scope: ts.Node | undefined = name.parent; scope; scope = scope.parent) {
      let names = scopes.get(scope);
      if (!names) scopes.set(scope, (names = declarations(scope)));
      const found = names.get(name.text);
      if (found) return found;
    }
    return undefined;
  };

  /** What is assigned to a variable after its declaration, and passed to its useState setter */
  let writes: Map<ts.Node, ts.Expression[]> | undefined;
  const written = (node: ts.Node): ts.Expression[] => {
    if (!writes) {
      const found = (writes = new Map<ts.Node, ts.Expression[]>());
      const add = (name: ts.Identifier, value: ts.Expression) => {
        const binding = lookup(name);
        if (binding && binding.kind !== "import") found.set(binding.node, [...(found.get(binding.node) ?? []), value]);
      };
      walk(sourceFile, (child) => {
        if (ts.isBinaryExpression(child) && ts.isIdentifier(child.left)) {
          const operator = child.operatorToken.kind;
          if (operator === ts.SyntaxKind.EqualsToken || operator === ts.SyntaxKind.PlusEqualsToken) add(child.left, child.right);
        } else if (ts.isCallExpression(child) && ts.isIdentifier(child.expression) && child.arguments[0]) {
          const setter = lookup(child.expression);
          if (setter?.kind !== "element" || elementKey(setter.node) !== "1") return;
          const [state] = setter.node.parent.elements;
          if (state && ts.isBindingElement(state) && ts.isIdentifier(state.name)) add(state.name, child.arguments[0]);
        }
      });
    }
    return writes.get(node) ?? [];
  };

  /** Each answer is worked out once, which also ends names that refer to each other */
  const known = new Map<ts.Node, ts.Expression[]>();
  const members = new Map<ts.Node, Map<string | undefined, ts.Expression[]>>();

  /** The literals and functions an expression can evaluate to, as far as this file shows */
  const sources = (node: ts.Expression): ts.Expression[] => {
    node = unwrap(node);
    let result = known.get(node);
    if (!result) {
      known.set(node, []);
      known.set(node, (result = [...new Set(follow(node))]));
    }
    return result;
  };

  const follow = (node: ts.Expression): ts.Expression[] => {
    if (ts.isIdentifier(node)) return bound(lookup(node));
    if (ts.isPropertyAccessExpression(node)) return sources(node.expression).flatMap((from) => member(from, node.name.text));
    if (ts.isElementAccessExpression(node)) {
      const key = node.argumentExpression;
      const literal = ts.isStringLiteralLike(key) || ts.isNumericLiteral(key) ? key.text : undefined;
      return sources(node.expression).flatMap((from) => member(from, literal));
    }
    if (ts.isConditionalExpression(node)) return [...sources(node.whenTrue), ...sources(node.whenFalse)];
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return sources(node.right);
      if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken) {
        return [...sources(node.left), ...sources(node.right)];
      }
      return [node];
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const [first] = node.arguments;
      const name = callee.getText(sourceFile);
      if (name === "Object.freeze") return first ? sources(first) : [];
      if (name === "Object.values") return first ? [first] : [];
      if (name === "useMemo" || name === "useState") {
        if (!first) return [];
        if (ts.isArrowFunction(first) || ts.isFunctionExpression(first)) return returned(first).flatMap(sources);
        return sources(first);
      }
      if (!ts.isIdentifier(callee)) return [];
      const binding = lookup(callee);
      if (binding?.kind === "function") return returned(binding.node).flatMap(sources);
      return bound(binding).flatMap((fn) =>
        ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) ? returned(fn).flatMap(sources) : []
      );
    }
    return [node];
  };

  const bound = (binding: Binding | undefined): ts.Expression[] => {
    if (!binding || binding.kind === "import" || binding.kind === "function") return [];
    let result: ts.Expression[] = [];
    if (binding.kind === "variable") {
      const { node } = binding;
      const loop = node.parent.parent;
      if (ts.isForOfStatement(loop)) result = sources(loop.expression).flatMap((from) => member(from, undefined));
      else result = [...(node.initializer ? [node.initializer] : []), ...written(node)].flatMap(sources);
    } else if (binding.kind === "parameter") {
      const { node } = binding;
      result = [...parameter(node), ...(node.initializer ? sources(node.initializer) : [])];
    } else {
      const { node } = binding;
      const from = node.parent.parent;
      const key = elementKey(node);
      let containers: ts.Expression[] = [];
      if (ts.isBindingElement(from)) containers = bound({ kind: "element", node: from });
      else if (ts.isParameter(from)) containers = bound({ kind: "parameter", node: from });
      else if (from.initializer) {
        const initializer = unwrap(from.initializer);
        // const [value, setValue] = useState(initial)
        const state = ts.isArrayBindingPattern(node.parent) && ts.isCallExpression(initializer) &&
          /(^|\.)useState$/.test(initializer.expression.getText(sourceFile));
        if (state) {
          result = key === "0" ? [...sources(initializer), ...written(node).flatMap(sources)] : [];
        } else containers = sources(initializer);
      } else if (ts.isForOfStatement(from.parent.parent)) {
        containers = sources(from.parent.parent.expression).flatMap((list) => member(list, undefined));
      }
      if (key !== undefined) result.push(...containers.flatMap((container) => member(container, key)));
      if (node.initializer) result.push(...sources(node.initializer));
    }
    return result;
  };

  /** The items a callback of list.map(...) and the like receives */
  const parameter = (node: ts.ParameterDeclaration): ts.Expression[] => {
    const fn = node.parent;
    const call = fn.parent;
    if (fn.parameters[0] !== node || !call || !ts.isCallExpression(call) || call.arguments[0] !== fn) return [];
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee) || !/^(map|flatMap|forEach|filter|find|some|every)$/.test(callee.name.text)) return [];
    return sources(callee.expression).flatMap((list) => member(list, undefined));
  };

  /** What a property or item of a literal can be; no key means any of them */
  const member = (container: ts.Expression, key: string | undefined): ts.Expression[] => {
    let keys = members.get(container);
    if (!keys) members.set(container, (keys = new Map()));
    let result = keys.get(key);
    if (!result) {
      keys.set(key, []);
      keys.set(key, (result = [...new Set(memberOf(container, key))]));
    }
    return result;
  };

  const memberOf = (container: ts.Expression, key: string | undefined): ts.Expression[] => {
    if (ts.isObjectLiteralExpression(container)) {
      return container.properties.flatMap((property) => {
        if (ts.isSpreadAssignment(property)) return sources(property.expression).flatMap((from) => member(from, key));
        const name = ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name) || ts.isNumericLiteral(property.name)
          ? property.name.text : undefined;
        if (key !== undefined && name !== key) return [];
        if (ts.isPropertyAssignment(property)) return sources(property.initializer);
        return ts.isShorthandPropertyAssignment(property) ? sources(property.name) : [];
      });
    }
    if (ts.isArrayLiteralExpression(container)) {
      const element = key === undefined ? undefined : container.elements[Number(key)];
      const elements = key === undefined ? [...container.elements] : element ? [element] : [];
      return elements.flatMap((item) =>
        ts.isSpreadElement(item) ? sources(item.expression).flatMap((from) => member(from, key)) : sources(item)
      );
    }
    return [];
  };

  /** The path of an expression with theme objects under their usual names */
  const themePath = (node: ts.Expression, depth = 0): string[] | undefined => {
    node = unwrap(node);
    if (depth > 10) return undefined;
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      let key: string;
      if (ts.isPropertyAccessExpression(node)) key = node.name.text;
      else if (ts.isStringLiteralLike(node.argumentExpression) || ts.isNumericLiteral(node.argumentExpression)) {
        key = node.argumentExpression.text;
      } else return undefined;
      const base = themePath(node.expression, depth + 1);
      return base && [...base, key];
    }
    if (ts.isCallExpression(node)) return THEME_HOOK.test(node.expression.getText(sourceFile)) ? ["theme"] : undefined;
    if (!ts.isIdentifier(node)) return undefined;
    const binding = lookup(node);
    if (binding?.kind === "import") {
      if (THEME_ROOT.test(binding.imported)) return [binding.imported];
      const module = THEME_MODULE.exec(binding.source)?.[1];
      if (module && (binding.imported === "default" || binding.imported === "*")) return [module];
      if (module && THEME_GROUP.test(binding.imported)) return [module, binding.imported];
    } else if (binding?.kind === "variable" && binding.node.initializer) {
      const path = themePath(binding.node.initializer, depth + 1);
      if (path && THEME_ROOT.test(path[0])) return path;
    } else if (binding?.kind === "element") {
      const path = patternPath(binding.node, depth + 1);
      if (path) return path;
    }
    return [node.text];
  };

  const patternPath = (element: ts.BindingElement, depth: number): string[] | undefined => {
    const key = elementKey(element);
    if (key === undefined || !ts.isObjectBindingPattern(element.parent)) return undefined;
    if (THEME_ROOT.test(key)) return [key];
    const from = element.parent.parent;
    let base: string[] | undefined;
    if (ts.isBindingElement(from)) base = patternPath(from, depth);
    else if (ts.isVariableDeclaration(from) && from.initializer) base = themePath(from.initializer, depth);
    return base && THEME_ROOT.test(base[0]) ? [...base, key] : undefined;
  };

  return { sources, themePath };
}

function emitter(context: RuleContext, position: (offset: number) => Position) {
  const { tokens } = context.designSystem;
  const tokenUse = (category: TokenType, token: string, offset: number) =>
    context.fact({
      kind: "token", name: category, value: token,
      line: position(offset).line, data: { status: "token" },
    });

  const hardcoded = (category: TokenType, value: string, offset: number) => {
    const at = position(offset);
    const match = tokenFor(value, category, tokens)?.name;
    context.fact({ kind: "token", name: category, value, line: at.line, data: { status: "hardcoded" } });
    context.report({
      message: `Hardcoded ${category} "${value}"${
        match ? `; use token ${match}` : tokens.length ? "; no token has this value" : ""
      }`,
      ...at,
      data: { category, value, ...(match ? { token: match } : {}) },
    });
  };

  /** Scans text that starts at the given offset in the file */
  const text = (content: string, category: TokenType, offset: number, variantNames = false) => {
    for (const match of scanValue(content, category, tokens)) {
      if (match.token) tokenUse(category, match.token, offset + match.index);
      else if (!variantNames || !/^[a-z]+$/i.test(match.value)) hardcoded(category, match.value, offset + match.index);
    }
  };

  /** A list of utility classes; "open" says which ends are cut off by an interpolation */
  const classes = (content: string, offset: number, open: { start?: boolean; end?: boolean } = {}) => {
    for (const found of content.matchAll(/[^\s\u0001]+/g)) {
      const index = found.index as number;
      const end = index + found[0].length;
      if (content[index - 1] === HOLE || content[end] === HOLE) continue;
      if ((open.start && index === 0) || (open.end && end === content.length)) continue;
      for (const item of classValues(found[0], tokens)) {
        if (item.status === "token") tokenUse(item.category, item.value, offset + index);
        else hardcoded(item.category, item.value, offset + index);
      }
    }
  };

  return { tokenUse, hardcoded, text, classes };
}

function analyzeStylesheet(context: RuleContext): void {
  const { content } = context.file;
  const starts = [0];
  for (let i = content.indexOf("\n"); i >= 0; i = content.indexOf("\n", i + 1)) starts.push(i + 1);
  const { text, classes } = emitter(context, (offset) => {
    let line = starts.length - 1;
    while (starts[line] > offset) line--;
    return { line: line + 1, column: offset - starts[line] + 1 };
  });
  for (const { property, value, offset } of (context.input.data as Stylesheet).declarations) {
    if (property === "@apply") classes(value, offset);
    // Custom properties and variables define tokens
    else if (!/^(--|[$@])/.test(property)) {
      const category = categoryOf(property.replace(/^-(webkit|moz|ms)-/, ""));
      if (category) text(property === "font" ? fontSizePart(value) : value, category, offset);
    }
  }
}

function analyzeSource(context: RuleContext): void {
  const sourceFile = context.input.data as ts.SourceFile;
  const { tokens } = context.designSystem;
  const seen = new Set<ts.Node>();
  const imports = readImports(sourceFile);
  const { sources, themePath } = follower(sourceFile);
  const categorize = categorizer(context.designSystem, context.file.absolutePath, sourceFile, imports);
  /** In "sx" and design system props, a bare number is a theme scale step, and MUI names apply */
  let scaleNumbers = false;
  const onDesignSystem = (attribute: ts.JsxAttribute) => {
    const element = attribute.parent.parent;
    const tag = resolveTag(element, sourceFile, imports);
    return tag?.import !== undefined && categorize(tag).category === "ds";
  };

  /** A bare color word on a component's "color" prop names a variant */
  let variantNames = false;
  const { tokenUse, hardcoded, text, classes } = emitter(context, (offset) => positionAt(sourceFile, offset));

  /** The token a path stands for, as written or under the theme's usual name */
  const resolve = (node: ts.Expression) => {
    const written = accessPath(node);
    const found = written && resolveReference(written, tokens);
    if (found) return found;
    const path = themePath(node);
    return path && resolveReference(path, tokens);
  };

  const reference = (node: ts.Expression): void => {
    const found = resolve(node);
    if (found) tokenUse(found.category, found.name, node.getStart(sourceFile));
  };

  /** theme.spacing(2) and theme.typography.pxToRem(14) read the theme */
  const themeCall = (node: ts.CallExpression): boolean => {
    const path = themePath(node.expression);
    const found = path && path.includes("theme") ? resolveReference(path, tokens) : undefined;
    if (found) tokenUse(found.category, found.name, node.getStart(sourceFile));
    return found !== undefined;
  };

  const step = (node: ts.Expression, category: TokenType) => {
    if (category === "spacing") tokenUse(category, "theme.spacing", node.getStart(sourceFile));
    else if (category === "radius") tokenUse(category, "theme.shape.borderRadius", node.getStart(sourceFile));
  };

  /** The template's source with each ${...} replaced by holes, so offsets still line up */
  const templateText = (template: ts.TemplateLiteral) => {
    const start = template.getStart(sourceFile) + 1;
    const characters = sourceFile.text.slice(start, template.getEnd() - 1).split("");
    const holes: Array<{ offset: number; end: number; expression: ts.Expression }> = [];
    if (ts.isTemplateExpression(template)) {
      let previous: ts.Node = template.head;
      for (const span of template.templateSpans) {
        const from = previous.getEnd() - 2;
        const to = span.literal.getStart(sourceFile) + 1;
        for (let i = from; i < to; i++) if (characters[i - start] !== "\n") characters[i - start] = HOLE;
        holes.push({ offset: from - start, end: to - start, expression: span.expression });
        previous = span.literal;
      }
    }
    return { start, content: characters.join(""), holes };
  };

  /** Set inside a "font" shorthand, where only the size is read */
  let shorthandFont = false;
  const sizeOnly = (content: string) => (shorthandFont ? fontSizePart(content) : content);

  /** An expression used as the value of a covered property */
  const value = (node: ts.Expression, category: TokenType, inCall = false): void => {
    node = unwrap(node);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const offset = node.getStart(sourceFile) + 1;
      const content = sourceFile.text.slice(offset, node.getEnd() - 1);
      // "grey.800" is a path into the theme's palette
      if (scaleNumbers && category === "color" && /^[a-z]\w*(\.\w+)+$/i.test(content)) {
        const found = resolveReference(["theme", "palette", ...content.split(".")], tokens);
        if (found) tokenUse(category, found.name, offset);
      } else text(sizeOnly(content), category, offset, variantNames);
    } else if (ts.isNumericLiteral(node) || (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand))) {
      // Numbers passed to functions are usually factors or opacities
      const number = ts.isNumericLiteral(node) ? node.text : `-${(node.operand as ts.NumericLiteral).text}`;
      if (inCall || shorthandFont || category === "color" || Number(number) === 0) return;
      if (scaleNumbers) step(node, category);
      else hardcoded(category, number, node.getStart(sourceFile));
    } else if (ts.isTemplateExpression(node)) {
      const { start, content, holes } = templateText(node);
      text(sizeOnly(content), category, start);
      for (const hole of holes) value(hole.expression, category, true);
    } else if (ts.isConditionalExpression(node)) {
      value(node.whenTrue, category, inCall);
      value(node.whenFalse, category, inCall);
    } else if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken) {
        value(node.left, category, inCall);
        value(node.right, category, inCall);
      } else if (operator === ts.SyntaxKind.AmpersandAmpersandToken) {
        value(node.right, category, inCall);
      } else if (isArithmetic(operator)) {
        for (const operand of operands(node, isArithmetic)) value(operand, category, true);
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements) value(element, category, inCall);
    } else if (ts.isObjectLiteralExpression(node)) {
      // Responsive values such as { xs: 8, md: 16 }
      styles(node, category);
    } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      for (const result of returned(node)) value(result, category, inCall);
    } else if (ts.isCallExpression(node)) {
      if (themeCall(node)) return;
      for (const argument of node.arguments) value(argument, category, true);
    } else if (resolve(node)) {
      reference(node);
    } else {
      follow(node, (source) => value(source, category, inCall));
    }
  };

  /** Reads what a name holds, each declaration once however often it is used */
  const followed = new Set<ts.Node>();
  const follow = (node: ts.Expression, read: (source: ts.Expression) => void) => {
    for (const source of sources(node)) {
      if (source === node || followed.has(source)) continue;
      followed.add(source);
      read(source);
    }
  };

  /** An expression that holds style declarations */
  const styles = (node: ts.Expression, inherited?: TokenType): void => {
    node = unwrap(node);
    if (ts.isObjectLiteralExpression(node)) {
      if (seen.has(node)) return;
      seen.add(node);
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) styles(property.expression, inherited);
        else if (ts.isMethodDeclaration(property)) returned(property).forEach((r) => styles(r, inherited));
        else if (ts.isShorthandPropertyAssignment(property)) {
          const category = categoryOf(property.name.text) ?? (scaleNumbers ? systemCategory(property.name.text) : undefined) ?? inherited;
          if (category) value(property.name, category);
        } else if (ts.isPropertyAssignment(property)) {
          const key = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : "";
          const category = categoryOf(key) ?? (scaleNumbers ? systemCategory(key) : undefined) ?? inherited;
          const written = unwrap(property.initializer);
          // sx={{ typography: "body2" }} takes a variant of the theme
          if (key === "typography" && scaleNumbers && ts.isStringLiteralLike(written) && /^\w+$/.test(written.text)) {
            const found = resolveReference(["theme", "typography", written.text], tokens);
            if (found) tokenUse(found.category, found.name, written.getStart(sourceFile));
          } else if (key === "font") {
            // font: { size } is an object of its own, not a shorthand
            if (ts.isObjectLiteralExpression(unwrap(property.initializer))) styles(property.initializer);
            else {
              shorthandFont = true;
              value(property.initializer, "fontSize");
              shorthandFont = false;
            }
          } else if (category) value(property.initializer, category);
          else styles(property.initializer);
        }
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach((element) => styles(element, inherited));
    } else if (ts.isConditionalExpression(node)) {
      styles(node.whenTrue, inherited);
      styles(node.whenFalse, inherited);
    } else if (ts.isBinaryExpression(node)) {
      styles(node.right, inherited);
    } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      returned(node).forEach((r) => styles(r, inherited));
    } else if (themePath(node)?.includes("typography")) {
      // ...theme.typography.h6
      reference(node);
    } else if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      // style={box}
      follow(node, (source) => styles(source, inherited));
    }
  };

  /** Styles read the way "sx" is */
  const systemStyles = (node: ts.Expression) => {
    const before = scaleNumbers;
    scaleNumbers = true;
    styles(node);
    scaleNumbers = before;
  };

  const visited = new Set<ts.Node>();
  /**
   * An expression that evaluates to class names. Names are followed to what is
   * assigned to them in this file, unless "follow" says they are only a fragment.
   */
  const classNames = (node: ts.Expression, follow = true): void => {
    node = unwrap(node);
    if (visited.has(node)) return;
    const again = (child: ts.Expression) => classNames(child, follow);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      visited.add(node);
      const offset = node.getStart(sourceFile) + 1;
      classes(sourceFile.text.slice(offset, node.getEnd() - 1), offset);
    } else if (ts.isTemplateExpression(node)) {
      visited.add(node);
      const { start, content, holes } = templateText(node);
      classes(content, start);
      for (const hole of holes) {
        const separate = /^\s?$/.test(content.charAt(hole.offset - 1)) && /^\s?$/.test(content.charAt(hole.end));
        classNames(hole.expression, follow && separate);
      }
    } else if (ts.isConditionalExpression(node)) {
      again(node.whenTrue);
      again(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) again(node.right);
      else if (operator === ts.SyntaxKind.PlusToken) {
        operands(node, (kind) => kind === ts.SyntaxKind.PlusToken).forEach(again);
      } else if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken) {
        again(node.left);
        again(node.right);
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach(again);
    } else if (ts.isSpreadElement(node)) {
      again(node.expression);
    } else if (ts.isObjectLiteralExpression(node)) {
      // { "bg-red-500": active }
      for (const property of node.properties) {
        if (property.name && ts.isStringLiteral(property.name)) again(property.name);
      }
    } else if (follow) {
      visited.add(node);
      const callee = ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) ? node.expression : undefined;
      const method = callee?.name.text;
      const [first] = callee ? (node as ts.CallExpression).arguments : [];
      if (method === "join") {
        // join("-") builds one name out of parts
        if (first && ts.isStringLiteralLike(first) && /^\s+$/.test(first.text)) again(callee!.expression);
      } else if (method === "filter" || method === "trim" || method === "slice") again(callee!.expression);
      else if (method === "map" || method === "flatMap") {
        if (first && (ts.isArrowFunction(first) || ts.isFunctionExpression(first))) returned(first).forEach(again);
      } else sources(node).forEach((source) => source !== node && again(source));
    }
  };

  /** Class names per part: { root: "..." }, possibly nested or computed by a function */
  const classSlots = (node: ts.Expression): void => {
    node = unwrap(node);
    if (ts.isObjectLiteralExpression(node)) {
      if (visited.has(node)) return;
      visited.add(node);
      for (const property of node.properties) {
        if (ts.isPropertyAssignment(property)) classSlots(property.initializer);
        else if (ts.isShorthandPropertyAssignment(property)) classSlots(property.name);
        else if (ts.isSpreadAssignment(property)) classSlots(property.expression);
        else if (ts.isMethodDeclaration(property)) returned(property).forEach(classSlots);
      }
    } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      returned(node).forEach(classSlots);
    } else if (ts.isConditionalExpression(node)) {
      classSlots(node.whenTrue);
      classSlots(node.whenFalse);
    } else if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      sources(node).forEach((source) => source !== node && classSlots(source));
    } else classNames(node);
  };

  /** The properties of an object literal, or of the one a name stands for */
  const entries = (node: ts.Expression): Array<[string, ts.Expression]> =>
    sources(node).flatMap((object) =>
      ts.isObjectLiteralExpression(object)
        ? object.properties.flatMap((p): Array<[string, ts.Expression]> => {
            if (ts.isShorthandPropertyAssignment(p)) return [[p.name.text, p.name]];
            if (!ts.isPropertyAssignment(p)) return [];
            const named = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name);
            return [[named ? (p.name as ts.Identifier).text : p.name.getText(sourceFile), p.initializer]];
          })
        : []
    );

  /**
   * The config of tv() and the second argument of cva():
   * { base, slots, variants: { size: { sm: classes } }, compoundVariants: [{ size, class }] }
   */
  const recipe = (config: ts.Expression) => {
    for (const [key, initializer] of entries(config)) {
      if (key === "base" || key === "class" || key === "className") classNames(initializer);
      else if (key === "slots") classSlots(initializer);
      else if (key === "variants") {
        for (const [, options] of entries(initializer)) entries(options).forEach(([, list]) => classSlots(list));
      } else if (key === "compoundVariants" || key === "compoundSlots") {
        for (const list of sources(initializer)) {
          if (!ts.isArrayLiteralExpression(list)) continue;
          for (const element of list.elements) {
            entries(element).forEach(([name, value]) => /^(class|className)$/.test(name) && classSlots(value));
          }
        }
      }
    }
  };

  const css = (template: ts.TemplateLiteral) => {
    const { start, content, holes } = templateText(template);
    const clean = content.replace(/\/\*[\s\S]*?\*\/|(?<![:\w/])\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));
    const declaration = /(?<=^|[;{}]\s*|\n\s*)([a-zA-Z-]+)\s*:([^;{}]*)(?=[;}]|$)/g;
    for (const found of clean.matchAll(declaration)) {
      const category = categoryOf(found[1]);
      if (!category) continue;
      const end = (found.index as number) + found[0].length;
      const from = end - found[2].length;
      text(found[1] === "font" ? fontSizePart(found[2]) : found[2], category, start + from);
      for (const hole of holes) {
        if (hole.offset >= from && hole.offset < end) value(hole.expression, category, true);
      }
    }
  };

  walk(sourceFile, (node) => {
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sourceFile);
      const initializer = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (!initializer) return;
      if (CLASS_ATTRIBUTE.test(name)) return classNames(initializer);
      if (CLASS_SLOTS.test(name)) return classSlots(initializer);
      const system = !STYLE_ATTRIBUTE.test(name) && onDesignSystem(node);
      scaleNumbers = name === "sx" || system;
      variantNames = name === "color" && resolveTag(node.parent.parent, sourceFile, imports) !== null;
      if (STYLE_ATTRIBUTE.test(name)) styles(initializer);
      else {
        const category = VALUE_ATTRIBUTE.test(name) ? categoryOf(name) : system ? systemCategory(name) : undefined;
        if (category) value(initializer, category);
      }
      scaleNumbers = false;
      variantNames = false;
    } else if (ts.isPropertyAssignment(node) && node.name.getText(sourceFile) === "sx") {
      // Nested, as in slotProps={{ paper: { sx: {...} } }}
      systemStyles(node.initializer);
    } else if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      // { className: "..." } handed on as props
      const key = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : "";
      const held = ts.isPropertyAssignment(node) ? node.initializer : node.name;
      if (CLASS_KEY.test(key)) classNames(held);
      else if (CLASS_KEYS.test(key)) classSlots(held);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const written = callee.getText(sourceFile);
      const from = imports.get(written);
      if (from?.source === "tailwind-variants" ? from.imported === "tv" : written === "tv") {
        if (node.arguments[0]) recipe(node.arguments[0]);
      } else if (CLASS_CALL.test(written) || CLASS_PACKAGE.test(imports.get(written)?.source ?? "")) {
        const isCva = written === "cva" || imports.get(written)?.imported === "cva";
        if (!isCva) node.arguments.forEach((argument) => classNames(argument));
        else {
          if (node.arguments[0]) classNames(node.arguments[0]);
          if (node.arguments[1]) recipe(node.arguments[1]);
        }
        return;
      }
      const isStyleCall =
        STYLE_CALL.test(written) ||
        // styled.div({}) or styled(Button)({}), but not styled(Button) itself
        ((ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee)) && isStyled(callee) &&
          !/\.(attrs|withConfig)$/.test(written));
      if (isStyleCall) node.arguments.forEach((argument) => styles(argument));
    } else if (ts.isTaggedTemplateExpression(node)) {
      const tag = node.tag;
      if (STYLE_TAG.test(tag.getText(sourceFile)) || isStyled(tag)) css(node.template);
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      const initializer = unwrap(node.initializer);
      const typed = STYLE_TYPE.test(node.type?.getText(sourceFile) ?? "") ||
        (ts.isSatisfiesExpression(node.initializer) && STYLE_TYPE.test(node.initializer.type.getText(sourceFile)));
      const named = /styles?$/i.test(node.name.getText(sourceFile));
      const system = /\bSxProps\b/.test(`${node.type?.getText(sourceFile)} ${node.initializer.getText(sourceFile).split(" satisfies ")[1]}`);
      if ((typed || named) && (ts.isObjectLiteralExpression(initializer) || ts.isArrayLiteralExpression(initializer))) {
        if (system) systemStyles(initializer);
        else styles(initializer);
      }
    }
  });
}

export const tokensRule: Rule = {
  name: "tokens",
  apiVersion: 1,
  accepts: ["ts-ast", "css"],
  checks: true,
  run: (context) => (context.input.kind === "css" ? analyzeStylesheet(context) : analyzeSource(context)),
};
