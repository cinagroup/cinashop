"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

// This records one already-completed spawn; it never invokes npm or interprets its JSON.
function saveAuditEvidence(result, { env = process.env, cwd, node = process.execPath } = {}) {
  if (env.CI !== "true") return null;
  const root = env.RUNNER_TEMP;
  if (typeof root !== "string" || !path.isAbsolute(root)) throw new Error("D3 audit evidence requires an absolute RUNNER_TEMP");
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("D3 audit evidence RUNNER_TEMP must be a directory, not a symlink");
  if (typeof cwd !== "string" || !path.isAbsolute(cwd)) throw new Error("D3 audit evidence requires an absolute cwd");
  const stdout = result.stdout == null ? Buffer.alloc(0) : result.stdout;
  const stderr = result.stderr == null ? Buffer.alloc(0) : result.stderr;
  if (!Buffer.isBuffer(stdout) || !Buffer.isBuffer(stderr)) throw new Error("D3 audit evidence requires Buffer output");
  const fileHash = (name) => sha256(fs.readFileSync(path.join(cwd, name)));
  const metadata = {
    version: 1,
    observedAt: new Date().toISOString(),
    cwd,
    node,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    status: result.status ?? null,
    signal: result.signal ?? null,
    error: result.error ? {
      name: String(result.error.name || "Error"),
      code: result.error.code == null ? null : String(result.error.code),
      message: String(result.error.message || ""),
    } : null,
    complete: !result.error && result.signal == null && (result.status === 0 || result.status === 1) && result.stdout != null && result.stderr != null,
    stdout: { available: result.stdout != null, bytes: stdout.length, sha256: sha256(stdout) },
    stderr: { available: result.stderr != null, bytes: stderr.length, sha256: sha256(stderr) },
    packageJsonSha256: fileHash("package.json"),
    packageLockSha256: fileHash("package-lock.json"),
  };
  const dir = fs.mkdtempSync(path.join(root, "cinashop-d3-audit-"));
  fs.chmodSync(dir, 0o700);
  const writeExclusive = (name, contents) => {
    const fd = fs.openSync(path.join(dir, name), fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o600);
    try { fs.writeFileSync(fd, contents); } finally { fs.closeSync(fd); }
  };
  writeExclusive("audit.stdout.bin", stdout);
  writeExclusive("audit.stderr.bin", stderr);
  // Metadata is written last; its absence denotes an interrupted evidence write.
  writeExclusive("audit.metadata.json", `${JSON.stringify(metadata, null, 2)}\n`);
  return dir;
}

module.exports = { saveAuditEvidence };
