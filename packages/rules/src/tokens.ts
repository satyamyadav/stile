/**
 * Values are only read in style contexts: style-like JSX attributes, color and
 * size props, style objects and CSS-in-JS templates.
 */
import * as ts from "typescript";
import { Rule, RuleContext, TokenType } from "@stile/types";
import { fromPackage, positionAt, readImports, resolveTag, walk } from "./ast";
import { categoryOf, HOLE, scanValue, tokenFor } from "./style-values";

const STYLE_ATTRIBUTE = /^(style|styles|sx|css)$|Style$/;
const VALUE_ATTRIBUTE = /^(color|bg|background|backgroundColor|borderColor|textColor|tintColor|fill|stroke|fontSize|borderRadius|radius|padding(Top|Right|Bottom|Left)?|margin(Top|Right|Bottom|Left)?|gap|rowGap|columnGap)$/;
const STYLE_TYPE = /\b(CSSProperties|CSSObject|ViewStyle|TextStyle|ImageStyle|SxProps)\b/;
const STYLE_CALL = /^(css|createGlobalStyle|keyframes|injectGlobal|createStyles|makeStyles|StyleSheet\.create|stylex\.create)$/;
const STYLE_TAG = /^(css|createGlobalStyle|keyframes|injectGlobal)$/;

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

function analyze(context: RuleContext): void {
  const sourceFile = context.input.data as ts.SourceFile;
  const { tokens } = context.designSystem;
  const seen = new Set<ts.Node>();
  const imports = readImports(sourceFile);
  /** In "sx" and design system props, a bare number is a theme scale step, not a value */
  let scaleNumbers = false;
  const onDesignSystem = (attribute: ts.JsxAttribute) => {
    const element = attribute.parent.parent;
    const source = resolveTag(element, sourceFile, imports)?.import?.source;
    return source !== undefined && context.designSystem.packages.some((name) => fromPackage(source, name));
  };

  const tokenUse = (category: TokenType, token: string, offset: number) =>
    context.fact({
      kind: "token", name: category, value: token,
      line: positionAt(sourceFile, offset).line, data: { status: "token" },
    });

  const hardcoded = (category: TokenType, value: string, offset: number) => {
    const at = positionAt(sourceFile, offset);
    const match = tokenFor(value, category, tokens)?.name;
    context.fact({ kind: "token", name: category, value, line: at.line, data: { status: "hardcoded" } });
    context.report({
      message: `Hardcoded ${category} "${value}"; ${match ? `use token ${match}` : "no token has this value"}`,
      ...at,
      data: { category, value, ...(match ? { token: match } : {}) },
    });
  };

  /** Scans text that starts at the given offset in the file */
  const text = (content: string, category: TokenType, offset: number) => {
    for (const match of scanValue(content, category, tokens)) {
      if (match.token) tokenUse(category, match.token, offset + match.index);
      else hardcoded(category, match.value, offset + match.index);
    }
  };

  const reference = (node: ts.Expression): boolean => {
    const path = accessPath(node);
    if (!path) return false;
    const joined = `.${path.join(".")}`;
    const token = tokens.find((t) => joined.endsWith(`.${t.name}`));
    if (token) tokenUse(token.type, token.name, node.getStart(sourceFile));
    return true;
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
      text(sourceFile.text.slice(node.getStart(sourceFile) + 1, node.getEnd() - 1), category, node.getStart(sourceFile) + 1);
    } else if (ts.isNumericLiteral(node)) {
      // Numbers passed to functions are usually factors or opacities
      if (!inCall && !scaleNumbers && category !== "color" && Number(node.text) !== 0) hardcoded(category, node.text, node.getStart(sourceFile));
    } else if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
      if (!inCall && !scaleNumbers && category !== "color" && Number(node.operand.text) !== 0) {
        hardcoded(category, `-${node.operand.text}`, node.getStart(sourceFile));
      }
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
          const category = categoryOf(key) ?? inherited;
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
      scaleNumbers = name === "sx" || (!STYLE_ATTRIBUTE.test(name) && onDesignSystem(node));
      if (STYLE_ATTRIBUTE.test(name)) styles(initializer);
      else if (VALUE_ATTRIBUTE.test(name)) value(initializer, categoryOf(name) as TokenType);
      scaleNumbers = false;
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isStyleCall =
        STYLE_CALL.test(callee.getText(sourceFile)) ||
        // styled.div({}) or styled(Button)({}), but not styled(Button) itself
        ((ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee)) && isStyled(callee) &&
          !/\.(attrs|withConfig)$/.test(callee.getText(sourceFile)));
      if (isStyleCall) node.arguments.forEach((argument) => styles(argument));
    } else if (ts.isTaggedTemplateExpression(node)) {
      const tag = node.tag;
      if (STYLE_TAG.test(tag.getText(sourceFile)) || isStyled(tag)) css(node.template);
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      const initializer = unwrap(node.initializer);
      const typed = STYLE_TYPE.test(node.type?.getText(sourceFile) ?? "") ||
        (ts.isSatisfiesExpression(node.initializer) && STYLE_TYPE.test(node.initializer.type.getText(sourceFile)));
      const named = /styles?$/i.test(node.name.getText(sourceFile));
      if ((typed || named) && (ts.isObjectLiteralExpression(initializer) || ts.isArrayLiteralExpression(initializer))) {
        styles(initializer);
      }
    }
  });
}

export const tokensRule: Rule = {
  name: "tokens",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true,
  run: analyze,
};
