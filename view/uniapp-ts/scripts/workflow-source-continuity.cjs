'use strict';

// Historical Uni assertions only. Read the complete live workflow, reverse
// the separately pinned release increment and three already reviewed TS-only
// increments, then let the unchanged five-edit legacy-input proof run. This
// neither executes nor changes the actual gates.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectWalletLabelColorsCiBudgetHistoricalInput } = require('../../../workers-ts/test/helpers/walletLabelColorsCiBudgetHistoricalInput.cjs');
const WORKFLOW_FILE = '.github/workflows/workers-runtime-linux.yml';
const root = resolve(__dirname, '../../..');
const sha = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw Error('Uni workflow continuity: ' + message); };
const image = source => ({ bytes: Buffer.byteLength(source), sha256: sha(source),
  gitBlobSha1: createHash('sha1').update('blob ' + Buffer.byteLength(source) + '\0').update(source).digest('hex') });
const freeze = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
const PINS = freeze({
  operations: {
    file: 'workers-ts/test/fixtures/purchased-label-operations-continuity-20261110.json',
    bytes: 37217, sha256: '60144df5fb7fe5d781e24ba935060434d23efce30c24d06841b85f16c40271de',
    schema: 'purchased-label-operations-continuity/v1', count: 6,
    predecessorCommit: '2e63c407db8b66baae76efbcb111f325417d1ad9',
    current: { bytes: 21550, sha256: '94f08a84a76181eb0f0229f0f82d1f731b9c39ebbe09b5ceebb4ae3741d6cac6', gitBlobSha1: 'c928028113d6f075c50baa87ccc8d25e1aac0a39' },
    predecessor: { bytes: 21512, sha256: 'cd1d81bab3cb25272b3eca15dedb979527ecbeabb382bc9c17a7da156fa14cfa', gitBlobSha1: '552bed24653cb1ea22716fc7ddf5ab9545c830d5' },
  },
  provider: {
    file: 'workers-ts/test/fixtures/provider-transport-source-continuity-20261109.json',
    bytes: 46704, sha256: 'be895c2c4a72e33c120aadd7da13fb71eae93b9ff6ff37e495ee6b8fcf81d1b1',
    schema: 'provider-transport-source-continuity/v1', count: 30, kind: 'validation-workflow',
    predecessorCommit: '353ec0ed03a860eafbc850e9983da505a7ade748',
    current: { bytes: 21512, sha256: 'cd1d81bab3cb25272b3eca15dedb979527ecbeabb382bc9c17a7da156fa14cfa', gitBlobSha1: '552bed24653cb1ea22716fc7ddf5ab9545c830d5' },
    predecessor: { bytes: 21344, sha256: 'a46eeed08813737bb08db126c7cb15a6d348be4bef114e799f8dc877da8d7dab', gitBlobSha1: '9cde8f6322ea33aa867886bd7c6d850128e2c348' },
  },
  refund: {
    file: 'workers-ts/test/fixtures/recharge-refund-notice-consumer-source-continuity-20261109.json',
    bytes: 655361, sha256: 'dc74c4abd38298c3feed1afa7a1578d57e2f753360115538e5716e4f68257532',
    schema: 'recharge-refund-source-continuity/v10', count: 47, kind: 'feature-source',
    predecessorCommit: '78240b7801a617ed5b1c1e444860228c066311b8',
    current: { bytes: 21344, sha256: 'a46eeed08813737bb08db126c7cb15a6d348be4bef114e799f8dc877da8d7dab', gitBlobSha1: '9cde8f6322ea33aa867886bd7c6d850128e2c348' },
    predecessor: { bytes: 20868, sha256: '2dd8f68b57e6566fc19b02a7b8614f45501f5498c080f34a3f7b799f953f2c79', gitBlobSha1: '32617fef592a8625adb355274e1a2ec1ae19b911' },
  },
});

// This proof is separate from the three historical pins: it projects the
// complete reviewed release workflow back to the exact operations image.
const RELEASE_PIN = freeze({
  file: 'view/uniapp-ts/scripts/enterprise-wechat-workflow-continuity-20261201.json',
  bytes: 6031, sha256: '03045217d890a51754e97a56baaa2c10b06444fab8535850bc6ec14eed492abb',
  schema: 'enterprise-wechat-workflow-continuity/v1', count: 6,
  current: { bytes: 24961, sha256: 'c91e65fda6d8ce4857e3c19a1963424f8c4841c2c42b06292bb39b3f7a930d67', gitBlobSha1: '2c8dfa8ad5517190d0b69b79fc988f6b65deebe7' },
});

// A distinct, byte-pinned increment projects the PCRE2 CI additions back to
// the reviewed release image; it does not replace that image or its proof.
const PCRE_PIN = freeze({
  file: 'view/uniapp-ts/scripts/enterprise-wechat-pcre2-workflow-continuity-20261201.json',
  bytes: 1419, sha256: 'e8eaab67a9d4a3f937b555e72b07cecda505aa6d3c72f7a052fcefc20f66001b',
  schema: 'enterprise-wechat-pcre2-workflow-continuity/v1', count: 2,
  current: { bytes: 25462, sha256: '33fe76307eb734133ca3c4bc669b855e0af492b767b1ca6417c5fd3ffbde6dbc', gitBlobSha1: '9381320abcb000df1018b3f0d3de149ec6f8bcd5' },
});

// This independent increment projects the native diagnostic job back to the
// exact PCRE-reviewed image. It does not change or authorize the older gates.
const NATIVE_PIN = freeze({
  file: 'view/uniapp-ts/scripts/enterprise-wechat-native-workflow-continuity-20261201.json',
  bytes: 3640, sha256: 'b3003fc434a995f179c5a4dd52701c59d259c49f71783ea728569d6d29ea75a7',
  schema: 'enterprise-wechat-native-workflow-continuity/v1', count: 1,
  current: {"bytes": 27788,"sha256": "4e27a1597458f2a5c2e8cc9711e903197deac879d184578ffefd841f809bf7a5","gitBlobSha1": "76af2d418140399094b21a919c9d68ca2797dc45"},
});

// This independently pinned increment retains the raw Uni audit evidence. It
// reverses only that artifact step and does not modify any historical proof.
const AUDIT_PIN = freeze({
  file: 'view/uniapp-ts/scripts/enterprise-wechat-audit-evidence-workflow-continuity-20261201.json',
  bytes: 1247, sha256: 'e95b8394e33b44af15271acae372aa275a7310864aaa0b9caed99641e085a5b2',
  schema: 'enterprise-wechat-audit-evidence-workflow-continuity/v1', count: 1,
  current: { bytes: 28288, sha256: '65ef8337f9868973255da6c0beedd7610aa6a2baef8927d693c67db48a381360', gitBlobSha1: '4a92f2798d189a3297870aadfdc9a9ad81a95335' },
});
function decodeAuditWorkflowProof(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== AUDIT_PIN.bytes || sha(bytes) !== AUDIT_PIN.sha256)
    fail('complete audit evidence proof bytes differ');
  const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  if (proof.schema !== AUDIT_PIN.schema || proof.file !== WORKFLOW_FILE
    || JSON.stringify(proof.current) !== JSON.stringify(AUDIT_PIN.current)
    || JSON.stringify(proof.predecessor) !== JSON.stringify(NATIVE_PIN.current)
    || !Array.isArray(proof.inverseEdits) || proof.inverseEdits.length !== AUDIT_PIN.count)
    fail('complete audit evidence proof scope differs');
  return freeze(proof);
}
const auditProof = decodeAuditWorkflowProof(readFileSync(resolve(root, AUDIT_PIN.file)));
function projectAuditWorkflowToNative(file, source) {
  if (file !== WORKFLOW_FILE) return source;
  if (typeof source !== 'string' || JSON.stringify(image(source)) !== JSON.stringify(AUDIT_PIN.current))
    fail('current workflow source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) || [];
  let boundary = 0;
  for (const edit of auditProof.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary
      || !Array.isArray(edit.after) || !Array.isArray(edit.before)
      || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
      || !edit.after.length && !edit.before.length || edit.start + edit.after.length > lines.length
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      fail('exact audit evidence inverse source differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...auditProof.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  source = lines.join('');
  if (JSON.stringify(image(source)) !== JSON.stringify(NATIVE_PIN.current)) fail('complete audit evidence predecessor differs');
  return source;
}

function decodeNativeWorkflowProof(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== NATIVE_PIN.bytes || sha(bytes) !== NATIVE_PIN.sha256)
    fail('complete native proof bytes differ');
  const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  if (proof.schema !== NATIVE_PIN.schema || proof.file !== WORKFLOW_FILE
    || JSON.stringify(proof.current) !== JSON.stringify(NATIVE_PIN.current)
    || JSON.stringify(proof.predecessor) !== JSON.stringify(PCRE_PIN.current)
    || !Array.isArray(proof.inverseEdits) || proof.inverseEdits.length !== NATIVE_PIN.count)
    fail('complete native proof scope differs');
  return freeze(proof);
}
const nativeProof = decodeNativeWorkflowProof(readFileSync(resolve(root, NATIVE_PIN.file)));
function projectNativeWorkflowToPcre(file, source) {
  if (file !== WORKFLOW_FILE) return source;
  if (typeof source !== 'string' || JSON.stringify(image(source)) !== JSON.stringify(NATIVE_PIN.current))
    fail('current workflow source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) || [];
  let boundary = 0;
  for (const edit of nativeProof.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary
      || !Array.isArray(edit.after) || !Array.isArray(edit.before)
      || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
      || !edit.after.length && !edit.before.length || edit.start + edit.after.length > lines.length
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      fail('exact native inverse source differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...nativeProof.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  source = lines.join('');
  if (JSON.stringify(image(source)) !== JSON.stringify(PCRE_PIN.current)) fail('complete native predecessor differs');
  return source;
}

function decodePcreWorkflowProof(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== PCRE_PIN.bytes || sha(bytes) !== PCRE_PIN.sha256)
    fail('complete PCRE proof bytes differ');
  const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  if (proof.schema !== PCRE_PIN.schema || proof.file !== WORKFLOW_FILE
    || JSON.stringify(proof.current) !== JSON.stringify(PCRE_PIN.current)
    || JSON.stringify(proof.predecessor) !== JSON.stringify(RELEASE_PIN.current)
    || !Array.isArray(proof.inverseEdits) || proof.inverseEdits.length !== PCRE_PIN.count)
    fail('complete PCRE proof scope differs');
  return freeze(proof);
}
const pcreProof = decodePcreWorkflowProof(readFileSync(resolve(root, PCRE_PIN.file)));
function projectPcreWorkflowToRelease(file, source) {
  if (file !== WORKFLOW_FILE) return source;
  if (typeof source !== 'string' || JSON.stringify(image(source)) !== JSON.stringify(PCRE_PIN.current))
    fail('current workflow source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) || [];
  let boundary = 0;
  for (const edit of pcreProof.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary
      || !Array.isArray(edit.after) || !Array.isArray(edit.before)
      || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
      || !edit.after.length && !edit.before.length || edit.start + edit.after.length > lines.length
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      fail('exact PCRE inverse source differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...pcreProof.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  source = lines.join('');
  if (JSON.stringify(image(source)) !== JSON.stringify(RELEASE_PIN.current)) fail('complete PCRE predecessor differs');
  return source;
}

function decodeReleaseWorkflowProof(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== RELEASE_PIN.bytes || sha(bytes) !== RELEASE_PIN.sha256)
    fail('complete release proof bytes differ');
  const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  if (proof.schema !== RELEASE_PIN.schema || proof.file !== WORKFLOW_FILE
    || JSON.stringify(proof.current) !== JSON.stringify(RELEASE_PIN.current)
    || JSON.stringify(proof.predecessor) !== JSON.stringify(PINS.operations.current)
    || !Array.isArray(proof.inverseEdits) || proof.inverseEdits.length !== RELEASE_PIN.count)
    fail('complete release proof scope differs');
  return freeze(proof);
}

const releaseProof = decodeReleaseWorkflowProof(readFileSync(resolve(root, RELEASE_PIN.file)));

function projectReleaseWorkflowToOperations(file, source) {
  if (file !== WORKFLOW_FILE) return source;
  if (typeof source !== 'string' || JSON.stringify(image(source)) !== JSON.stringify(RELEASE_PIN.current))
    fail('current workflow source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) || [];
  let boundary = 0;
  for (const edit of releaseProof.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary
      || !Array.isArray(edit.after) || !Array.isArray(edit.before)
      || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
      || !edit.after.length && !edit.before.length || edit.start + edit.after.length > lines.length
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      fail('exact release inverse source differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...releaseProof.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  source = lines.join('');
  if (JSON.stringify(image(source)) !== JSON.stringify(PINS.operations.current)) fail('complete release predecessor differs');
  return source;
}

function decodeWorkflowContinuityProof(kind, bytes) {
  if (typeof kind !== 'string' || !Object.hasOwn(PINS, kind)) fail('proof scope differs');
  const pin = PINS[kind];
  if (!Buffer.isBuffer(bytes) || bytes.length !== pin.bytes || sha(bytes) !== pin.sha256) fail('complete proof bytes differ');
  const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  if (proof.schema !== pin.schema || proof.predecessorCommit !== pin.predecessorCommit
    || !Array.isArray(proof.sources) || proof.sources.length !== pin.count
    || new Set(proof.sources.map(row => row.file)).size !== pin.count) fail('complete proof scope differs');
  const rows = proof.sources.filter(row => row.file === WORKFLOW_FILE);
  if (rows.length !== 1) fail('workflow proof scope differs');
  const row = rows[0];
  if (row.kind !== pin.kind || JSON.stringify(row.current) !== JSON.stringify(pin.current)
    || JSON.stringify(row.predecessor) !== JSON.stringify(pin.predecessor)
    || row.origin.commit !== pin.predecessorCommit || row.origin.path !== WORKFLOW_FILE
    || row.origin.gitBlobSha1 !== pin.predecessor.gitBlobSha1 || !row.inverseEdits.length) fail('fixed workflow origin differs');
  return freeze(proof);
}

const proofs = Object.fromEntries(Object.entries(PINS).map(([kind, pin]) =>
  [kind, decodeWorkflowContinuityProof(kind, readFileSync(resolve(root, pin.file)))]));
const rows = ['operations', 'provider', 'refund'].map(kind => proofs[kind].sources.find(row => row.file === WORKFLOW_FILE));
for (let i = 1; i < rows.length; i++) {
  if (JSON.stringify(rows[i-1].predecessor) !== JSON.stringify(rows[i].current)) fail('complete intermediate image differs');
}

function projectD287WorkflowToLegacyCandidate(file, source) {
  if (file !== WORKFLOW_FILE) return source;
  source = projectAuditWorkflowToNative(file, source);
  source = projectNativeWorkflowToPcre(file, source);
  source = projectPcreWorkflowToRelease(file, source);
  source = projectReleaseWorkflowToOperations(file, source);
  for (const row of rows) {
    if (JSON.stringify(image(source)) !== JSON.stringify(row.current)) fail('complete current image differs');
    const lines = source.match(/[^\n]*\n|[^\n]+$/g) || [];
    let boundary = 0;
    for (const edit of row.inverseEdits) {
      if (!Number.isSafeInteger(edit.start) || edit.start < boundary || !Array.isArray(edit.after) || !Array.isArray(edit.before)
        || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
        || !edit.after.length && !edit.before.length || edit.start + edit.after.length > lines.length
        || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
        fail('exact inverse source differs');
      if (Object.hasOwn(edit, 'anchorStart') && (!Number.isSafeInteger(edit.anchorStart) || edit.anchorStart < 0
        || !Array.isArray(edit.anchor) || edit.anchorStart + edit.anchor.length > lines.length
        || JSON.stringify(lines.slice(edit.anchorStart, edit.anchorStart + edit.anchor.length)) !== JSON.stringify(edit.anchor)))
        fail('exact source anchor differs');
      boundary = edit.start + edit.after.length;
    }
    for (const edit of [...row.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
    source = lines.join('');
    if (JSON.stringify(image(source)) !== JSON.stringify(row.predecessor)) fail('complete predecessor differs');
  }
  return source;
}

// Actual current source must match the complete D288 image before any older proof.
function projectCurrentWorkflowToLegacyCandidate(file, source) {
  if (file !== WORKFLOW_FILE) return source;
  let prior;
  try { prior = projectWalletLabelColorsCiBudgetHistoricalInput(file, source); }
  catch { fail('current workflow source differs'); }
  return projectD287WorkflowToLegacyCandidate(file, prior);
}

module.exports = { WORKFLOW_FILE, PINS, RELEASE_PIN, PCRE_PIN, NATIVE_PIN, AUDIT_PIN, decodeAuditWorkflowProof, projectAuditWorkflowToNative, decodeNativeWorkflowProof, projectNativeWorkflowToPcre, decodePcreWorkflowProof, projectPcreWorkflowToRelease, decodeReleaseWorkflowProof,
  projectReleaseWorkflowToOperations, decodeWorkflowContinuityProof, projectD287WorkflowToLegacyCandidate, projectCurrentWorkflowToLegacyCandidate };
