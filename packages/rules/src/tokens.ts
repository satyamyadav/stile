/**
 * Values are only read in style contexts: stylesheets, style-like JSX attributes,
 * color and size props, style objects, CSS-in-JS templates and class names.
 */
import * as ts from "typescript";
import { Position, Rule, RuleContext, TokenType } from "@stile/types";
import { positionAt, readImports, resolveTag, walk } from "./ast";
import { categorizer } from "./categorize";
import { categoryOf, HOLE, scanValue, tokenFor } from "./style-values";
import { classValues } from "./tailwind";
import { reference as resolveReference } from "./token-names";

const STYLE_ATTRIBUTE = /^(style|styles|sx|css)$|Style$/;
const VALUE_ATTRIBUTE = /^(color|bg|background|backgroundColor|borderColor|textColor|tintColor|fill|stroke|fontSize|borderRadius|radius|padding(Top|Right|Bottom|Left)?|margin(Top|Right|Bottom|Left)?|gap|rowGap|columnGap)$/;
const STYLE_TYPE = /\b(CSSProperties|CSSObject|ViewStyle|TextStyle|ImageStyle|SxProps)\b/;
const STYLE_CALL = /^(css|createGlobalStyle|keyframes|injectGlobal|createStyles|makeStyles|StyleSheet\.create|stylex\.create)$/;
const STYLE_TAG = /^(css|createGlobalStyle|keyframes|injectGlobal)$/;
const CLASS_ATTRIBUTE = /^(class|className)$|ClassName$/;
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

function returned(fn: ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration): ts.Expression[] {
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
      message: `Hardcoded ${category} "${value}"; ${match ? `use token ${match}` : "no token has this value"}`,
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
      if (category) text(value, category, offset);
    }
  }
}

function analyzeSource(context: RuleContext): void {
  const sourceFile = context.input.data as ts.SourceFile;
  const { tokens } = context.designSystem;
  const seen = new Set<ts.Node>();
  const imports = readImports(sourceFile);
  const categorize = categorizer(context.designSystem, context.file.absolutePath, sourceFile, imports);
  /** In "sx" and design system props, a bare number is a theme scale step, and MUI names apply */
  let scaleNumbers = false;
  const onDesignSystem = (attribute: ts.JsxAttribute) => {
    const element = attribute.parent.parent;
    const tag = resolveTag(element, sourceFile, imports);
    return tag?.import !== undefined && categorize(tag) === "ds";
  };

  /** A bare color word on a component's "color" prop names a variant */
  let variantNames = false;
  const { tokenUse, hardcoded, text, classes } = emitter(context, (offset) => positionAt(sourceFile, offset));

  const reference = (node: ts.Expression): void => {
    const path = accessPath(node);
    const found = path && resolveReference(path, tokens);
    if (found) tokenUse(found.category, found.name, node.getStart(sourceFile));
  };

  /** theme.spacing(2) and theme.typography.pxToRem(14) read the theme */
  const themeCall = (node: ts.CallExpression): boolean => {
    const path = accessPath(node.expression);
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
    const holes: Array<{ offset: number; expression: ts.Expression }> = [];
    if (ts.isTemplateExpression(template)) {
      let previous: ts.Node = template.head;
      for (const span of template.templateSpans) {
        const from = previous.getEnd() - 2;
        const to = span.literal.getStart(sourceFile) + 1;
        for (let i = from; i < to; i++) if (characters[i - start] !== "\n") characters[i - start] = HOLE;
        holes.push({ offset: from - start, expression: span.expression });
        previous = span.literal;
      }
    }
    return { start, content: characters.join(""), holes };
  };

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
      } else text(content, category, offset, variantNames);
    } else if (ts.isNumericLiteral(node) || (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand))) {
      // Numbers passed to functions are usually factors or opacities
      const number = ts.isNumericLiteral(node) ? node.text : `-${(node.operand as ts.NumericLiteral).text}`;
      if (inCall || category === "color" || Number(number) === 0) return;
      if (scaleNumbers) step(node, category);
      else hardcoded(category, number, node.getStart(sourceFile));
    } else if (ts.isTemplateExpression(node)) {
      const { start, content, holes } = templateText(node);
      text(content, category, start);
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
      } else if (operator >= ts.SyntaxKind.PlusToken && operator <= ts.SyntaxKind.PercentToken) {
        value(node.left, category, true);
        value(node.right, category, true);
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
    } else {
      reference(node);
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
        else if (ts.isPropertyAssignment(property)) {
          const key = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : "";
          const category = categoryOf(key) ?? (scaleNumbers ? systemCategory(key) : undefined) ?? inherited;
          if (category) value(property.initializer, category);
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
    } else if (accessPath(node)?.includes("typography")) {
      // ...theme.typography.h6
      reference(node);
    }
  };

  /** Styles read the way "sx" is */
  const systemStyles = (node: ts.Expression) => {
    const before = scaleNumbers;
    scaleNumbers = true;
    styles(node);
    scaleNumbers = before;
  };

  const classStrings = new Set<ts.Node>();
  /** An expression that evaluates to class names */
  const classNames = (node: ts.Expression): void => {
    node = unwrap(node);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (classStrings.has(node)) return;
      classStrings.add(node);
      const offset = node.getStart(sourceFile) + 1;
      classes(sourceFile.text.slice(offset, node.getEnd() - 1), offset);
    } else if (ts.isTemplateExpression(node)) {
      const { start, content, holes } = templateText(node);
      classes(content, start);
      holes.forEach((hole) => classNames(hole.expression));
    } else if (ts.isConditionalExpression(node)) {
      classNames(node.whenTrue);
      classNames(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) classNames(node.right);
      else if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken || operator === ts.SyntaxKind.PlusToken) {
        classNames(node.left);
        classNames(node.right);
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach(classNames);
    } else if (ts.isObjectLiteralExpression(node)) {
      // { "bg-red-500": active }
      for (const property of node.properties) {
        if (property.name && ts.isStringLiteral(property.name)) classNames(property.name);
      }
    }
  };

  /** cva(base, { variants: { size: { sm: classes } }, compoundVariants: [{ size, class }] }) */
  const variants = (config: ts.Expression) => {
    const entries = (node: ts.Expression): Array<[string, ts.Expression]> => {
      const object = unwrap(node);
      if (!ts.isObjectLiteralExpression(object)) return [];
      return object.properties.filter(ts.isPropertyAssignment).map((p) => [p.name.getText(sourceFile), p.initializer]);
    };
    for (const [key, initializer] of entries(config)) {
      if (key === "variants") {
        for (const [, options] of entries(initializer)) entries(options).forEach(([, list]) => classNames(list));
      } else if (key === "compoundVariants" && ts.isArrayLiteralExpression(initializer)) {
        for (const element of initializer.elements) {
          entries(element).forEach(([name, list]) => /^(class|className)$/.test(name) && classNames(list));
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
      text(found[2], category, start + from);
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
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const written = callee.getText(sourceFile);
      if (CLASS_CALL.test(written) || CLASS_PACKAGE.test(imports.get(written)?.source ?? "")) {
        const isCva = written === "cva" || imports.get(written)?.imported === "cva";
        if (!isCva) node.arguments.forEach(classNames);
        else {
          if (node.arguments[0]) classNames(node.arguments[0]);
          if (node.arguments[1]) variants(node.arguments[1]);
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
