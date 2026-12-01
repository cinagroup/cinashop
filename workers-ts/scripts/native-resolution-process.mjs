import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, createReadStream, fstatSync, openSync, statSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

async function fileEvidence(path) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) { bytes += chunk.length; hash.update(chunk); }
  const actual = statSync(path).size;
  if (bytes !== actual) throw new Error('resolution probe output changed while hashing');
  return { path, bytes, sha256: hash.digest('hex') };
}

/** Capture one process only. Caller owns CI admission, probe selection and
 * interpretation; a zero exit here is not evidence of graph equivalence. */
export async function captureResolutionProcess({ command, args, cwd, env, stdoutPath, stderrPath,
  timeoutMs = 120000, maxOutputBytes = 67108864 }) {
  if (typeof command !== 'string' || !command || !Array.isArray(args) || args.some(x => typeof x !== 'string')
      || typeof cwd !== 'string' || !cwd || !env || typeof env !== 'object'
      || typeof stdoutPath !== 'string' || !stdoutPath || typeof stderrPath !== 'string' || !stderrPath
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1
      || !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1) throw new TypeError('invalid resolution process options');
  const capturedArgs = [...args];
  let outFd, errFd;
  try {
    outFd = openSync(stdoutPath, 'wx');
    errFd = openSync(stderrPath, 'wx');
  } catch (error) {
    if (outFd !== undefined) closeSync(outFd);
    if (errFd !== undefined) closeSync(errFd);
    throw error;
  }
  const started = performance.now();
  let status = null, signal = null, error = null, timedOut = false, outputLimitExceeded = false;
  let child, monitor, timeout, escalation;
  const size = () => fstatSync(outFd).size + fstatSync(errFd).size;
  try {
    await new Promise(resolve => {
      let settled = false;
      const finish = () => { if (!settled) { settled = true; resolve(); } };
      const stop = () => {
        if (!child || settled) return;
        try { child.kill('SIGTERM'); } catch { /* close/error remains authoritative */ }
        if (!escalation) escalation = setTimeout(() => {
          if (!settled) { try { child.kill('SIGKILL'); } catch { /* close/error remains authoritative */ } }
        }, 750);
      };
      try { child = spawn(command, capturedArgs, { cwd, env, shell: false, stdio: ['ignore', outFd, errFd] }); }
      catch (cause) { error = cause instanceof Error ? cause.message : String(cause); finish(); return; }
      child.once('error', cause => { error = cause.message; });
      child.once('close', (code, sig) => { status = code; signal = sig; finish(); });
      monitor = setInterval(() => {
        if (size() > maxOutputBytes) { outputLimitExceeded = true; stop(); }
      }, 100);
      timeout = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    });
    if (size() > maxOutputBytes) outputLimitExceeded = true;
  } finally {
    clearInterval(monitor); clearTimeout(timeout); clearTimeout(escalation);
    closeSync(outFd); closeSync(errFd);
  }
  const elapsedMs = Math.max(0, Math.round(performance.now() - started));
  const [stdout, stderr] = await Promise.all([fileEvidence(stdoutPath), fileEvidence(stderrPath)]);
  return { command, args: capturedArgs, cwd, status, signal, error, elapsedMs,
    timeoutMs, maxOutputBytes, timedOut, outputLimitExceeded,
    complete: status === 0 && signal === null && error === null && !timedOut && !outputLimitExceeded
      && stdout.bytes + stderr.bytes <= maxOutputBytes,
    stdout, stderr };
}
