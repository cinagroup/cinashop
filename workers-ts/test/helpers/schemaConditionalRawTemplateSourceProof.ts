import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import ts from "typescript";
import { comparePostgresDefinitions, parseCreateTables } from "../../scripts/data-migration/schema-audit";

/** Supplemental authored-source evidence only. This is explicitly conditional
 * on the standard unmodified String.raw intrinsic, not a runtime evaluation,
 * an installation proof, or an input to the ordinary strict SQL extractor. */
export const CONDITIONAL_RAW_TEMPLATE_ASSUMPTION = "standard-unmodified-String.raw-intrinsic-only" as const;
const MAX_SOURCE_BYTES=4_000_000, MAX_RAW_BYTES=2_000_000;
const SOURCE=/^workers-ts\/src\/migrations\/[A-Za-z0-9_]+\.ts$/u;
const NUMBERED=/^workers-ts\/migrations\/[0-9]{4}_[A-Za-z0-9_]+\.sql$/u;
const SYMBOL=/^[A-Z][A-Z0-9_]*_SQL$/u;
const sha=(value:Uint8Array|string)=>createHash("sha256").update(value).digest("hex");
const gitBlob=(value:Uint8Array)=>createHash("sha1").update("blob "+value.byteLength+"\0").update(value).digest("hex");
const bytes=(s:string)=>new TextEncoder().encode(s).byteLength;
const fail=(reason:string):never=>{throw new Error(`Conditional raw-template source proof rejected: ${reason}`);};

function exactText(input:Uint8Array):string {
  if(input.byteLength>MAX_SOURCE_BYTES)fail("source byte bound");
  let text:string;
  try {text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(input);}catch {return fail("invalid UTF-8");}
  // Refuse CRLF/CR (including the prefix) rather than introducing any
  // normalization even though ECMAScript normalizes raw template newlines.
  if(text.startsWith("\uFEFF")||text.includes("\r")||/[\uD800-\uDFFF]/u.test(text)
    ||!Buffer.from(new TextEncoder().encode(text)).equals(Buffer.from(input)))return fail("noncanonical exact LF UTF-8");
  return text;
}

export interface ConditionalRawTemplateSourceMetadata {
  file:string;gitBlob:string;sourceSha256:string;sourceBytes:number;symbol:string;
  expressionStart:number;expressionEnd:number;expressionSha256:string;rawBytes:number;rawSha256:string;
}
/** `rawTemplate` is transient in-memory data only; persist metadata, never
 * this object, and never print SQL or execute/import a migration module. */
export interface ConditionalRawTemplateSourceProof {
  assumption:typeof CONDITIONAL_RAW_TEMPLATE_ASSUMPTION;
  metadata:ConditionalRawTemplateSourceMetadata;
  rawTemplate:string;
}
export interface ConditionalNumberedPairMetadata {
  file:string;gitBlob:string;sha256:string;bytes:number;leadingCommentOnlyPrefixBytes:number;prefixSha256:string;
  kind:"numbered-root";
}
export interface ConditionalRawTemplatePairMetadata {
  source:ConditionalRawTemplateSourceMetadata;
  numbered:ConditionalNumberedPairMetadata;
  createTableCount:number;createTableNamesSha256:string;parsedDefinitionMetadataSha256:string;
  parsedColumnCount:number;parsedPrimaryKeyColumnCount:number;exactPairStaticTableDefinitionDrift:0;
}

function bindingContains(name:ts.BindingName|undefined,symbol:string):boolean {
  if(!name)return false;
  if(ts.isIdentifier(name))return name.text===symbol;
  return name.elements.some(element=>ts.isBindingElement(element)&&bindingContains(element.name,symbol));
}

function typeOnlyStatement(node:ts.Statement):boolean {
  return ts.isInterfaceDeclaration(node)||ts.isTypeAliasDeclaration(node)
    ||(ts.isImportDeclaration(node)&&node.importClause?.isTypeOnly===true);
}

/** A deliberately small lexical grammar: a single, exported top-level const
 * initialized by the direct String.raw member tag on a no-substitution
 * template, before any executable statements. Runtime imports/re-exports and
 * every other String identifier are rejected. This narrows the source witness
 * but does not prove ambient intrinsic identity at runtime. */
export function proveConditionalRawTemplateSource(input:Uint8Array,file:string,symbol:string):ConditionalRawTemplateSourceProof {
  if(!SOURCE.test(file)||!SYMBOL.test(symbol))return fail("explicit source/symbol identity");
  const text=exactText(input),source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
  if((source as ts.SourceFile&{parseDiagnostics:readonly ts.Diagnostic[]}).parseDiagnostics.length)return fail("invalid TypeScript syntax");
  const declarations=source.statements.flatMap(statement=>ts.isVariableStatement(statement)
    ?statement.declarationList.declarations.map(declaration=>({statement,declaration})):[])
    .filter(({declaration})=>ts.isIdentifier(declaration.name)&&declaration.name.text===symbol);
  if(declarations.length!==1)return fail("unique declared symbol required");
  const {statement,declaration}=declarations[0];
  if(declaration.name.getText(source)!==symbol||!(statement.declarationList.flags&ts.NodeFlags.Const)||statement.declarationList.declarations.length!==1
    ||!statement.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword))return fail("single exported const required");
  if(!source.statements.slice(0,source.statements.indexOf(statement)).every(typeOnlyStatement)
    ||source.statements.some(node=>(ts.isImportDeclaration(node)&&node.importClause?.isTypeOnly!==true)
      ||ts.isImportEqualsDeclaration(node)||(ts.isExportDeclaration(node)&&node.moduleSpecifier&&!node.isTypeOnly)))return fail("runtime import or preceding executable source");
  const expr=declaration.initializer;
  if(!expr||!ts.isTaggedTemplateExpression(expr)||expr.typeArguments?.length
    ||!ts.isPropertyAccessExpression(expr.tag)||expr.tag.questionDotToken||!ts.isIdentifier(expr.tag.expression)
    ||expr.tag.expression.text!=="String"||expr.tag.name.text!=="raw"||expr.tag.getText(source)!=="String.raw"
    ||!ts.isNoSubstitutionTemplateLiteral(expr.template))return fail("direct String.raw no-substitution tag required");
  // Be conservative even for unrelated references/shadows in nested scopes.
  const intrinsic=expr.tag.expression;
  let otherString=false,otherSymbolBinding=false;
  const visit=(node:ts.Node):void=>{
    if(ts.isIdentifier(node)&&node.text==="String"&&node!==intrinsic)otherString=true;
    if(node!==declaration&&(ts.isVariableDeclaration(node)||ts.isParameter(node)||ts.isBindingElement(node)
      ||ts.isFunctionDeclaration(node)||ts.isFunctionExpression(node)||ts.isClassDeclaration(node)||ts.isClassExpression(node)
      ||ts.isEnumDeclaration(node)||ts.isInterfaceDeclaration(node)||ts.isTypeAliasDeclaration(node)||ts.isImportSpecifier(node)
      ||ts.isImportClause(node)||ts.isNamespaceImport(node)||ts.isTypeParameterDeclaration(node)||ts.isImportEqualsDeclaration(node))
      &&bindingContains(node.name,symbol))otherSymbolBinding=true;
    if(ts.isModuleDeclaration(node)&&ts.isIdentifier(node.name)&&node.name.text===symbol)otherSymbolBinding=true;
    ts.forEachChild(node,visit);
  };visit(source);
  if(otherString||otherSymbolBinding)return fail("other String reference or ambiguous symbol binding");
  const template=expr.template,start=template.getStart(source),end=template.end,rawTemplate=text.slice(start+1,end-1);
  if(text[start]!=="`"||text[end-1]!=="`"||!rawTemplate||bytes(rawTemplate)>MAX_RAW_BYTES
    ||(typeof template.rawText==="string"&&template.rawText!==rawTemplate))return fail("raw template byte bounds or lexical mismatch");
  const expressionStart=expr.getStart(source),expressionEnd=expr.end;
  return {assumption:CONDITIONAL_RAW_TEMPLATE_ASSUMPTION,metadata:{file,gitBlob:gitBlob(input),sourceSha256:sha(input),sourceBytes:input.byteLength,symbol,
    expressionStart,expressionEnd,expressionSha256:sha(text.slice(expressionStart,expressionEnd)),rawBytes:bytes(rawTemplate),rawSha256:sha(rawTemplate)},rawTemplate};
}

/** Match the numbered-root SQL as exact raw-authored bytes, allowing only a
 * complete leading blank/comment-line prefix. Reject all tail/inside changes,
 * SQL prefixes and noncanonical encodings; never trim or parse-normalize SQL
 * to obtain a pair. The static table parser only adds metadata evidence. */
export function proveConditionalNumberedRootPair(proof:ConditionalRawTemplateSourceProof,numberedFile:string,input:Uint8Array):ConditionalRawTemplatePairMetadata {
  if(!NUMBERED.test(numberedFile)||proof.assumption!==CONDITIONAL_RAW_TEMPLATE_ASSUMPTION
    ||sha(proof.rawTemplate)!==proof.metadata.rawSha256||bytes(proof.rawTemplate)!==proof.metadata.rawBytes)return fail("explicit numbered pair/source identity");
  const text=exactText(input),value=proof.rawTemplate;
  if(!text.endsWith(value))return fail("complete exact raw-authored body differs");
  const prefix=text.slice(0,text.length-value.length);
  if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085\u2028\u2029]/u.test(prefix)
    ||!/^(?:(?:[ \t]*--[^\r\n]*|[ \t]*)\n)*$/u.test(prefix))return fail("prefix is not complete blank/comment lines");
  // Do not expose a lower-level parser diagnostic: its implementation may
  // report source snippets on malformed input.
  const parsed=(()=>{
    try {return {tables:parseCreateTables(value,"postgres"),drift:comparePostgresDefinitions(text,value)};}
    catch {return fail("static declaration parser rejected");}
  })(),{tables,drift}=parsed;
  if(drift.externalTableCount!==tables.size||drift.workerTableCount!==tables.size||drift.externalOnlyTables.length
    ||drift.workerOnlyTables.length||drift.columnDrift.length)return fail("static parsed declaration mismatch");
  const shape=[...tables].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([name,table])=>({name,
    columns:[...table.columns].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([name,column])=>({name,definition:column.definition,primaryKey:column.primaryKey})),
    primaryKey:table.primaryKey}));
  return {source:proof.metadata,numbered:{file:numberedFile,gitBlob:gitBlob(input),sha256:sha(input),bytes:input.byteLength,
    leadingCommentOnlyPrefixBytes:bytes(prefix),prefixSha256:sha(prefix),kind:"numbered-root"},createTableCount:tables.size,
    createTableNamesSha256:sha([...tables.keys()].sort().join("\n")),parsedDefinitionMetadataSha256:sha(JSON.stringify(shape)),
    parsedColumnCount:shape.reduce((n,t)=>n+t.columns.length,0),parsedPrimaryKeyColumnCount:shape.reduce((n,t)=>n+t.primaryKey.length,0),exactPairStaticTableDefinitionDrift:0};
}

/** Exact fixture admission, not a discovery or installation API. Equal raw
 * bytes at another valid numbered filename are not an admitted pair. */
export function assertConditionalRawTemplatePairIdentity(actual:ConditionalRawTemplatePairMetadata,expected:ConditionalRawTemplatePairMetadata):void {
  if(!isDeepStrictEqual(actual,expected))fail("explicit reviewed pair metadata differs");
}
