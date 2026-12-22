import { createHash, createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createGenericKeyCanary } from './gitleaks-canary-value.mjs';

const REPOSITORY = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const VERSION = '8.29.0';
const REVIEWED_COMMIT = 'd715da71abf6ce6f3dba6f2ee1b57e143744ebe3';
const ORIGINAL_COUNT = 276;
const ORIGINAL_IGNORE_SHA256 = '748d24df34557a5a66f244c6fc2dcebecc79d309254b6001f702ba7ecf11f531';
const RECHARGE_COMMIT = '353ec0ed03a860eafbc850e9983da505a7ade748';
const RECHARGE_FINGERPRINTS = Object.freeze([
  `${RECHARGE_COMMIT}:workers-ts/test/recharge-refund-account-approval-native.test.ts:private-key:13`,
  `${RECHARGE_COMMIT}:workers-ts/test/recharge-refund-ledger.test.ts:generic-api-key:10`,
  `${RECHARGE_COMMIT}:workers-ts/test/recharge-refund-ledger.test.ts:generic-api-key:26`,
  `${RECHARGE_COMMIT}:workers-ts/test/recharge-refund-contract.test.ts:generic-api-key:10`,
]);
const RECHARGE_SOURCE_DIGESTS = Object.freeze({
  'workers-ts/test/recharge-refund-account-approval-native.test.ts': '8c2ca5c7aef752e4c6fe050eef02344282fc4aa0f8d36dae346559bc218c8fd4',
  'workers-ts/test/recharge-refund-ledger.test.ts': '115635255dcb2ad0fb22eae6b76f96c173be6246153d530f90baae12f02fe8e7',
  'workers-ts/test/recharge-refund-contract.test.ts': 'f58efb496d228ef9a5f48ca50aefc57a0df7d1aea249cf4a14c235c0ce733764',
});
const PRIOR_REVIEWED_COUNT = ORIGINAL_COUNT + RECHARGE_FINGERPRINTS.length;
const PRIOR_REVIEWED_IGNORE_SHA256 = '1f6204fa08c92058b8a8f3e9b99dfbcb90c4537da28de17fc782e3f8a4c988bb';
const MIGRATION_COMMIT = '975c7ddb5ded3b23cc51c1dd423948afe4e675b0';
const MIGRATION_ADDRESSES = Object.freeze([
  ['workers-ts/migration-test/test/welcome-bound-http.test.ts', 9],
  ['workers-ts/migration-test/test/contact-action-decision-contract.test.ts', 5],
  ['workers-ts/migration-test/test/contact-action-decision-gateway.test.ts', 13],
  ['workers-ts/migration-test/test/contact-action-intent-protocol.test.ts', 5],
  ['workers-ts/migration-test/test/welcome-client-filter-order.test.ts', 7],
  ['workers-ts/migration-test/test/contact-action-http-client.test.ts', 43],
  ['workers-ts/migration-test/test/welcome-crud-http.test.ts', 16],
  ['workers-ts/migration-test/test/welcome-crud-http.test.ts', 25],
  ['workers-ts/migration-test/test/welcome-client-protocol.test.ts', 4],
]);
const MIGRATION_FINGERPRINTS = MIGRATION_ADDRESSES.map(([file, line]) => `${MIGRATION_COMMIT}:${file}:generic-api-key:${line}`);
const MIGRATION_SOURCE_DIGESTS = Object.freeze({
  'workers-ts/migration-test/test/welcome-bound-http.test.ts': '31d92220f526d1f1f96398770a3a4002f7bcbc9ced2e705789dbba8a44263aa7',
  'workers-ts/migration-test/test/contact-action-decision-contract.test.ts': 'bdf70637c66e588165d80f58399e82d8e2f96405c531b53e1196f1840d4f1b4f',
  'workers-ts/migration-test/test/contact-action-decision-gateway.test.ts': '92acddecb3bd19bb8cd075a09ac3feea858c45696d68affba9c93d4cda89c4f3',
  'workers-ts/migration-test/test/contact-action-intent-protocol.test.ts': '4f60eda72849a8a5aef408ba8d8ab4a8e81f0a4eaa41cf81a0f47369629e749d',
  'workers-ts/migration-test/test/welcome-client-filter-order.test.ts': '2466ced7106cf8b1711454157b1016fe633996ba501765d7063a815587e296f4',
  'workers-ts/migration-test/test/contact-action-http-client.test.ts': 'a128f0b63492a053127bea5977b8653895bb6d840e2c4ae912988fdd3d89f5c4',
  'workers-ts/migration-test/test/welcome-crud-http.test.ts': 'ec7316b9c98817c945ead569d08b4492de52f6995c30cc308f6101d9cd0eaf0a',
  'workers-ts/migration-test/test/welcome-client-protocol.test.ts': '5b7654d6ebc920e7b5607369e943e5e729ad7c55283d8fb31e8f17d92caafb7c',
});
const MIGRATION_REVIEWED_COUNT = PRIOR_REVIEWED_COUNT + MIGRATION_FINGERPRINTS.length;
const MIGRATION_IGNORE_SHA256 = '62a303cb1c0d62493bbfcb0e15ffce512641486676c2a2828dbb25483e95163f';
const QR_COMMIT = '52059d22760e1f7ecde58720c152182ab5b6f41a';
const QR_TEST_PATH = 'workers-ts/test/seckill-qr-scan-delivery.test.ts';
const QR_TEST_LINE = 17;
const QR_TEST_SHA256 = '8d1b34ecb2e13bf6b6499823c1b5ab048cb193f003aedea098d5e14cef409ed8';
const QR_FINGERPRINT = `${QR_COMMIT}:${QR_TEST_PATH}:generic-api-key:${QR_TEST_LINE}`;
const QR_REVIEWED_COUNT = MIGRATION_REVIEWED_COUNT + 1;
const QR_REVIEWED_IGNORE_SHA256 = '01706ae43571e35065355a876ea48c34e20cc20db6f37d3216408c40a200aec7';
const INTEGRAL_COUPON_TEST_COMMIT = '5a740e08f1d694cecf1e7983bacd61d05ba1b1ea';
const INTEGRAL_COUPON_TEST_PATH = 'workers-ts/hosted-test/admin-integral-coupon-definition-read-compatibility-pg16.spec.ts';
const INTEGRAL_COUPON_TEST_LINE = 28;
const INTEGRAL_COUPON_TEST_SHA256 = '8327e6ed465ff23bdf24b677d843486937b08d8340c38c9032da389dc8163418';
const INTEGRAL_COUPON_TEST_FINGERPRINT = `${INTEGRAL_COUPON_TEST_COMMIT}:${INTEGRAL_COUPON_TEST_PATH}:generic-api-key:${INTEGRAL_COUPON_TEST_LINE}`;
const COUPON_COUNT = QR_REVIEWED_COUNT + 1;
const COUPON_IGNORE_SHA256 = 'f9a72e3b45549a0378bdd4642863c8a9593512542e0a8035daa1d032939d9972';
// Full immutable Git blobs reviewed in the December release. No rule or path is exempt.
const DECEMBER_SOURCES = [
  {
    commit: '168043153bd6f8a11c2ccda4b988e800ef929e0f',
    file: 'docs/php-ts-reaudit-20261220.json', lines: [31, 32, 33, 34, 35],
    digest: '346b635cafbe8941db74b5cc7272f69f4b66ab97a697847e1b9e44bb5c0a57c5',
  },
  {
    commit: '45d05c3625326cf0e036222ba0b047186e9e3c08',
    file: 'workers-ts/test/admin-recharge-orders-frontend.test.ts', lines: [134],
    digest: '479bd53f5b28062d5e0a2186f8195c0144edb56207816393e3e0d4bcdbb3c0d5',
  },
  {
    commit: '4e599caadaf5143a9fa8f490230aafa3d0c581ea',
    file: 'workers-ts/audit/legacy-route-backlog-20261214.json', lines: [5, 6, 11, 12, 13],
    digest: 'ad2cf4573427184b443582707dced6a57b7558dfb4815ed17cf6fae7b8dd5950',
  },
  {
    commit: '73ee77f38e559157bce8f94ac8cf3578de8c6d32',
    file: 'workers-ts/test/legacy-api-continuation-ledger.test.ts', lines: [689],
    digest: '4b6eb5fe57d9f1cfa07b987b1875153e12b22a8fd7914aa13d725203693108ae',
  },
  {
    commit: '7f526b6fc5741c5fc2e27a6332889ea600dd59e5',
    file: 'workers-ts/test/oss-bucket-list.test.ts', lines: [5],
    digest: 'c119d987fc40d2c9f68a63726409400bbe1cdcb1a81c6ef3099537ef87ef3cdd',
  },
  {
    commit: '7f526b6fc5741c5fc2e27a6332889ea600dd59e5',
    file: 'workers-ts/test/qiniu-bucket-list.test.ts', lines: [24],
    digest: '8b82780e4422568dd759b40f4027da11f36755ec4c7b95296e73c707721c7a6e',
  },
  {
    commit: 'a54bdc01338f170b1ccbdcc6aef1d21b3cce7512',
    file: 'workers-ts/test/legacy-switch-h5-contract.test.ts', lines: [23],
    digest: '857e5b17195a5869e57c060b0f298f125401d2b415ca9c5249c7f4f2686e091e',
  },
  {
    commit: 'e82583b0f1f6ad6fb6d5f5ff10d7e9f7e1f79f2b',
    file: 'workers-ts/audit/legacy-api-continuation-20261211.json', lines: [1072, 1073, 1076],
    digest: '9e332d1a5b54289c3a4c54bd406416ca522d2a068a07a3452bc0ace8d66a7def',
  },
  {
    commit: 'f0634e4d7efdd2a8dff2fb4458253933989b54fa',
    file: 'workers-ts/test/admin-storage-inventory-http.test.ts', lines: [16, 17, 18],
    digest: '3cd765c5157ea89baf9cec3801d4f7b06cc454339297003607fd6d00884e6504',
  },
];
const DECEMBER_FINGERPRINTS = DECEMBER_SOURCES.flatMap(({ commit, file, lines }) =>
  lines.map(line => `${commit}:${file}:generic-api-key:${line}`));
const REVIEWED_COUNT = COUPON_COUNT + DECEMBER_FINGERPRINTS.length;
const REVIEWED_IGNORE_SHA256 = '85460c45232cd4a467ed4f58086289151976adf5c3fcd1af53c3acd76bc62225';
const FROZEN_PATH = 'workers-ts/audit/wechat-app-author-source-binding-20261028.json';
const CANARIES = [
  { rule: 'generic-api-key', field: 'api_key' },
  { rule: 'jwt', field: 'access_token' },
  { rule: 'private-key', field: 'private_key' },
];

class CanaryFailure extends Error {}
function requireCondition(condition, message) {
  if (!condition) throw new CanaryFailure(message);
}

// Never relay scanner output or report fields: even an unexpected scanner
// failure must not put generated authentication material into CI logs.
function execute(binary, args, options) {
  const result = spawnSync(binary, args, { ...options, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 60_000 });
  requireCondition(!result.error && result.signal === null, 'A canary subprocess failed or exceeded its deadline');
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  requireCondition(args.length === 2 && args[0] === '--binary' && args[1],
    'Usage: node workers-ts/scripts/verify-gitleaks-reviewed-findings.mjs --binary /absolute/path/to/gitleaks');
  requireCondition(isAbsolute(args[1]), 'An explicit absolute Gitleaks binary path is required');
  const binary = await realpath(args[1]);
  const ignore = await readFile(join(REPOSITORY, '.gitleaksignore'));
  requireCondition(createHash('sha256').update(ignore).digest('hex') === REVIEWED_IGNORE_SHA256,
    'The reviewed fingerprint set changed; review its evidence and update this canary deliberately');
  const fingerprints = ignore.toString('utf8').trimEnd().split('\n');
  requireCondition(fingerprints.length === REVIEWED_COUNT && new Set(fingerprints).size === REVIEWED_COUNT,
    'The reviewed fingerprint count or uniqueness changed');
  const original = fingerprints.slice(0, ORIGINAL_COUNT);
  requireCondition(createHash('sha256').update(original.join('\n') + '\n').digest('hex') === ORIGINAL_IGNORE_SHA256,
    'The original 276 reviewed fingerprints must remain byte-identical');
  for (const fingerprint of original) {
    requireCondition(new RegExp(`^${REVIEWED_COMMIT}:[^:\\r\\n]+:(generic-api-key|jwt|private-key):[1-9][0-9]*$`).test(fingerprint),
      'Only reviewed immutable commit:path:rule:line fingerprints are accepted');
  }
  requireCondition(createHash('sha256').update(fingerprints.slice(0, PRIOR_REVIEWED_COUNT).join('\n') + '\n').digest('hex') === PRIOR_REVIEWED_IGNORE_SHA256,
    'The previous 280 reviewed fingerprints must remain byte-identical');
  requireCondition(JSON.stringify(fingerprints.slice(ORIGINAL_COUNT, PRIOR_REVIEWED_COUNT)) === JSON.stringify(RECHARGE_FINGERPRINTS),
    'The four separately reviewed recharge fingerprints must follow the original set');
  requireCondition(JSON.stringify(fingerprints.slice(PRIOR_REVIEWED_COUNT, MIGRATION_REVIEWED_COUNT)) === JSON.stringify(MIGRATION_FINGERPRINTS),
    'Only the nine separately reviewed migration test fingerprints may follow the prior set');
  const throughMigration = fingerprints.slice(0, MIGRATION_REVIEWED_COUNT).join('\n') + '\n';
  requireCondition(createHash('sha256').update(throughMigration).digest('hex') === MIGRATION_IGNORE_SHA256,
    'The previous 289 reviewed fingerprints must remain byte-identical');
  requireCondition(fingerprints[MIGRATION_REVIEWED_COUNT] === QR_FINGERPRINT,
    'Only the separately reviewed QR callback test fingerprint may follow the migration set');
  const throughQr = fingerprints.slice(0, QR_REVIEWED_COUNT).join('\n') + '\n';
  requireCondition(createHash('sha256').update(throughQr).digest('hex') === QR_REVIEWED_IGNORE_SHA256,
    'The previous 290 reviewed fingerprints must remain byte-identical');
  requireCondition(fingerprints[QR_REVIEWED_COUNT] === INTEGRAL_COUPON_TEST_FINGERPRINT,
    'Only the separately reviewed password fixture fingerprint may follow the QR callback entry');

  const throughCoupon = fingerprints.slice(0, COUPON_COUNT).join('\n') + '\n';
  requireCondition(createHash('sha256').update(throughCoupon).digest('hex') === COUPON_IGNORE_SHA256,
    'The previous 291 reviewed fingerprints must remain byte-identical');
  requireCondition(JSON.stringify(fingerprints.slice(COUPON_COUNT)) === JSON.stringify(DECEMBER_FINGERPRINTS),
    'Only the reviewed historical digest and fixture addresses may follow the coupon entry');

  const temporary = await mkdtemp(join(tmpdir(), 'cinashop-gitleaks-canary-'));
  const ownedTemporary = await realpath(temporary);
  requireCondition(ownedTemporary !== await realpath(REPOSITORY), 'The canary must not target the working repository');
  try {
    // Isolate Git from caller-provided worktree/index/config overrides. All Git
    // mutations below run only inside the newly owned temporary repository.
    const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
    environment.GIT_CONFIG_NOSYSTEM = '1';
    environment.GIT_CONFIG_GLOBAL = join(ownedTemporary, 'empty-gitconfig');
    await writeFile(environment.GIT_CONFIG_GLOBAL, '');
    const options = { cwd: ownedTemporary, env: environment };
    // The full-history CI checkout supplies these immutable source objects.
    // Capture their bytes privately and compare digests; never relay contents.
    for (const [file, digest] of Object.entries(RECHARGE_SOURCE_DIGESTS)) {
      const source = execute('git', ['-c', 'core.hooksPath=/dev/null', 'show', `${RECHARGE_COMMIT}:${file}`],
        { cwd: REPOSITORY, env: environment });
      requireCondition(source.status === 0 && createHash('sha256').update(source.stdout).digest('hex') === digest,
        'A separately reviewed recharge source object differs or is unavailable');
    }
    for (const [file, digest] of Object.entries(MIGRATION_SOURCE_DIGESTS)) {
      const source = execute('git', ['-c', 'core.hooksPath=/dev/null', 'show', `${MIGRATION_COMMIT}:${file}`],
        { cwd: REPOSITORY, env: environment });
      requireCondition(source.status === 0 && createHash('sha256').update(source.stdout).digest('hex') === digest,
        'A separately reviewed migration test source object differs or is unavailable');
    }
    const qrSource = execute('git', ['-c', 'core.hooksPath=/dev/null', 'show', `${QR_COMMIT}:${QR_TEST_PATH}`],
      { cwd: REPOSITORY, env: environment });
    requireCondition(qrSource.status === 0 && createHash('sha256').update(qrSource.stdout).digest('hex') === QR_TEST_SHA256,
      'The reviewed QR callback test source object differs or is unavailable');
    const passwordFixtureSource = execute('git', ['-c', 'core.hooksPath=/dev/null', 'show',
      `${INTEGRAL_COUPON_TEST_COMMIT}:${INTEGRAL_COUPON_TEST_PATH}`], { cwd: REPOSITORY, env: environment });
    requireCondition(passwordFixtureSource.status === 0
      && createHash('sha256').update(passwordFixtureSource.stdout).digest('hex') === INTEGRAL_COUPON_TEST_SHA256,
    'The reviewed password fixture source object differs or is unavailable');
    for (const { commit, file, digest } of DECEMBER_SOURCES) {
      const source = execute('git', ['-c', 'core.hooksPath=/dev/null', 'show', `${commit}:${file}`],
        { cwd: REPOSITORY, env: environment });
      requireCondition(source.status === 0 && createHash('sha256').update(source.stdout).digest('hex') === digest,
        'Reviewed December source bytes differ or are unavailable');
    }
    const version = execute(binary, ['version'], options);
    requireCondition(version.status === 0 && version.stdout.trim() === VERSION, 'The canary requires checksum-pinned Gitleaks 8.29.0');
    const git = (command) => {
      const result = execute('git', ['-c', 'core.hooksPath=/dev/null', ...command], options);
      requireCondition(result.status === 0, 'Temporary canary Git setup failed');
    };
    git(['init', '--quiet', '--initial-branch=canary', '.']);
    await copyFile(join(REPOSITORY, '.gitleaks.toml'), join(ownedTemporary, '.gitleaks.toml'));
    await copyFile(join(REPOSITORY, '.gitleaksignore'), join(ownedTemporary, '.gitleaksignore'));
    await mkdir(dirname(join(ownedTemporary, FROZEN_PATH)), { recursive: true });

    // All values are newly generated for this disposable repository. Nothing
    // is a hard-coded credential, and no canary value is sent to a provider.
    const apiKey = createGenericKeyCanary();
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({ iss: 'gitleaks-canary.invalid', iat: now, exp: now + 3600, jti: randomUUID() })).toString('base64url');
    const unsigned = `${header}.${payload}`;
    const jwt = `${unsigned}.${createHmac('sha256', randomBytes(32)).update(unsigned).digest('base64url')}`;
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const source = `${JSON.stringify({ api_key: apiKey, access_token: jwt, private_key: privateKey }, null, 2)}\n`;
    const lines = source.split('\n');
    const expectedCanaries = CANARIES.map(({ rule, field }) => {
      const line = lines.findIndex(value => value.startsWith(`  "${field}": `)) + 1;
      requireCondition(line > 0, 'A generated canary field has no unambiguous source line');
      return { file: FROZEN_PATH, rule, line };
    });
    await writeFile(join(ownedTemporary, FROZEN_PATH), source);
    // Exercise the exact newly reviewed file/line addresses in a NEW commit.
    // A historical fingerprint must never suppress fresh authentication data.
    const approval = 'workers-ts/test/recharge-refund-account-approval-native.test.ts';
    const ledger = 'workers-ts/test/recharge-refund-ledger.test.ts';
    const contract = 'workers-ts/test/recharge-refund-contract.test.ts';
    const additions = [
      { file: approval, entries: [{ rule: 'private-key', line: 13, text: `const privateKey = \`${privateKey}\`;` }] },
      { file: ledger, entries: [
        { rule: 'generic-api-key', line: 10, text: `const request_key = '${createGenericKeyCanary()}';` },
        { rule: 'generic-api-key', line: 26, text: `const other_request_key = '${createGenericKeyCanary()}';` },
      ] },
      { file: contract, entries: [{ rule: 'generic-api-key', line: 10, text: `const key = '${createGenericKeyCanary()}';` }] },
      { file: QR_TEST_PATH, entries: [{ rule: 'generic-api-key', line: QR_TEST_LINE,
        text: `const address = { replayKey: '${createGenericKeyCanary()}' };` }] },
      { file: INTEGRAL_COUPON_TEST_PATH, entries: [{ rule: 'generic-api-key', line: INTEGRAL_COUPON_TEST_LINE,
        text: `const password = '${createGenericKeyCanary()}';` }] },
    ];
    for (const { file, lines } of DECEMBER_SOURCES) {
      additions.push({ file, entries: lines.map(line => ({
        rule: 'generic-api-key', line, text: `const api_key = '${createGenericKeyCanary()}';`,
      })) });
    }
    for (const [file, line] of MIGRATION_ADDRESSES) {
      let addition = additions.find(item => item.file === file);
      if (!addition) { addition = { file, entries: [] }; additions.push(addition); }
      addition.entries.push({ rule: 'generic-api-key', line, text: `const request_key = '${createGenericKeyCanary()}';` });
    }
    for (const { file, entries } of additions) {
      const body = Array(Math.max(...entries.map(entry => entry.line))).fill('');
      for (const { rule, line, text } of entries) { body[line - 1] = text; expectedCanaries.push({ file, rule, line }); }
      await mkdir(dirname(join(ownedTemporary, file)), { recursive: true });
      await writeFile(join(ownedTemporary, file), body.join('\n') + '\n');
    }
    git(['add', '--', '.gitleaks.toml', '.gitleaksignore', FROZEN_PATH, ...additions.map(row => row.file)]);
    git(['-c', 'user.name=Gitleaks canary', '-c', 'user.email=gitleaks-canary@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Disposable generated scanner canaries']);

    const reportPath = join(ownedTemporary, 'canary-report.json');
    const scan = execute(binary, ['git', '--redact=100', '--no-banner',
      '--config', join(ownedTemporary, '.gitleaks.toml'),
      '--gitleaks-ignore-path', join(ownedTemporary, '.gitleaksignore'),
      '--report-format', 'json', '--report-path', reportPath], options);
    requireCondition(scan.status === 1, 'The real scanner did not return its findings exit code for new canaries');
    let findings;
    try { findings = JSON.parse(await readFile(reportPath, 'utf8')); }
    catch { throw new CanaryFailure('The real scanner did not produce a readable JSON report'); }
    requireCondition(Array.isArray(findings), 'The real scanner report is not a findings array');
    for (const { file, rule, line } of expectedCanaries) {
      const matches = findings.filter(finding => finding.File === file
        && finding.RuleID === rule && finding.StartLine === line);
      requireCondition(matches.length > 0, `Historical fingerprints suppressed or failed to detect the generated ${rule} canary at ${file}:${line}`);
      requireCondition(matches.every(finding => typeof finding.Fingerprint === 'string'
        && !fingerprints.includes(finding.Fingerprint)), 'A new canary unexpectedly reused a historical fingerprint');
    }
    console.log(`Gitleaks ${VERSION}: all ${expectedCanaries.length} generated canaries detected at the reviewed test addresses; ${REVIEWED_COUNT} exact historical fingerprints retained.`);
  } finally {
    // This path is created by this invocation, never supplied by the caller.
    await rm(ownedTemporary, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error instanceof CanaryFailure ? error.message : 'Reviewed-finding canary failed; scanner output and generated values were withheld.');
  process.exitCode = 1;
});
