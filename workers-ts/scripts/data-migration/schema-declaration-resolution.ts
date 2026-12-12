import { parseCreateTables } from "./schema-audit.js";
import { proveStaticSqlConstants, type StaticConstantProof,
  type StaticConstantProofMetadata } from "./schema-constant-source-proof.js";
import { extractStaticMigrationSql, type StaticSqlLiteral,
  type UnresolvedSqlSource } from "./schema-source-extraction.js";

export interface SchemaDeclarationInput {
  sourceName: string;
  sourceText: string;
}

export interface SchemaDeclarationResolution {
  /** Preserve the literal-only audit, including the original unknown positions. */
  originalUnresolved: UnresolvedSqlSource[];
  /** In-memory values only. Strip sql before serializing the ordinary literal metadata. */
  staticSqlLiterals: StaticSqlLiteral[];
  provenDeclarations: StaticConstantProofMetadata[];
  provenTableNames: string[];
  unresolved: UnresolvedSqlSource[];
}

// Count every recognizable CREATE, including duplicates the existing table Map
// intentionally coalesces. A comment or other ambiguous match can only veto.
function countTables(text: string, counts: Map<string, number>): void {
  const pattern = /\bCREATE\s+(?:(?:TEMP|TEMPORARY|UNLOGGED|FOREIGN)\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"?public"?|%I)\s*\.\s*)?["\x60]?([a-z_][a-z0-9_]*)\b/giu;
  for (const match of text.matchAll(pattern)) {
    const name = match[1].toLowerCase();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
}

// Only complete dollar-quoted function bodies may vary in the source.
// No identifier, table, expression fragment, or arbitrary SQL substitution.
const functionForm = /^CREATE\s+FUNCTION\s+public\.[a-z_][a-z0-9_]*\(\)\s+RETURNS\s+(?:trigger|void)\s+LANGUAGE\s+plpgsql\s+(?:SECURITY\s+(?:INVOKER|DEFINER)\s+)?(?:SET\s+search_path\s*=\s*pg_catalog\s+)?AS\s+(\$(?:[A-Za-z_]\w*)?\$)\$\{([A-Za-z_]\w*)\}\1$/u;
const tableForm = /^CREATE\s+TABLE\s+public\.([a-z_][a-z0-9_]*)\s*\([\s\S]+\)$/u;

function tableDeclarations(text: string, row: UnresolvedSqlSource, proof: StaticConstantProof): string[] | undefined {
  const { metadata: meta, value } = proof;
  const { expression, dependencies } = meta;
  if (row.reason !== "interpolated-template" || meta.expressionKind !== "TemplateExpression" ||
      !dependencies.length || dependencies.length !== row.expressionRanges.length ||
      !/(?:^|[;\n])\s*export\s+const\s+$/u.test(text.slice(0, meta.declaration.start)) ||
      !/^[A-Za-z_]\w*\s*=\s*$/u.test(text.slice(meta.declaration.start, row.start))) return;

  const token = text.slice(expression.start, expression.end);
  if (!token.startsWith("\x60") || !token.endsWith("\x60") ||
      /[\\\r\u0000\u2028\u2029]|--|\/\*/u.test(token) ||
      /[\\\r\u0000\u2028\u2029]|--|\/\*|\bDO\b|\bformat\s*\(|%\w/iu.test(value)) return;
  const raw = token.slice(1, -1).trim();
  if (!raw.startsWith("CREATE TABLE public.") || !raw.endsWith(";")) return;

  const tables: string[] = [];
  const bodies: { tag: string; name: string }[] = [];
  for (const part of raw.slice(0, -1).split(";")) {
    const statement = part.trim();
    const fn = functionForm.exec(statement);
    if (fn) {
      bodies.push({ tag: fn[1], name: fn[2] });
      continue;
    }
    if (/\$\{|\$\w*\$/u.test(statement)) return;
    if (/^CREATE\s+TRIGGER\b/u.test(statement)) {
      if (!/\bEXECUTE\s+FUNCTION\s+public\.[a-z_][a-z0-9_]*\(\)$/u.test(statement) ||
          statement.match(/\bEXECUTE\b/giu)?.length !== 1) return;
      continue;
    }
    if (/\bEXECUTE\b/iu.test(statement)) return;
    const table = tableForm.exec(statement);
    if (table) {
      if (bodies.length || table[1].length > 63) return;
      tables.push(table[1]);
    } else if (!/^(?:CREATE\s+(?:UNIQUE\s+)?INDEX|REVOKE\s+ALL|INSERT\s+INTO)\b/u.test(statement)) return;
  }
  if (!tables.length || bodies.length !== dependencies.length) return;

  // Rebuild from the actual AST span boundaries and compare the complete value
  // against the independent, bounded same-file proof. Require each binding once.
  const used = new Set<string>();
  const pieces: string[] = [];
  let cursor = row.start + 1;
  for (const [index, span] of row.expressionRanges.entries()) {
    const { tag, name } = bodies[index];
    const dep = dependencies.find(d => d.symbol === name);
    const start = span.start - 2;
    if (!dep || used.has(name) || span.syntaxKind !== "Identifier" ||
        span.sourceName !== row.sourceName || dep.initializer.sourceName !== row.sourceName ||
        dep.declaration.end >= meta.declaration.start || start < cursor ||
        text.slice(start - tag.length, span.end + 1 + tag.length) !== tag + "$" + "{" + name + "}" + tag ||
        !/(?:^|[;\n])\s*(?:export\s+)?const\s+$/u.test(text.slice(0, dep.declaration.start))) return;
    const literal = text.slice(dep.initializer.start, dep.initializer.end);
    if (!literal.startsWith("\x60") || !literal.endsWith("\x60") ||
        /[\\\r]|\$\{|\$\w*\$|\bEXECUTE\b/iu.test(literal)) return;
    const body = literal.slice(1, -1);
    if (!/^\s*(?:DECLARE|BEGIN)\b[\s\S]*\bEND\s*$/u.test(body)) return;
    pieces.push(text.slice(cursor, start), body);
    cursor = span.end + 1;
    used.add(name);
  }
  pieces.push(text.slice(cursor, row.end - 1));
  if (pieces.join("") !== value) return;

  // The complete tables precede the first interpolation and are already in
  // raw TS. No reconstructed SQL is appended to the installation comparison.
  try {
    const prefix = text.slice(row.start + 1, row.expressionRanges[0].start - 2);
    const parsed = parseCreateTables(prefix, "postgres");
    if (parsed.size !== tables.length || tables.some(name => !parsed.get(name)?.columns.size)) return;
  } catch {
    return;
  }
  return tables;
}

/** Classify only previously disclosed exported declarations. No migration
 * module is loaded, and unresolved expressions keep their original positions.
 * This proves source bytes only, never installation or complete extraction. */
export function resolveSchemaDeclarations(sources: readonly SchemaDeclarationInput[]): SchemaDeclarationResolution {
  const originalUnresolved: UnresolvedSqlSource[] = [], staticSqlLiterals: StaticSqlLiteral[] = [];
  const rawCounts = new Map<string, number>(), valueCounts = new Map<string, number>();
  const paths = new Set<string>();
  const candidates = new Map<UnresolvedSqlSource, { metadata: StaticConstantProofMetadata; tables: string[] }>();
  for (const { sourceText, sourceName } of sources) {
    if (paths.has(sourceName)) throw new Error("Duplicate migration declaration source");
    paths.add(sourceName);
    const extraction = extractStaticMigrationSql(sourceText, sourceName);
    originalUnresolved.push(...extraction.unresolved);
    staticSqlLiterals.push(...extraction.staticSqlLiterals);
    countTables(sourceText, rawCounts);
    for (const literal of extraction.staticSqlLiterals) countTables(literal.sql, valueCounts);
    if (!extraction.unresolved.some(row => row.symbol)) continue;
    for (const proof of proveStaticSqlConstants(sourceText, sourceName)) {
      countTables(proof.value, valueCounts);
      const meta = proof.metadata;
      const matches = extraction.unresolved.filter(row =>
        row.sourceName === meta.sourceName && row.symbol === meta.symbol && row.reason === meta.unresolvedReason &&
        row.start === meta.expression.start && row.end === meta.expression.end &&
        row.line === meta.expression.line && row.column === meta.expression.column);
      if (matches.length !== 1) continue;
      const row = matches[0];
      const tables = tableDeclarations(sourceText, row, proof);
      if (tables) candidates.set(row, { metadata: meta, tables });
    }
  }
  // A later file can invalidate an earlier declaration. Do not admit any
  // member of a multi-table declaration if one table has a second source.
  const provenDeclarations: StaticConstantProofMetadata[] = [], provenTableNames: string[] = [];
  const unresolved = originalUnresolved.filter(row => {
    const candidate = candidates.get(row);
    if (!candidate || candidate.tables.some(name => rawCounts.get(name) !== 1 || valueCounts.get(name) !== 1)) return true;
    provenDeclarations.push(candidate.metadata);
    provenTableNames.push(...candidate.tables);
    return false;
  });
  return { originalUnresolved, staticSqlLiterals, provenDeclarations, provenTableNames: provenTableNames.sort(), unresolved };
}
