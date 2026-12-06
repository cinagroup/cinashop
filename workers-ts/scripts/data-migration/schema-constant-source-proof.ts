import { createHash } from "node:crypto";
import ts from "typescript";
import { extractStaticMigrationSql, type SourcePosition, type UnresolvedSqlSource } from "./schema-source-extraction.js";

const MAX_SOURCE_BYTES = 4_000_000;
const MAX_DEPTH = 32;
const MAX_STEPS = 4_096;
const MAX_BYTES = 2_000_000;
const utf8 = new TextEncoder();

export const sourceProofSha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

export interface ProvenSourceRange extends SourcePosition {
  sha256: string;
}
export interface ConstantDependency {
  symbol: string;
  declaration: ProvenSourceRange;
  initializer: ProvenSourceRange;
}
export interface StaticConstantProofMetadata {
  sourceName: string;
  sourceSha256: string;
  symbol: string;
  unresolvedReason: UnresolvedSqlSource["reason"];
  expression: ProvenSourceRange;
  declaration: ProvenSourceRange;
  expressionKind: string;
  valueBytes: number;
  valueSha256: string;
  dependencies: ConstantDependency[];
}

/** In-memory only; callers persisting proof metadata must not emit value. */
export interface StaticConstantProof {
  metadata: StaticConstantProofMetadata;
  value: string;
}
export interface ExplicitMaintenancePair {
  maintenancePath: string;
  maintenanceBytes: number;
  maintenanceSha256: string;
  leadingCommentPrefixBytes: number;
  leadingCommentPrefixSha256: string;
  sourceName: string;
  sourceSha256: string;
  symbol: string;
  valueBytes: number;
  valueSha256: string;
}

interface Binding {
  node: ts.VariableDeclaration;
  immutable: boolean;
  exported: boolean;
}

/**
 * Supplemental declaration proof only, never an evaluator or installer.
 * The old unresolved record is retained in the ordinary schema audit.
 * A proof is emitted only for a previously reported exported *_SQL expression
 * built solely from cooked literal strings and earlier, unique same-file
 * top-level immutable constant bindings.
 */
export function proveStaticSqlConstants(sourceText: string, sourceName: string): StaticConstantProof[] {
  if (sourceText.length > MAX_SOURCE_BYTES || /[\uD800-\uDFFF]/u.test(sourceText) || utf8.encode(sourceText).length > MAX_SOURCE_BYTES)
    throw new Error("Migration source exceeds constant proof bounds or is not exact UTF-8");
  const extraction = extractStaticMigrationSql(sourceText, sourceName);
  const file = ts.createSourceFile(sourceName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const topLevel = new Map<string, Binding[]>();
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const node of statement.declarationList.declarations) {
      if (!ts.isIdentifier(node.name)) continue;
      const name = node.name.text;
      const bindings = topLevel.get(name) ?? [];
      bindings.push({ node, immutable: Boolean(statement.declarationList.flags & ts.NodeFlags.Const),
        exported: Boolean(statement.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) });
      topLevel.set(name, bindings);
    }
  }

  // Deliberately fail closed on duplicate or even independently shadowed
  // identifier declarations anywhere in the file. The supported grammar
  // contains no scopes, calls, destructuring, or other binding resolution.
  const bindingCounts = new Map<string, number>();
  const written = new Set<string>();
  function addBinding(name: ts.BindingName | ts.Identifier | undefined) {
    if (!name) return;
    if (ts.isIdentifier(name)) {
      bindingCounts.set(name.text, (bindingCounts.get(name.text) ?? 0) + 1);
    } else {
      for (const element of name.elements) {
        if (ts.isBindingElement(element)) addBinding(element.name);
      }
    }
  }
  function markWrite(target: ts.Node): void {
    if (ts.isIdentifier(target)) { written.add(target.text); return; }
    if (ts.isParenthesizedExpression(target) || ts.isSpreadElement(target) ||
        ts.isSpreadAssignment(target) || ts.isDeleteExpression(target) || ts.isNonNullExpression(target) ||
        ts.isAsExpression(target) || ts.isTypeAssertionExpression(target) || ts.isSatisfiesExpression(target)) {
      markWrite(target.expression); return;
    }
    if (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
      markWrite(target.expression); return;
    }
    if (ts.isArrayLiteralExpression(target)) {
      for (const element of target.elements) markWrite(element);
    } else if (ts.isObjectLiteralExpression(target)) {
      for (const property of target.properties) {
        if (ts.isPropertyAssignment(property)) markWrite(property.initializer);
        else if (ts.isShorthandPropertyAssignment(property)) markWrite(property.name);
        else if (ts.isSpreadAssignment(property)) markWrite(property.expression);
      }
    } else if (ts.isBinaryExpression(target) && target.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      markWrite(target.left);
    }
  }
  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) || ts.isParameter(node)) addBinding(node.name);
    else if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) ||
      ts.isClassDeclaration(node) || ts.isClassExpression(node) || ts.isEnumDeclaration(node) ||
      ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isTypeParameterDeclaration(node)) addBinding(node.name);
    else if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name)) addBinding(node.name);
    else if (ts.isImportClause(node)) addBinding(node.name);
    else if (ts.isImportSpecifier(node) || ts.isNamespaceImport(node) || ts.isImportEqualsDeclaration(node)) addBinding(node.name);

    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) markWrite(node.left);
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) markWrite(node.operand);
    if (ts.isDeleteExpression(node)) markWrite(node.expression);
    if ((ts.isForInStatement(node) || ts.isForOfStatement(node)) && !ts.isVariableDeclarationList(node.initializer))
      markWrite(node.initializer);
    ts.forEachChild(node, visit);
  }
  visit(file);

  const sourceSha256 = sourceProofSha256(sourceText);
  function range(node: ts.Node): ProvenSourceRange {
    const start = node.getStart(file), end = node.end;
    const location = file.getLineAndCharacterOfPosition(start);
    return { sourceName, start, end, line: location.line + 1, column: location.character + 1,
      sha256: sourceProofSha256(sourceText.slice(start, end)) };
  }
  function binding(symbol: string): Binding | undefined {
    const entries = topLevel.get(symbol);
    if (entries?.length !== 1 || bindingCounts.get(symbol) !== 1 || written.has(symbol)) return undefined;
    return entries[0].immutable && entries[0].node.initializer ? entries[0] : undefined;
  }
  function bounded(value: string): string | null {
    // Avoid lossy UTF-8 encodings or oversized concatenations.
    return value.length <= MAX_BYTES && !/[\uD800-\uDFFF]/u.test(value) && utf8.encode(value).length <= MAX_BYTES ? value : null;
  }

  const result: StaticConstantProof[] = [];
  for (const unknown of extraction.unresolved) {
    if (!unknown.symbol) continue;
    const target = binding(unknown.symbol);
    if (!target?.exported) continue;
    const expression = target.node.initializer!;
    if (expression.getStart(file) !== unknown.start || expression.end !== unknown.end) continue;

    const dependencies = new Map<string, ConstantDependency>();
    let steps = 0;
    function prove(node: ts.Expression, before: number, depth: number): string | null {
      if (depth > MAX_DEPTH || ++steps > MAX_STEPS) return null;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return bounded(node.text);
      if (ts.isIdentifier(node)) {
        const found = binding(node.text);
        if (!found || found.node.getStart(file) >= before) return null;
        const initializer = found.node.initializer!;
        dependencies.set(node.text, { symbol: node.text, declaration: range(found.node), initializer: range(initializer) });
        return prove(initializer, found.node.getStart(file), depth + 1);
      }
      if (ts.isTemplateExpression(node)) {
        let value = node.head.text;
        for (const span of node.templateSpans) {
          if (!ts.isIdentifier(span.expression)) return null;
          const part = prove(span.expression, before, depth + 1);
          if (part === null || (value = value + part + span.literal.text).length > MAX_BYTES) return null;
        }
        return bounded(value);
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = prove(node.left, before, depth + 1), right = prove(node.right, before, depth + 1);
        return left === null || right === null || left.length + right.length > MAX_BYTES ? null : bounded(left + right);
      }
      // No calls, imports, properties, tags, coercion, assignments, or arbitrary
      // operators. No execution even for expressions that look innocuous.
      return null;
    }

    const value = prove(expression, target.node.getStart(file), 0);
    if (value === null) continue;
    result.push({ value, metadata: {
      sourceName, sourceSha256, symbol: unknown.symbol, unresolvedReason: unknown.reason,
      expression: range(expression), declaration: range(target.node),
      expressionKind: ts.SyntaxKind[expression.kind], valueBytes: utf8.encode(value).length,
      valueSha256: sourceProofSha256(value), dependencies: [...dependencies.values()].sort((a, b) => a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0),
    } });
  }
  return result;
}

/** Exact bytes, excluding only a complete leading blank/comment-line prefix.
 * Not SQL normalization. Transaction statements, ACL, DDL, literals, whitespace
 * inside SQL, and trailing bytes are never removed or rewritten. */
export function proveExplicitMaintenancePair(proof: StaticConstantProof, maintenancePath: string, maintenanceSql: string): ExplicitMaintenancePair | null {
  const { value, metadata } = proof;
  if (!value || !maintenanceSql.endsWith(value)) return null;
  if (sourceProofSha256(value) !== metadata.valueSha256 || utf8.encode(value).length !== metadata.valueBytes) return null;
  const prefix = maintenanceSql.slice(0, maintenanceSql.length - value.length);
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085\u2028\u2029]/u.test(prefix) ||
      !/^(?:(?:[ \t]*--[^\r\n]*|[ \t]*)\r?\n)*$/u.test(prefix)) return null;
  return {
    maintenancePath, maintenanceBytes: utf8.encode(maintenanceSql).length,
    maintenanceSha256: sourceProofSha256(maintenanceSql),
    leadingCommentPrefixBytes: utf8.encode(prefix).length, leadingCommentPrefixSha256: sourceProofSha256(prefix),
    sourceName: metadata.sourceName, sourceSha256: metadata.sourceSha256, symbol: metadata.symbol,
    valueBytes: metadata.valueBytes, valueSha256: metadata.valueSha256,
  };
}
