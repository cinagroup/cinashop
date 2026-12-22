import { Buffer } from "node:buffer";
import { projectReleaseDependencyPredecessor } from './releaseHistoricalInput';
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface Image {
  bytes: number;
  sha256: string;
  gitBlobSha1: string;
}

interface SourceRow {
  file: string;
  current: Image;
  predecessor: Image;
  inverse: { offset: number; currentUtf8: string; predecessorUtf8: string };
}

const files = [
  "workers-ts/test/enterprise-wechat-migration.test.ts",
  "workers-ts/test/legacy-runtime-migration.test.ts",
  "workers-ts/test/out-api-migration.test.ts",
  "workers-ts/test/wechat-content-migration.test.ts",
  "workers-ts/test/wechat-live-migration.test.ts",
  "workers-ts/test/wechat-member-card-migration.test.ts",
  "workers-ts/test/wechat-qrcode-migration.test.ts",
];
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const raw = readFileSync(resolve(import.meta.dirname, "../fixtures/city-area-manifest-checkpoint-test-predecessors-20261211.json"));
if (sha(raw) !== "1d0bcd5653650d91782be392c46f86d3be1dac25b37274055c4fddf45342b662") {
  throw new Error("City-area checkpoint test historical proof differs");
}
const proof = JSON.parse(decoder.decode(raw)) as {
  schema: string;
  currentCommit: string;
  currentTree: string;
  predecessorCommit: string;
  predecessorTree: string;
  sources: SourceRow[];
};
if (
  proof.schema !== "city-area-manifest-checkpoint-test-predecessors/v1" ||
  proof.currentCommit !== "e6d73b051c9dcef529d65faff79bb07ae35bed1e" ||
  proof.currentTree !== "9a481e6acab9c028b23a703923893c7f487fc968" ||
  proof.predecessorCommit !== "be40d20224635b7619c838cf4a09542664482cad" ||
  proof.predecessorTree !== "a1e8170515c39f2a9fd4324b84b7fbf4fa88112d" ||
  !Array.isArray(proof.sources) ||
  JSON.stringify(proof.sources.map(({ file }) => file)) !== JSON.stringify(files)
) {
  throw new Error("City-area checkpoint test historical scope differs");
}

function whole(bytes: Buffer, image: Image): boolean {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex") === image.gitBlobSha1;
}

export const isCityAreaManifestCheckpointTest = (file: string): boolean => files.includes(file);

// The timer definition endpoints replaced an absence check with exact
// middleware and permission checks. Verify both full test files before the
// older manifest and grouped navigation inverses run.
export function beforeShelfScheduleTest(file:string,source:string):string {
  if(file!=="workers-ts/test/legacy-runtime-migration.test.ts")return source;
  const prior=proof.sources.find(item=>item.file===file)!;
  const invalid=()=>new Error("Shelf schedule test complete current source differs");
  const live=Buffer.from(source);
  if(!whole(live,{"bytes": 8017, "sha256": "261460a82b5e3533ac717fe5822f4c154586739ea805c2e8101398eff579ca87", "gitBlobSha1": "293bbcb6013de007047fb8f4a5596b88950c5cea"}) || decoder.decode(live)!==source)throw invalid();
  const bytes=Buffer.concat([
    live.subarray(0,4541),
    Buffer.from("    expect(adminRoutes).not.toContain(\"/queue/again/do_queue\");\n    expect(adminRoutes).not.toContain(\"/queue/stop/wrong_queue\");\n"),
    live.subarray(5672,5781),
    live.subarray(5905,7316),
    Buffer.from("    expect(page).toContain(\"不提供伪重试按钮\");\n"),
    live.subarray(7641,7830),
    live.subarray(7959),
  ]);
  if(!whole(bytes,{"bytes": 6494, "sha256": "dcfc83cec4a689edae9633df6c296727708df86f3f4f2f596df5722e13b315cf", "gitBlobSha1": "e5330720627f0c44bdd1be0624d80569fe8d0862"}))throw invalid();
  const original=Buffer.concat([
    bytes.subarray(150,4671),
    Buffer.from("    expect(adminRoutes).not.toContain(\"/system/timer/save\");\n"),
    bytes.subarray(5467),
  ]);
  if(!whole(original,prior.current))throw invalid();
  return decoder.decode(original);
}

/** Reconstruct only the older checkpoint proof view. Runtime tests use the current manifest. */
export function projectCityAreaManifestCheckpointTestPredecessor(file: string, source: string): string {
  if (file === 'workers-ts/test/enterprise-wechat-migration.test.ts')
    source = projectReleaseDependencyPredecessor(file, source);
  source=beforeShelfScheduleTest(file,source);
  const row = proof.sources.find((item) => item.file === file);
  if (!row) return source;
  const bytes = Buffer.from(source);
  if (!whole(bytes, row.current) || decoder.decode(bytes) !== source) {
    throw new Error("City-area checkpoint test complete current source differs");
  }
  const { offset, currentUtf8, predecessorUtf8 } = row.inverse;
  const current = Buffer.from(currentUtf8);
  if (
    currentUtf8 !== "2026-08-11.58" ||
    predecessorUtf8 !== "2026-08-11.57" ||
    !Number.isSafeInteger(offset) || offset < 0 ||
    offset + current.length > bytes.length ||
    !bytes.subarray(offset, offset + current.length).equals(current)
  ) {
    throw new Error("City-area checkpoint test exact manifest inverse differs");
  }
  const predecessor = Buffer.concat([
    bytes.subarray(0, offset), Buffer.from(predecessorUtf8), bytes.subarray(offset + current.length),
  ]);
  if (!whole(predecessor, row.predecessor)) {
    throw new Error("City-area checkpoint test complete predecessor source differs");
  }
  return decoder.decode(predecessor);
}
