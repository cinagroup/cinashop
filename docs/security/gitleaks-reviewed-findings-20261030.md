# Exact historical Gitleaks findings reviewed on 2026-10-30

The [repository secret scan from run 41068214196](https://github.com/cinagroup/cinashop/actions/runs/41068214196/job/124105140878) scanned 866 commits with Gitleaks 8.29.0 and reported 277 findings. The redacted log was checked against the full Git bytes at each reported commit and line. Every finding belongs to immutable commit `d715da71abf6ce6f3dba6f2ee1b57e143744ebe3`.

`.gitleaksignore` records only the scanner's exact `commit:path:rule:line` fingerprints. There are **276 unique fingerprints for 277 findings**: the two reviewed source digests on `exception-page-runtime.test.cjs:47` share one fingerprint. It contains no file, directory or rule pattern. Neither PHP installation data nor frozen source/proof JSON was rewritten.

Gitleaks documents `.gitleaksignore` as ignoring a specific reported fingerprint. This mechanism is experimental, so the workflow keeps version 8.29.0 and its existing Linux x64 archive checksum pinned. See the [official versioned documentation](https://github.com/gitleaks/gitleaks/blob/v8.29.0/README.md#gitleaksignore).

## Reviewed evidence

| Rule | Findings | Exact evidence and classification |
| --- | ---: | --- |
| `generic-api-key` | 256 | JSON scalar values consisting of exactly 64 lowercase hexadecimal characters: 89 in `frozen_predecessor_evidence`, 167 in `observed_unchanged`. The keys identify frozen evidence or source paths. These are recorded SHA256 digests, not credential values. Each reported line and containing JSON object was checked. |
| `generic-api-key` | 2 | `view/admin-ts/scripts/exception-page-runtime.test.cjs:47`: expected SHA256 values for `utils/auth.ts` and `stores/auth.ts`, consumed by source-integrity assertions. Both occupy the same immutable line/fingerprint. |
| `generic-api-key` | 1 | `workers-ts/src/services/customer-work/CustomerCashierCapabilities.ts:103`: explanatory comment only, without a credential assignment. |
| `generic-api-key` | 1 | `view/admin-ts/scripts/wechat-base-runtime.test.cjs:96`: a controlled replacement literal in a local UI/HTTP fixture, subsequently asserted against the captured save body. No provider is called. |
| `generic-api-key` | 1 | `view/uniapp-ts/scripts/native-wechat-auth-runtime.test.cjs:89`: UUID-shaped mock login key supplied by `loginHost.override` in a synthetic `need_phone` response and submitted back to the local fake login handler. |
| `private-key` | 2 | `workers-ts/audit/wechat-app-author-source-binding-20261028.json:671–672`: frozen before/after source containing `.replace` regular expressions that remove PEM boundary markers. They contain parsing code, not private-key material. |
| `private-key` | 2 | `workers-ts/audit/wechat-base-author-source-binding-20261027.json:699–700`: frozen before/after test environment with an invalid PEM placeholder whose body is the literal word `local`. It cannot be parsed as an RSA private key. |
| `jwt` | 12 | Copies of the same token from PHP installation SQL `eb_out_interface.return_example`, a documented API return example. Eleven copies are nested in `PHP_sources` entries for `public/install/crmeb.sql`; the twelfth is inside the frozen `fixed_PHP_manifest`. Its expiry is 2022-06-23 03:24:33 UTC. The SQL table column order and quoted VALUES fields were parsed to establish the exact `return_example` field. |

The twelve JWT findings occur in the bargain-records, PC-base, product-ensure, product-parameter, product-rule, product-unit, user-group, WeChat-menu, WeChat-base and WeChat-open author proof files, plus two copies in the WeChat-app author proof. Their exact commit, file, rule and line are listed in `.gitleaksignore`.

The JWT classification does **not** claim the token was never issued or used historically. It establishes its location as a frozen installation API example and its elapsed expiry. Current TS `OutApiService.authenticateToken` verifies the caller's token with the deployment signing key through `jose.jwtVerify` (including expiry), requires the `out` token type, loads the current active account, and checks the current credential digest. When Redis is configured it also requires the matching token bucket. It does not accept the installation example as an authentication source. `adminInterfaceInfo` exposes `return_example` only as interface documentation. Adjacent historical example credentials are not certified as safe by this review or by these fingerprints.

## Regression check and limits

The secret-scan job first runs `workers-ts/scripts/verify-gitleaks-reviewed-findings.mjs --binary <pinned-gitleaks-path>`. It creates an independent owned temporary Git repository, copies the current `.gitleaks.toml` and `.gitleaksignore`, and writes newly generated API-key, JWT and RSA private-key canaries into the same frozen JSON path used by historical findings. The real Gitleaks binary must detect all three corresponding rules at their respective generated field lines despite the historical fingerprints. Raw generated values and scanner output are never printed; only the owned temporary directory is removed.

The canary pins the reviewed ignore file's SHA256 (`748d24df34557a5a66f244c6fc2dcebecc79d309254b6001f702ba7ecf11f531`), its 276 unique entries and their immutable commit format. Changes require a deliberate evidence review and update. It does not replace the existing full-history scan, which remains unchanged and runs afterward. A canary pass is evidence for detection of these generated cases, not a claim that every possible secret format is detectable.

No entire snapshot, directory or rule is allowed by this change. A new commit at the same path does not reuse an old commit fingerprint. Future findings need their own investigation; this record does not authorize ignoring them.

## Four recharge-refund findings reviewed on 2026-11-10 UTC

The [scan at `6fe08e7a`](https://github.com/cinagroup/cinashop/actions/runs/42765769342/job/129661775637) scanned 921 commits and reported four additional findings, all introduced by the immutable commit `353ec0ed03a860eafbc850e9983da505a7ade748`. Static review classified each as `not_actionable` for the specific literal-as-credential claim. The three source blobs still match that commit byte for byte; the canary now checks their SHA256 digests from the actual Git objects before scanning.

| Exact finding location in `353ec0ed` | Rule | Static evidence |
| --- | --- | --- |
| `workers-ts/test/recharge-refund-account-approval-native.test.ts:13` | `private-key` | The PEM body is the literal `fixture-not-provider-key`, which cannot encode a DER private key. The value is constructed in the test's merchant registry. The production Worker enters through `src/index.ts`; production sources contain no occurrence of this fixture literal. |
| `workers-ts/test/recharge-refund-ledger.test.ts:10` | `generic-api-key` | A fixed v4 request UUID in a unit-test receipt. The complete receipt is signed using the test-local key; runtime reads scope the request identifier to the administrator and verify a separate record signature. |
| `workers-ts/test/recharge-refund-ledger.test.ts:26` | `generic-api-key` | A different v4 request UUID used to mutate a signed receipt in a negative case that must reject authentication. |
| `workers-ts/test/recharge-refund-contract.test.ts:10` | `generic-api-key` | A fixed idempotency UUID supplied to request-identity tests. `rechargeRefundIdentity` binds an independently supplied administrator id and the full request; the UUID is not an authentication key. |

This is a static classification of those four literals. It does not certify adjacent values, external reuse, production credentials or all secret formats. No applicable root or scoped `SECURITY.md` was returned; the boundary assessment uses the deployment entrypoint and the cited source paths, including `RechargeRefundRequest.ts:37–44` and `RechargeRefundLedger.ts:83–87,120–127`.

The original 276-line set retains SHA256 `748d24df34557a5a66f244c6fc2dcebecc79d309254b6001f702ba7ecf11f531`. Exactly four `commit:path:rule:line` fingerprints are appended; the 280-line file is pinned to `1f6204fa08c92058b8a8f3e9b99dfbcb90c4537da28de17fc782e3f8a4c988bb`. `.gitleaks.toml`, scanner version, workflow and existing full-history scan are unchanged.

The original three generated canaries remain. Four additional generated canaries occupy the newly reviewed paths at the exact reported line numbers, in a fresh owned temporary Git commit: a real generated RSA key at approval line 13, and new random API-key values at ledger lines 10/26 and contract line 10. The real scanner must detect all seven cases, and none may reuse a reviewed historical fingerprint. Temporary values and scanner output remain withheld and the owned directory is removed. These checks establish detection for these generated cases only.

## Nine migration test UUID findings reviewed on 2026-12-01

The following `generic-api-key` findings in commit `975c7ddb5ded3b23cc51c1dd423948afe4e675b0` are fixed, synthetic UUID-shaped request or idempotency keys in test fixtures. They are not API credentials. The review covers the immutable source bytes and exact lines below; it does not approve a path-wide exclusion or suppress findings in later commits.

| Test fixture under `workers-ts/migration-test/test/` | Reviewed lines |
| --- | --- |
| `welcome-bound-http.test.ts` | 9 |
| `contact-action-decision-contract.test.ts` | 5 |
| `contact-action-decision-gateway.test.ts` | 13 |
| `contact-action-intent-protocol.test.ts` | 5 |
| `welcome-client-filter-order.test.ts` | 7 |
| `contact-action-http-client.test.ts` | 43 |
| `welcome-crud-http.test.ts` | 16, 25 |
| `welcome-client-protocol.test.ts` | 4 |

The original 280 reviewed fingerprints remain byte-identical. The resulting 289-line `.gitleaksignore` has SHA-256 `62a303cb1c0d62493bbfcb0e15ffce512641486676c2a2828dbb25483e95163f`. The reviewed-findings verifier pins all eight source blobs and constructs a fresh temporary commit with a randomly generated API-key canary at each of the nine addresses, in addition to its existing seven canaries. It requires every canary to be detected and prevents a historical fingerprint from suppressing a new finding. Checksum-pinned Gitleaks 8.29.0 detected all 16 generated canaries locally. A bounded scan of the reviewed migration commit then reported no unignored findings. The full-history CI scan remains required.

## QR callback replay UUID reviewed on 2026-12-02

Gitleaks 8.29.0 reported one `generic-api-key` finding at line 17 of `workers-ts/test/seckill-qr-scan-delivery.test.ts` in commit `52059d22760e1f7ecde58720c152182ab5b6f41a`. The UUIDv4 supplies the replay identifier on a synthetic queue address. The mocked event and queue result both reuse that address, and the dispatch assertion compares the queued message to it. The current test generates its UUID with `crypto.randomUUID()`. [Original scan](https://github.com/cinagroup/cinashop/actions/runs/46937301651/job/143662167388)

The reviewed Git blob has SHA-256 `8d1b34ecb2e13bf6b6499823c1b5ab048cb193f003aedea098d5e14cef409ed8`. The verifier checks these bytes and the digest of the first 289 fingerprints. Appending the single reported fingerprint gives the 290-entry file SHA-256 `01706ae43571e35065355a876ea48c34e20cc20db6f37d3216408c40a200aec7`.

In a fresh temporary commit, checksum-pinned Gitleaks detected all 17 generated canaries, including a new random value under the same field on the same line of the QR test. A bounded scan of the original commit reproduced exactly one finding with the prior 289 entries and zero with the reviewed 290 entries.

## Test password fixture reviewed on 2026-12-11

Gitleaks 8.29.0 reported one `generic-api-key` finding at line 28 in commit `5a740e08f1d694cecf1e7983bacd61d05ba1b1ea`. The historical string was a synthetic password declared inside one Vitest callback. All three references resolve to the same declaration within that callback. The file uses mocks, and the source review found no production environment lookup or direct network call on the fixture references. Commit `7adbddeca3b4c44efeef6247061bd751782ba4cd` replaced the string with a generated value. [Original scan](https://github.com/cinagroup/cinashop/actions/runs/48735838653/job/149815932318) and [D324 scan](https://github.com/cinagroup/cinashop/actions/runs/48896142865/job/150375041510)

The verifier pins the original source blob to SHA-256 `8327e6ed465ff23bdf24b677d843486937b08d8340c38c9032da389dc8163418`. The prior 290 fingerprints remain byte-identical. Appending the single approved entry gives the 291-entry `.gitleaksignore` SHA-256 `f9a72e3b45549a0378bdd4642863c8a9593512542e0a8035daa1d032939d9972`.

The bounded scan of the historical commit found one match with the 290-entry registry and zero with the 291-entry registry. The pinned scanner detected all 18 generated canaries in a fresh temporary commit, including the new random password canary at the same file and line. The full-history CI scan remains required.

## December 21 migration review

The [December 20 release scan](https://github.com/cinagroup/cinashop/actions/runs/50758000725) and the local redacted full-history scan with Gitleaks 8.29.0 identified the same 21 additional locations. Each entry is restricted to the commit, file, rule and original line recorded in `.gitleaksignore`. The verifier checks all nine source blobs from Git.

| Commits | Matches | Review |
| --- | ---: | --- |
| `16804315`, `4e599caa`, `e82583b0` | 13 | Recomputed the SHA-256 values of the migration inputs, route sources and controller methods against their dated inputs. |
| `73ee77f3`, `a54bdc01` | 2 | Confirmed the ledger and H5 test digests against the clean local PHP baseline at `8ed2a5b1`. |
| `45d05c36` | 1 | Traced the fixed request identifier to the simulated browser prompt in the recharge order test. |
| `7f526b6f`, `f0634e4d` | 5 | Verified that the object storage test inputs and expected signature are deterministic fixtures used by mocked adapters. |

The first 291 entries retain their previous digest. The complete 312-entry registry has SHA-256 `85460c45232cd4a467ed4f58086289151976adf5c3fcd1af53c3acd76bc62225`. All 39 generated canaries were detected in an independent new commit, including all 21 added locations. The normal full-history scan remains enabled.
