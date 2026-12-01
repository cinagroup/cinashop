# Isolated migration candidate tests

This directory contains the C233 source-only unit and mock tests re-based to the
current checkout, plus pinned SQL text fixtures. Frontend tests are in
`view/admin-ts/migration-test`. The import manifest records original file
hashes and exact changes. The Source122 admission test uses the local fixture
and checks its SHA-256. Tests added after the import have separate provenance.

After installing the repository's locked Worker and Admin dependencies, run
from `workers-ts`:

```sh
node node_modules/vitest/vitest.mjs run --config migration-test/vitest.config.ts --maxWorkers=1
```

The custom aliases are confined to this config; they replace the admin authority,
permission, menu lock and DI adapters with test doubles. They must not be used
as production aliases or as evidence of actual authentication, physical
transactions, PostgreSQL/ACL/catalog behavior, provider behavior, or deployment
readiness. Component tests use a custom Node client-render host, not a browser.
The IndexedDB native test explicitly skips in a Node host without IndexedDB;
use a real isolated browser harness to assess the native browser boundary.
Prior C233 test counts are historical and do not describe this imported suite.

The `base-dao-write-boundary` wrapper runs the shared single-table regression
from `test/` through Drizzle's PostgreSQL proxy SQL builder. It checks scoped
CRUD parameters, the decrement guard and returned-row behavior without opening
a database. Its companion compile-only contract retains concrete insert,
update and selected-column types, including rejected wrong values/columns.
The Node type config includes both. These checks do not establish that the
complete application's type graph fits its existing CI memory limit.
