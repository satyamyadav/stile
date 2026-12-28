import * as ts from "typescript";
import { Rule } from "@stile/types";
import { positionOf, readImports, resolveTag, walk } from "./ast";
import { categorizer, exportedName } from "./categorize";
import { isComponentName, isObject, isText } from "./options";
import { isInside } from "./resolve";

export interface A11yOptions {
  /** Component name to the props that make it icon-only; {} means it always is */
  iconOnly: Record<string, Record<string, string | string[] | true>>;
  /** Props of the design system's components that become the accessible name */
  labelProps?: string[];
}

type Element = ts.JsxElement | ts.JsxSelfClosingElement;
/** What a piece of JSX gives its control; undefined if it draws nothing */
type Name = "named" | "unnamed" | "unclear" | undefined;

const NAMING = ["aria-label", "aria-labelledby", "title"];
/** A component with no children that is likely to draw text, such as <Trans /> */
const SUGGESTS_TEXT = /trans|message|text|label|hidden|avatar|reader|sronly/i;

const openingOf = (element: Element) => (ts.isJsxElement(element) ? element.openingElement : element);

const attributesOf = (element: Element) => openingOf(element).attributes.properties;

const attribute = (element: Element, name: string) =>
  attributesOf(element).find(
    (a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name
  );

const hasSpread = (element: Element) => attributesOf(element).some(ts.isJsxSpreadAttribute);

/** The value of a prop that is written out, as size="icon", size={"icon"}, a bare prop or {false} */
function literal(found: ts.JsxAttribute | undefined): string | boolean | undefined {
  if (!found) return undefined;
  if (!found.initializer) return true;
  const value = ts.isJsxExpression(found.initializer) ? found.initializer.expression : found.initializer;
  if (value?.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (value?.kind === ts.SyntaxKind.FalseKeyword) return false;
  return value && ts.isStringLiteralLike(value) ? value.text : undefined;
}

/** Written out as hidden, so nothing inside is read out */
function isHidden(element: Element): boolean {
  const aria = literal(attribute(element, "aria-hidden"));
  return aria === true || aria === "true" || literal(attribute(element, "hidden")) === true;
}

/** Hidden, or by a value the code does not show */
function mayBeHidden(element: Element): boolean {
  return ["aria-hidden", "hidden"].some((name) => {
    const found = attribute(element, name);
    const value = literal(found);
    return found !== undefined && value !== false && value !== "false";
  });
}

/** Whether a naming prop may give a name: all but an empty text, undefined and null */
function gives(found: ts.JsxAttribute | undefined): boolean {
  if (!found) return false;
  if (!found.initializer) return true;
  const value = ts.isJsxExpression(found.initializer) ? found.initializer.expression : found.initializer;
  if (!value) return false;
  if (ts.isStringLiteralLike(value)) return value.text.trim() !== "";
  return value.kind !== ts.SyntaxKind.NullKeyword && !(ts.isIdentifier(value) && value.text === "undefined");
}

/** The JSX children, or else the "children" prop */
function childrenOf(element: Element): ts.Node[] {
  const nested = ts.isJsxElement(element)
    ? element.children.filter(
        (child) =>
          !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces) &&
          !(ts.isJsxExpression(child) && !child.expression)
      )
    : [];
  if (nested.length) return nested;
  const prop = attribute(element, "children")?.initializer;
  return prop ? [prop] : [];
}

/** Side by side, one name is enough */
function together(parts: Name[]): Name {
  return (["named", "unclear", "unnamed"] as const).find((name) => parts.includes(name));
}

function content(node: ts.Node, naming: string[]): Name {
  const next = (inner: ts.Node) => content(inner, naming);
  if (ts.isJsxText(node)) return node.containsOnlyTriviaWhiteSpaces ? undefined : "named";
  if (ts.isJsxExpression(node)) {
    if (node.dotDotDotToken) return "unclear";
    return node.expression && next(node.expression);
  }
  if (ts.isJsxFragment(node)) return together(node.children.map(next));
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    if (isHidden(node)) return "unnamed";
    if ([...naming, "alt"].some((name) => gives(attribute(node, name)))) return "named";
    if (attribute(node, "dangerouslySetInnerHTML")) return "unclear";
    const children = childrenOf(node);
    const tag = openingOf(node).tagName.getText();
    const childless = !children.length && !/^[a-z][^.]*$/.test(tag);
    if (childless && (SUGGESTS_TEXT.test(tag) || hasSpread(node))) return "unclear";
    return together(children.map(next)) ?? "unnamed";
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return next(node.expression);
  if (ts.isConditionalExpression(node)) {
    const drawn = new Set([next(node.whenTrue), next(node.whenFalse)].filter(Boolean));
    return drawn.size > 1 ? "unclear" : [...drawn][0];
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    return next(node.right);
  }
  if (ts.isStringLiteralLike(node)) return node.text.trim() ? "named" : undefined;
  if (ts.isNumericLiteral(node) || ts.isTemplateExpression(node)) return "named";
  const { kind } = node;
  const nothing =
    kind === ts.SyntaxKind.NullKeyword || kind === ts.SyntaxKind.FalseKeyword || kind === ts.SyntaxKind.TrueKeyword ||
    (ts.isIdentifier(node) && node.text === "undefined");
  return nothing ? undefined : "unclear";
}

/** The JSX around a node, past conditions and parentheses */
function outside(node: ts.Node): ts.Node {
  let parent = node.parent;
  while (
    ts.isJsxExpression(parent) || ts.isConditionalExpression(parent) ||
    ts.isBinaryExpression(parent) || ts.isParenthesizedExpression(parent)
  ) parent = parent.parent;
  return parent;
}

/** MUI, Carbon and Primer name a control from the Tooltip around it */
function namedByTooltip(element: Element): boolean {
  const parent = outside(element);
  if (!ts.isJsxElement(parent) || !parent.openingElement.tagName.getText().endsWith("Tooltip")) return false;
  return ["title", "label", "aria-label"].some((name) => gives(attribute(parent, name))) ||
    literal(attribute(parent, "type")) === "label";
}

/**
 * Whether a Tooltip, a render prop or an asChild parent may name a control; the last two pass their props and,
 * for render, their children on to it, also through one another
 */
function namedFromOutside(element: Element, naming: string[]): boolean {
  if (namedByTooltip(element)) return true;
  let wrapper = outside(element);
  const rendered = ts.isJsxAttribute(wrapper) && wrapper.name.getText() === "render";
  if (rendered) {
    const opening = wrapper.parent.parent as ts.JsxOpeningElement | ts.JsxSelfClosingElement;
    wrapper = ts.isJsxOpeningElement(opening) ? opening.parent : opening;
  } else if (!(ts.isJsxElement(wrapper) && attribute(wrapper, "asChild"))) return false;
  const around = wrapper as Element;
  if (hasSpread(around) || naming.some((name) => gives(attribute(around, name)))) return true;
  if (rendered) {
    const inside = together(childrenOf(around).map((child) => content(child, naming)));
    if (inside === "named" || inside === "unclear") return true;
  }
  return namedFromOutside(around, naming);
}

/** JSX given as the "icon" prop can carry the name, as <Close aria-label="Close" /> */
function namedByIcon(element: Element, naming: string[]): boolean {
  const value = attribute(element, "icon")?.initializer;
  let icon = value && ts.isJsxExpression(value) ? value.expression : undefined;
  while (icon && ts.isParenthesizedExpression(icon)) icon = icon.expression;
  return !!icon && (ts.isJsxElement(icon) || ts.isJsxSelfClosingElement(icon) || ts.isJsxFragment(icon)) &&
    content(icon, naming) === "named";
}

/** What a render prop draws the control as; a span or div is only its look, with the control around it */
function renderedAs(element: Element, naming: string[]): Name {
  const render = attribute(element, "render")?.initializer;
  if (!render) return undefined;
  const drawn = ts.isJsxExpression(render) ? render.expression : undefined;
  if (!drawn || !(ts.isJsxElement(drawn) || ts.isJsxSelfClosingElement(drawn))) return "unclear";
  if (naming.some((name) => gives(attribute(drawn, name)))) return "named";
  return /^(span|div)$/.test(openingOf(drawn).tagName.getText()) || hasSpread(drawn) ? "unclear" : undefined;
}

/** Whether the code gives a control a name; "unclear" when it cannot tell */
function nameOf(element: Element, naming: string[]): Name {
  if (naming.some((name) => gives(attribute(element, name)))) return "named";
  const name = together(childrenOf(element).map((child) => content(child, naming))) ?? "unnamed";
  const rendered = renderedAs(element, naming);
  if (name === "named" || rendered === "named" || namedByIcon(element, naming)) return "named";
  // With asChild the child is the control
  const child = attribute(element, "asChild") ? childrenOf(element) : [];
  const spread = hasSpread(element) ||
    child.some((c) => (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) && hasSpread(c));
  const unseen = mayBeHidden(element) || attribute(element, "dangerouslySetInnerHTML");
  return spread || unseen || namedFromOutside(element, naming) || rendered ? "unclear" : name;
}

const isPropValue = (value: unknown) =>
  value === true || isText(value) || (Array.isArray(value) && value.length > 0 && value.every(isText));

export const a11y: Rule<A11yOptions> = {
  name: "a11y",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: false,
  validate(options) {
    if (!isObject(options)) return ['a11y options must be an object with "iconOnly"'];
    const problems = Object.keys(options)
      .filter((key) => !["iconOnly", "labelProps", "severity"].includes(key))
      .map((key) => `a11y has an unknown setting "${key}"`);
    const { iconOnly, labelProps } = options as unknown as Record<string, unknown>;
    if (!isObject(iconOnly)) {
      problems.push("a11y.iconOnly is required: component names and the props that make them icon-only");
    } else {
      for (const [name, props] of Object.entries(iconOnly)) {
        if (!isComponentName(name)) problems.push(`a11y.iconOnly: "${name}" is not a component name such as "IconButton"`);
        else if (!isObject(props)) problems.push(`a11y.iconOnly.${name} must be an object of props, or {} for every use`);
        else {
          for (const [prop, value] of Object.entries(props)) {
            if (!isPropValue(value)) problems.push(`a11y.iconOnly.${name}.${prop} must be a text, a list of texts or true`);
          }
        }
      }
    }
    if (labelProps !== undefined && !(Array.isArray(labelProps) && labelProps.every(isText))) {
      problems.push('a11y.labelProps must be a list of prop names such as ["label"]');
    }
    return problems;
  },
  run({ file, input, report, fact, designSystem }, { iconOnly, labelProps = [] }) {
    if (isInside(file.absolutePath, designSystem)) return;
    const sourceFile = input.data as ts.SourceFile;
    const imports = readImports(sourceFile);
    const categorize = categorizer(designSystem, file.absolutePath, sourceFile, imports);
    const naming = [...NAMING, ...labelProps];
    const fixes = ["aria-label", ...labelProps];
    const fix = fixes.length > 1 ? `${fixes.slice(0, -1).join(", ")} or ${fixes[fixes.length - 1]}` : fixes[0];

    walk(sourceFile, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const tag = resolveTag(node, sourceFile, imports);
      if (!tag) return;
      const { component, setsProps } = categorize(tag);
      if (!component || setsProps) return;
      const name = exportedName(component, tag);
      if (!Object.prototype.hasOwnProperty.call(iconOnly, name)) return;
      const element = ts.isJsxOpeningElement(node) ? node.parent : node;
      const iconProps = Object.entries(iconOnly[name]).every(([prop, value]) => {
        const written = literal(attribute(element, prop));
        return value === true ? written === true : ([] as unknown[]).concat(value).includes(written);
      });
      if (!iconProps) return;
      const result = nameOf(element, naming);
      if (result === "unclear") return;
      fact({ kind: "check", name, data: { status: result === "named" ? "pass" : "fail" } });
      if (result === "named") return;
      report({
        severity: "info",
        message: `Icon-only <${tag.written}> has no accessible name. Add ${fix}`,
        ...positionOf(sourceFile, node),
        data: { component: name },
      });
    });
  },
};
