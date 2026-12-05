import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, constants, createReadStream, fstatSync, lstatSync, openSync, readSync, statSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

async function fileEvidence(path) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) { bytes += chunk.length; hash.update(chunk); }
  const actual = statSync(path).size;
  if (bytes !== actual) throw new Error('resolution probe output changed while hashing');
  return { path, bytes, sha256: hash.digest('hex') };
}

/** A caller must exhaust this iterator before accepting any yielded lines:
 * file length, final UTF-8 state and SHA are validated only at EOF. */
export function* readResolutionLines(path, { expectedBytes, expectedSha256, maxBytes = 100663296,
  maxLineBytes = 65536, maxLines = 1000000 }) {
  if (typeof path !== 'string' || !path || !Number.isSafeInteger(expectedBytes) || expectedBytes < 0
      || typeof expectedSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(expectedSha256)
      || !Number.isSafeInteger(maxBytes) || maxBytes < 1
      || !Number.isSafeInteger(maxLineBytes) || maxLineBytes < 1
      || !Number.isSafeInteger(maxLines) || maxLines < 1) throw new TypeError('invalid resolution line options');
  const before = lstatSync(path);
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('resolution input must be a regular file');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino
        || opened.size !== expectedBytes || opened.size > maxBytes) throw new Error('resolution input identity or size differs');
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(65536);
    let total = 0, lines = 0, lineBytes = 0, line = '', endedWithLf = false;
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (count === 0) break;
      total += count;
      if (total > maxBytes || total > expectedBytes) throw new Error('resolution input byte limit exceeded');
      const chunk = buffer.subarray(0, count); hash.update(chunk);
      let start = 0;
      for (let i = 0; i < count; i++) if (chunk[i] === 10) {
        lineBytes += i - start;
        if (lineBytes > maxLineBytes || ++lines > maxLines) throw new Error('resolution input line limit exceeded');
        line += decoder.decode(chunk.subarray(start, i + 1), { stream: true });
        if (!line.endsWith('\n')) throw new Error('resolution input line framing invalid');
        yield line.slice(0, -1);
        line = ''; lineBytes = 0; start = i + 1; endedWithLf = true;
      }
      if (start < count) {
        lineBytes += count - start;
        if (lineBytes > maxLineBytes) throw new Error('resolution input line limit exceeded');
        line += decoder.decode(chunk.subarray(start), { stream: true });
        endedWithLf = false;
      }
    }
    line += decoder.decode();
    if (!endedWithLf || line !== '' || lineBytes !== 0) throw new Error('resolution input incomplete EOF');
    const after = fstatSync(fd), current = lstatSync(path);
    if (!current.isFile() || current.isSymbolicLink() || current.dev !== opened.dev || current.ino !== opened.ino
        || after.size !== opened.size || current.size !== opened.size || total !== expectedBytes
        || hash.digest('hex') !== expectedSha256) throw new Error('resolution input changed or hash differs');
  } finally { closeSync(fd); }
}

/** Capture one process only. Caller owns CI admission, probe selection and
 * interpretation; a zero exit here is not evidence of graph equivalence. */
export async function captureResolutionProcess({ command, args, cwd, env, stdoutPath, stderrPath,
  timeoutMs = 120000, maxOutputBytes = 100663296 }) {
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
