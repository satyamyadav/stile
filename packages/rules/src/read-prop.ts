/** What a tag gives a prop, as far as the code shows */
import * as ts from "typescript";

export const UNREADABLE = Symbol("unreadable");
type Value = string | typeof UNREADABLE;
/** An opening or self-closing tag */
type Element = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

export interface PropRead {
  /** Each value the prop may have, with what gives it; a prop that is not set has none */
  values: Map<Value, ts.Node>;
  /** Where the code writes the prop, with any value but undefined */
  written?: ts.Node;
}

const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)
    ? unwrap(node.expression)
    : node;

const isUndefined = (node: ts.Expression) => ts.isIdentifier(node) && node.text === "undefined";

/** Each value an expression may have; null and undefined are none */
function valuesOf(expression: ts.Expression): Value[] {
  const node = unwrap(expression);
  if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return [node.text];
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return [`-${node.operand.text}`];
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return ["true"];
  if (node.kind === ts.SyntaxKind.FalseKeyword) return ["false"];
  if (node.kind === ts.SyntaxKind.NullKeyword || isUndefined(node)) return [];
  if (ts.isConditionalExpression(node)) return [...valuesOf(node.whenTrue), ...valuesOf(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    // The left of && is its condition
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return valuesOf(node.right);
    if (operator === ts.SyntaxKind.QuestionQuestionToken || operator === ts.SyntaxKind.BarBarToken) {
      return [...valuesOf(node.left), ...valuesOf(node.right)];
    }
  }
  return [UNREADABLE];
}

const write = (values: Value[], at: ts.Node, unset = false): PropRead => ({
  values: new Map(values.map((value) => [value, at])),
  written: unset ? undefined : at,
});

/** After something that may set the prop to anything */
const overwritten = ({ written }: PropRead, at: ts.Node): PropRead => ({ values: new Map([[UNREADABLE, at]]), written });

/** One of two ways the code can go */
const either = (a: PropRead, b: PropRead): PropRead => ({
  values: new Map([...a.values, ...b.values]),
  written: a.written ?? b.written,
});

/** Object literals, also under a condition, are read as attributes */
function spread(read: PropRead, expression: ts.Expression, prop: string, at: ts.Node): PropRead {
  const node = unwrap(expression);
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.reduce((before, property) => {
      if (ts.isSpreadAssignment(property)) return spread(before, property.expression, prop, at);
      const name = property.name;
      if (!name || ts.isComputedPropertyName(name)) return overwritten(before, at);
      if (name.text !== prop) return before;
      if (!ts.isPropertyAssignment(property)) return write([UNREADABLE], property);
      return write(valuesOf(property.initializer), property, isUndefined(unwrap(property.initializer)));
    }, read);
  }
  if (ts.isConditionalExpression(node)) {
    return either(spread(read, node.whenTrue, prop, at), spread(read, node.whenFalse, prop, at));
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    return either(read, spread(read, node.right, prop, at));
  }
  const nothing = node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.FalseKeyword || isUndefined(node);
  return nothing ? read : overwritten(read, at);
}

/** The last write wins; "setsProps" is for a styled().attrs() component, whose props replace the tag's */
export function readProp(element: Element, prop: string, setsProps = false): PropRead {
  const read = element.attributes.properties.reduce<PropRead>(
    (read, attribute) => {
      if (ts.isJsxSpreadAttribute(attribute)) return spread(read, attribute.expression, prop, attribute);
      if (attribute.name.getText() !== prop) return read;
      const { initializer } = attribute;
      if (!initializer) return write(["true"], attribute);
      if (ts.isStringLiteral(initializer)) return write([initializer.text], attribute);
      if (!ts.isJsxExpression(initializer)) return write([UNREADABLE], attribute);
      const { expression } = initializer;
      if (!expression) return read;
      return write(valuesOf(expression), attribute, isUndefined(unwrap(expression)));
    },
    { values: new Map() }
  );
  return setsProps ? overwritten(read, read.written ?? element) : read;
}
