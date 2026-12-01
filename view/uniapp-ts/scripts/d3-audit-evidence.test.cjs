"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { saveAuditEvidence } = require("./d3-audit-evidence.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "d3-evidence-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, "project");
  const temp = path.join(root, "runner");
  fs.mkdirSync(cwd); fs.mkdirSync(temp);
  fs.writeFileSync(path.join(cwd, "package.json"), '{"name":"fixture"}\n');
  fs.writeFileSync(path.join(cwd, "package-lock.json"), '{"lockfileVersion":3}\n');
  return { root, cwd, temp, options: { cwd, env: { CI: "true", RUNNER_TEMP: temp }, node: "/node" } };
}
const digest = (b) => createHash("sha256").update(b).digest("hex");
function readMeta(dir) { return JSON.parse(fs.readFileSync(path.join(dir, "audit.metadata.json"), "utf8")); }

test("preserves exact stdout and stderr including invalid JSON for exit 0 and 1", (t) => {
  const { options } = fixture(t);
  for (const status of [0, 1]) {
    const stdout = Buffer.from([0x7b, 0xff, 0x00]);
    const stderr = Buffer.from("warning\n");
    const dir = saveAuditEvidence({ stdout, stderr, status, signal: null }, options);
    const metadata = readMeta(dir);
    assert.deepEqual(fs.readFileSync(path.join(dir, "audit.stdout.bin")), stdout);
    assert.deepEqual(fs.readFileSync(path.join(dir, "audit.stderr.bin")), stderr);
    assert.equal(metadata.status, status); assert.equal(metadata.complete, true);
    assert.equal(metadata.nodeVersion, process.version);
    assert.equal(metadata.platform, process.platform);
    assert.equal(metadata.arch, process.arch);
    assert.equal(Number.isNaN(Date.parse(metadata.observedAt)), false);
    assert.deepEqual(metadata.stdout, { available: true, bytes: stdout.length, sha256: digest(stdout) });
    assert.equal(metadata.stderr.sha256, digest(stderr));
    assert.equal(metadata.packageJsonSha256, digest(fs.readFileSync(path.join(options.cwd, "package.json"))));
    assert.equal(metadata.packageLockSha256, digest(fs.readFileSync(path.join(options.cwd, "package-lock.json"))));
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
      for (const name of ["audit.stdout.bin", "audit.stderr.bin", "audit.metadata.json"]) assert.equal(fs.statSync(path.join(dir, name)).mode & 0o777, 0o600);
    }
  }
});

test("a failed stream write throws and never publishes complete metadata", (t) => {
  const { temp, options } = fixture(t);
  const originalOpen = fs.openSync;
  fs.openSync = (filename, ...args) => {
    if (String(filename).endsWith("audit.stderr.bin")) throw Object.assign(new Error("synthetic write denied"), { code: "EACCES" });
    return originalOpen(filename, ...args);
  };
  try {
    assert.throws(() => saveAuditEvidence({ stdout: Buffer.from("retained"), stderr: Buffer.from("warning"), status: 1, signal: null }, options), /synthetic write denied/);
  } finally { fs.openSync = originalOpen; }
  const [name] = fs.readdirSync(temp);
  assert.equal(typeof name, "string");
  const dir = path.join(temp, name);
  assert.equal(fs.readFileSync(path.join(dir, "audit.stdout.bin"), "utf8"), "retained");
  assert.equal(fs.existsSync(path.join(dir, "audit.metadata.json")), false);
});

test("records spawn, timeout, and output-limit failures as incomplete", (t) => {
  const { options } = fixture(t);
  for (const code of ["ENOENT", "ETIMEDOUT", "ENOBUFS"]) {
    const error = Object.assign(new Error("synthetic failure"), { code });
    const dir = saveAuditEvidence({ stdout: Buffer.from("partial"), stderr: null, status: null, signal: "SIGTERM", error }, options);
    const meta = readMeta(dir);
    assert.equal(meta.complete, false); assert.equal(meta.error.code, code);
    assert.equal(meta.signal, "SIGTERM"); assert.equal(meta.stdout.bytes, 7);
    assert.equal(meta.stderr.available, false); assert.equal(meta.stderr.bytes, 0);
  }
});

test("non-CI is a no-op; missing, non-directory, symlink or unwritable evidence targets fail closed", (t) => {
  const { root, cwd, temp, options } = fixture(t);
  const result = { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), status: 0, signal: null };
  assert.equal(saveAuditEvidence(result, { cwd, env: {} }), null);
  assert.deepEqual(fs.readdirSync(temp), []);
  assert.throws(() => saveAuditEvidence(result, { cwd, env: { CI: "true" } }));
  const ordinaryFile = path.join(root, "file"); fs.writeFileSync(ordinaryFile, "x");
  assert.throws(() => saveAuditEvidence(result, { cwd, env: { CI: "true", RUNNER_TEMP: ordinaryFile } }));
  if (process.platform !== "win32") {
    const link = path.join(root, "link"); fs.symlinkSync(temp, link);
    assert.throws(() => saveAuditEvidence(result, { cwd, env: { CI: "true", RUNNER_TEMP: link } }), /symlink/);
  }
  // A missing manifest is a deterministic write-precondition failure even when tests run as root.
  fs.unlinkSync(path.join(cwd, "package.json"));
  assert.throws(() => saveAuditEvidence(result, options));
});

test("exclusive evidence files never overwrite an existing file or follow a symlink", (t) => {
  const { temp, options } = fixture(t);
  const occupied = path.join(temp, "occupied"); fs.mkdirSync(occupied);
  const outside = path.join(temp, "outside"); fs.writeFileSync(outside, "sentinel");
  const target = path.join(occupied, "audit.stdout.bin");
  if (process.platform === "win32") fs.writeFileSync(target, "sentinel");
  else fs.symlinkSync(outside, target);
  const original = fs.mkdtempSync;
  fs.mkdtempSync = () => occupied;
  try {
    assert.throws(() => saveAuditEvidence({ stdout: Buffer.from("new"), stderr: Buffer.alloc(0), status: 0, signal: null }, options));
  } finally { fs.mkdtempSync = original; }
  assert.equal(fs.readFileSync(outside, "utf8"), "sentinel");
  assert.equal(fs.existsSync(path.join(occupied, "audit.metadata.json")), false);
});
