# Enterprise WeChat migration candidate

This source candidate is not installed or ready for production deployment. The
new HTTP routes and database migration have not been assembled into the running
application. The candidate Admin page depends on those new endpoints, so a
successful frontend build alone does not establish that the page works.

## Source-only tests

With the repository's locked Worker and Admin dependencies installed, run:

```sh
cd workers-ts
node node_modules/vitest/vitest.mjs run --config migration-test/vitest.config.ts --maxWorkers=1
```

The isolated configuration replaces the admin authority, permission, menu lock
and dependency injection adapters with test doubles. Its Node component host is
not a browser; the IndexedDB test skips if the host does not provide IndexedDB.
These tests do not establish production authentication, PostgreSQL permissions,
transaction or lock behavior, external provider behavior, or deployment
readiness. The pinned-source CI run for commit `975c7ddb` reported 599 passed
and one skipped in this dedicated suite. After the CLI input snapshot
correction, its five local targeted tests and standalone CLI type check also
passed. The full backend type check has not passed locally: the real dependency
graph exhausted the available Node heap. A separate existing CI partition audit
also hit its child-process timeout; neither result is waived. The legacy PHP
unit jobs are blocked before execution by the existing environment rule for PR
refs, which remains in place.

The Admin page distinguishes unloaded, loading, failed and successful reads for
the summary, ordinary catalog, welcome list and contact-action ledger. Counts
and empty results appear only after a successful current request. Failures stay
visible and can be retried; filter, route and session changes clear prior read
states, and late responses cannot repopulate them. Browser checks of the actual
Vue page use synthetic HTTP responses for missing endpoints, forbidden access,
network failure and successful empty results on desktop and mobile. They do not
establish that the uninstalled production endpoints or tenant authority work.

The Uni live dependency audit now preserves stdout and stderr as raw bytes
from the same npm process before parsing or evaluating the report. On CI it
writes a unique directory under `RUNNER_TEMP` containing those streams and
metadata with the process status, signal/error, runtime details, byte counts
and SHA-256 hashes, plus the package and lockfile hashes. The workflow uploads
only these three files even when a later gate fails. Missing metadata denotes
an interrupted write; `complete` describes capture completeness, not valid
audit JSON or a passing dependency gate. The original audit arguments, timeout,
output limit, advisory rules and baseline are unchanged. Synthetic subprocess
tests check preservation and rejection; their reports do not establish the
current registry or CI audit result.

The welcome form normalizer follows `app/Request.php::filterArrayValues` when
skipping `filter_str` for `menu_path`, `api_url`, `unique_auth`, `description`,
`custom_form`, `product_detail_diy`, `member` and `product_category_diy` at any
nested level. An exempt key preserves its entire copied subtree; ordinary
siblings and array elements still use the required server filter. Regression
tests use a filter that changes strings, and reject accessors and cycles even
inside exempt subtrees. This does not implement the earlier ThinkPHP filter
stage or connect the byte, PCRE and URL helpers to a complete production
`filter_str` policy. Non-exempt
boolean coercion, arbitrary numbers and numeric object key ordering also remain
outside the candidate's established compatibility.

Finite fractional numbers inside a filter-exempt subtree are preserved by the
input snapshot, including nested arrays. Ordinary fields retain the existing
integer restriction; non-finite values and unsafe integers are rejected even
inside an exempt subtree. This fixes a rejected `description: 1.5` attachment
value without calling the string filter on that subtree. It does not recover
numeric source text lost by JSON parsing or establish the target PHP
`serialize_precision`, arbitrary-number or JSON byte equivalence.

The Admin editor preserves JSON strings for type/sort and string, array or
associative-object member inputs in the prepared request. It leaves filtering
and numeric/member conversion to the server. Historical null content and
attachments still require an explicit replacement before editing. The tests
exercise the parsed form through the real client request and candidate
normalizer with an explicit filter; they do not establish the production PHP
configuration or all coercion behavior.

After confirming a recovered receipt, its detail read obtains a fresh context,
checks the same session, account and enterprise, and discovers pending local
and server reservations before requesting the row under the new scope. It does
not replay the write. A replacement session cannot confirm or display the old
receipt; its durable pending reference remains available for authenticated
recovery. These client checks do not replace the production authorization and
transaction boundaries described above.

## PCRE2 byte engine candidate

The candidate now includes a static PCRE2 10.49 Wasm module, its small C ABI,
an explicit-limit TypeScript adapter, a PHP pattern delimiter/modifier parser,
and sequential global replacement with the literal empty string. It does not
use JavaScript regular expressions to emulate PCRE. Patterns and subjects stay
as bytes, including NUL; native compile, invalid UTF and resource-limit errors
propagate separately from no match. A compiled pattern must be disposed by its
owner. Global replacement copies a subject into Wasm once per pattern.

The parser requires a caller-declared PHP 8.0–8.5/C-locale profile. This profile
has not been observed on the target deployment. Parser and replacement calls
require explicit byte limits and take owned snapshots before processing. These helpers do not implement
`sys_config` loading/cache/default behavior, PHP scalar coercion or URL
semantics, warnings or `filter_str` error adaptation. Some special non-monotonic
`\K` match spans are rejected. Repeated native UTF validation has not been
optimized or measured against PHP. The engine is not connected to a production
HTTP route or production filter policy. The additional preg capture below
compares 59 bounded pattern/replacement cases; it does not establish general
equivalence between PCRE versions or the target application profile.

The checked module is built without JIT and has only a cryptographic
`random_get` host import. It uses a 2 MiB initial/64 MiB maximum linear memory;
these bounds do not prove application memory or CPU budgets. The pinned input
archives, reproducible build command and retained upstream notices are described
in `workers-ts/vendor/pcre2/README.md`. No toolchain download is needed to run
the checked module. On this workspace, wrap each validation command once with
`bash /home/cina/cinagroup/tools/validate-serial.sh`:

```sh
cd workers-ts
node node_modules/typescript/bin/tsc -p tsconfig.pcre2-node.json --noEmit
node node_modules/typescript/bin/tsc -p tsconfig.pcre2.json --noEmit
node node_modules/vitest/vitest.mjs run --config vitest.pcre2-runtime.config.ts --maxWorkers=1
```

These narrow type configurations inherit the original strict compiler settings
and use the actual Node and Workers API declarations respectively. They do not
replace either complete backend type configuration. The separate runtime
fixture tests the static module in workerd with no database or production
bindings; it does not establish application authentication or transaction safety.

The portable suite also runs the shared BaseDao single-table SQL-generation
regression. The DAO's write builders receive an explicitly typed PostgreSQL
table boundary while its public concrete insert/select types remain intact.
Wrong field/value compile assertions accompany scoped CRUD and guarded-decrement
checks. This does not change the original typecheck roots or heap limit and
does not by itself prove that their memory exhaustion is resolved.

An independent CI job also diagnoses both complete source sets with the pinned
TypeScript 7.0.2 native compiler. It installs the tool into the runner's temporary
directory, verifies package integrity/version and binary hashes, and runs one
checker at a time with a 6 GiB Go memory target. The original locked TypeScript
5.9 JavaScript API and all existing acceptance jobs remain in place.

The candidate derives configs from each original config and verifies identical
root-file sets and unchanged options outside the explicit path projection.
It resolves each original explicit ambient type to its real file and verifies
that the candidate uses exactly those files. It removes the unsupported `baseUrl`
through explicit absolute path mappings and supplies a repository rootDir for
cross-package source imports. These are candidate compatibility adjustments,
not proof that all module resolution or diagnostics match the old compiler.
The native runner refuses local execution; local tests cover only synthetic
config fixtures and the existing bounded Node/Workers compatibility domains.
A native diagnostic success does not clear the original full-type OOM or any
production release gate. See the [official release notes](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)
for the distinct compiler/API and checker behavior.

The same isolated CI job records four sequential resolution observations: each
original 5.9 configuration and its native candidate, using `--listFilesOnly`
with `--traceResolution`. This mode does not check types. Each process has a
120-second deadline and monitored 96 MiB output threshold, separate complete
stdout/stderr files and hashes, and
recorded exit status. Incomplete output or unrecognized trace structure cannot
be treated as matching resolution. The comparison includes importing files,
module names, resolution conditions, targets, package identities, explicit
ambient requests and full file lists; compiler library differences are reported
separately. These observations remain diagnostic evidence and leave the original
complete typecheck gates in place.

The first 64 MiB observation rejected the native unit trace at 73,073,072 bytes;
that capture remains incomplete evidence. Subsequent observations stream lines
through bounded UTF-8/hash validation, cap line/file/edge counts and index cache
lookups. Four sequential output budgets plus 256 MiB for reports must fit the
runner's free disk before execution; individual reports are capped at 64 MiB.
The revised output threshold does not change either compiler's heap or checker
settings and does not retrospectively accept a rejected capture.

The initial complete 5.9 captures also omit the current mode for some cached
lookups where two previously observed modes remain possible. Those observations
are rejected rather than selecting a mode. Ambient-module events that omit an
importer are recorded separately. There is no accepted complete cross-compiler
resolution comparison yet, and matching unresolved results do not mean that all
imports resolve. A trace difference can reflect different logging or caching
behavior as well as a resolution change; each requires review.
Type-reference `primary` flags remain part of the observations, even when the
resolved file is identical. The traces do not expose every `originalPath`
identity field, so they cannot establish complete type-reference metadata
equivalence.

A separate two-root fixture confirms that keeping named ambient requests in a
same-directory sibling config preserves TypeScript 5's `primary`, package ID and
symlink `originalPath` observations. Relocating the config and replacing those
names with absolute files does not preserve all of that metadata. This sibling
config lifecycle is not implemented by the current CI candidate. The native
trace also omits package IDs for some primary `@types` resolutions in that small
fixture; missing trace fields are not evidence of matching compiler identities.
Neither this fixture nor its `listFilesOnly` runs establishes full-source
typecheck or cross-compiler equivalence.

An existing catch-all `paths` mapping retains exactly its original targets.
Adding a `baseUrl` target after that mapping would resolve imports that the
original compiler leaves unresolved. The projection adds a catch-all only when
the original config has none; more specific patterns retain their own targets.
Synthetic fixtures exercise this boundary and deliberately include a semantic
type error to distinguish resolution-only observations from a typecheck.

## PHP filter rule bytes

Standalone helpers now implement non-strict Base64 decoding and the fixed
`preg_split('/\r\n|\r|\n/', ...)` rule split using bounded byte snapshots.
They ignore Base64 padding/invalid bytes in the non-strict mode, preserve binary
data and empty rules, and give CRLF priority over CR or LF. Caller-supplied byte
and rule limits are explicit application constraints, not native PHP semantics.
The split result owns its byte arrays; freezing the outer list does not freeze
the contents of each array.

The checked-in synthetic oracle captures an actual isolated PHP 8.3.36 CLI run
for 274 Base64 cases and 264 direct split cases. Every captured decoded value
and rule list is compared with TypeScript, including the composed decode/split
path. The source archive, binary, harness, inputs, exact stdout and C-locale
64-bit runtime profile are recorded under `workers-ts/migration-test/oracle/`.
CI replays these captured expectations and does not build or run PHP. The
capture's PCRE 10.42 only evaluates the fixed newline expression; it does not
validate the PCRE2 10.49 engine above. The separate preg capture described below
adds actual pattern/replacement comparisons.

This is not the observed production PHP profile or an exhaustive compatibility
proof. The protected application's `filter_str` decodes and splits before
testing the original config value for PHP truthiness. These helpers do not
provide that truthiness/coercion/error behavior, resolve `sys_config` defaults
or cache, implement URL handling, or establish transaction/config authority.
They remain disconnected from production HTTP policies. The oracle never
bootstraps the protected PHP application. The build and capture procedure, plus
its exact limits, are documented in the oracle README.

## String-byte filter composition

`PhpPregFunctions` preserves the distinction between PHP preg success and
false/null outcomes: a type-2 condition continues after a pattern error and
stops on the first match, while sequential replacement stops on failure.
Unexpected host failures, invalid server profiles and application limits throw.
The empty-match retry now permits a consumed prefix reset by `\K`; native PHP
returns `a` for `/(?:|a\Kb)/` over `ab`, where the earlier candidate rejected
the span. Non-monotonic spans remain rejected.

`PhpUrl` implements the fixed PHP 8.3/C default validator followed by parsing
on bounded bytes. It preserves the PHP scheme/host/user/port/path/query/fragment
behavior, including integer port zero, without using a WHATWG URL parser. It
does not expose arbitrary independent `parse_url` component flags. Adapted
upstream source pins, PHP License 3.01 and author notices are retained under
`workers-ts/vendor/php-compat/`.

`PhpFilterString` composes decoding, splitting, preg operations and URL behavior
for an explicitly resolved **string-byte config and integer mode**. It tests
the original encoded config for PHP string truthiness after decoding/splitting,
retains type-2 error/short-circuit behavior, and distinguishes a non-URL null
replacement from URL concatenation with null. The URL branch constructs
`scheme://host` without port/userinfo and removes every literal occurrence from
the original string, as the PHP source does. It records missing-host and preg
diagnostics plus warning severity classes; actual warning handlers, var_dump
output and exception presentation remain outside this byte API.

Three new synthetic native captures provide 59 preg, 114 validator/parser and
93 composed-filter cases. Every result is compared with TypeScript, including
the composed bytes/null/block outcomes and warning severity classes. The
fixtures retain the exact PHP stdout, inputs, harnesses, binary/source pins and
profile; CI replays JSON expectations. They use PHP 8.3.36 with PCRE 10.42;
the candidate uses PCRE2 10.49, so this is a finite comparison, not general
engine-version equivalence. No protected application is loaded.

Production integration still requires the real `sys_config` storage decoder,
defaults, cache and selection behavior; PHP scalar/numeric coercion and JSON
boundary behavior; the observed runtime/locale; and application error handling.
The byte API does not yet implement `TrustedCompatibilityFilter.compile` over
the raw DAO `ConfigValue` objects, establish configuration authority, or wire
the production routes. Physical transaction/all-writer/database acceptance and
the original complete CI gates remain required before merging/deployment.

## Offline catalog preparation

The preparation tool renders a SQL candidate and a plan; it does not connect to
a database or execute SQL. The checked-in Source122 fixture must have SHA-256
`a3e91cff1ab3ac8f3ac049653322022b3558bca9d2e9e24d989e1709b57c3028`.
The following is an example only. Database, role names and OIDs are illustrative
and must not be used as evidence about any target environment:

```sh
cd workers-ts
mkdir migration-test-output
node node_modules/tsx/dist/cli.mjs scripts/prepare-welcome-catalog-release.ts \
  --source migration-test/fixture/0195_work_callback_other_source122.sql \
  --database welcome_fixture --database-oid 111 \
  --login welcome_login --login-oid 112 \
  --installer welcome_installer --installer-oid 113 \
  --owner welcome_writer \
  --sql-out migration-test-output/candidate.sql \
  --plan-out migration-test-output/plan.json
```

All ten options are required. Output files are created exclusively and must not
already exist. An error can leave a partial output file; inspect it and clean it
up separately. The plan records prerequisites as `UNVERIFIED`, with
`applied: false` and `verifiedAgainstDatabase: false`.

Before installation, establish the actual target database, login, installer,
role OIDs and privileges; verify the exact installed Source122 catalog and
migration prerequisites; and complete native PostgreSQL, all-writer, locking,
rollback and recovery validation. Also complete route wiring, tenant and
permission checks, and the remaining PHP compatibility work. Generated SQL and
mock tests are preparation artifacts, not evidence that those steps have passed.

The same CLI can prepare a restricted rollback candidate after the actual
installation record provides the writer role OID. Supply the same target
binding and the recorded role OID; do not predict it or use the template OID.
The following variables must come from the reviewed installation record. They
are unverified inputs to this offline tool, not proof of target identity:

```sh
node node_modules/tsx/dist/cli.mjs scripts/prepare-welcome-catalog-release.ts rollback \
  --source migration-test/fixture/0195_work_callback_other_source122.sql \
  --database "$welcome_database" --database-oid "$welcome_database_oid" \
  --login "$welcome_login" --login-oid "$welcome_login_oid" \
  --installer "$welcome_installer" --installer-oid "$welcome_installer_oid" \
  --owner "$welcome_writer" --writer-oid "$welcome_writer_oid_from_installation_record" \
  --sql-out migration-test-output/rollback.sql \
  --plan-out migration-test-output/rollback-plan.json
```

This mode uses the existing rollback renderer and preserves its exact catalog,
role and empty-evidence checks. Nonempty receipts, reservations, capabilities,
action versions and other protected evidence make rollback refuse data loss.
Existing contact actions can populate version rows during installation, so even
an installation with no later application writes may refuse this rollback.
Generating SQL does not establish that rollback is possible on the target;
backup, all-writer coordination and native installation/recovery acceptance
remain necessary. The plan is marked uninstalled and unverified. Neither mode
connects to a database or executes SQL.
