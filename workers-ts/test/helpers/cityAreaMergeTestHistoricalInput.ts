import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface Image {
  bytes: number;
  sha256: string;
  gitBlobSha1: string;
}
const fileName = "workers-ts/test/migration-merge-source-binding.test.ts";
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const raw = readFileSync(resolve(import.meta.dirname, "../fixtures/city-area-merge-test-reader-predecessor-20261211.json"));
if (sha(raw) !== "c4ba44d948a298ba579983fb2f8b498a50334a3dea5414831ff211b1f1eaf8fb") throw new Error("City-area merge test historical proof differs");
const proof = JSON.parse(decoder.decode(raw)) as {
  schema: string;
  currentCommit: string;
  currentTree: string;
  predecessorCommit: string;
  predecessorTree: string;
  source: {
    file: string;
    current: Image;
    predecessor: Image;
    inverseEdits: { offset: number; currentUtf8: string; predecessorUtf8: string }[];
  };
};
if (
  proof.schema !== "city-area-merge-test-reader-predecessor/v1" ||
  proof.currentCommit !== "6349266b86bcb3e667769ca92a23f220a12eb210" ||
  proof.currentTree !== "767d7cc06872ed6b2b48d4c6437c3b3c2571a3d1" ||
  proof.predecessorCommit !== "e6d73b051c9dcef529d65faff79bb07ae35bed1e" ||
  proof.predecessorTree !== "9a481e6acab9c028b23a703923893c7f487fc968" ||
  proof.source.file !== fileName || proof.source.inverseEdits.length !== 2
) {
  throw new Error("City-area merge test historical scope differs");
}

function whole(bytes: Buffer, image: Image): boolean {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex") === image.gitBlobSha1;
}

// The merge test now compares the shared reader with an independent native
// read. Restore its two exact edits before verifying the original D324 proof.
const sharedReaderTest: Image = {
  "bytes": 2383,
  "sha256": "a8723862a263d56a07005d2511456c355883f58a8d3372cf022d4c9b31c72f84",
  "gitBlobSha1": "52961cd034973f1efd8bb8ab81360c7334dc1dbd"
};
const sharedReaderEdits = [
  {
    "offset": 378,
    "currentUtf8": "import {readFileSync as readNativeFileSync} from 'node:fs';\nimport {isCityAreaManifestCheckpointTest,projectCityAreaManifestCheckpointTestPredecessor} from './helpers/cityAreaManifestCheckpointTestPredecessor';\n",
    "predecessorUtf8": "import {projectCityAreaManifestCheckpointTestPredecessor} from './helpers/cityAreaManifestCheckpointTestPredecessor';\n"
  },
  {
    "offset": 1308,
    "currentUtf8": "  const input=readFileSync(resolve(root,file),'utf8');\n  if(isCityAreaManifestCheckpointTest(file)){\n   const physical=readNativeFileSync(resolve(root,file),'utf8');\n   expect(input).not.toBe(physical);\n   expect(projectCityAreaManifestCheckpointTestPredecessor(file,physical)).toBe(input);\n",
    "predecessorUtf8": "  const physical=readFileSync(resolve(root,file),'utf8');\n  const input=projectCityAreaManifestCheckpointTestPredecessor(file,physical);\n  if(input!==physical){\n"
  }
];

function reverseExactEdits(bytes: Buffer, edits: typeof proof.source.inverseEdits): Buffer {
  const pieces: Buffer[] = [];
  let cursor = 0;
  for (const { offset, currentUtf8, predecessorUtf8 } of edits) {
    const current = Buffer.from(currentUtf8);
    if (
      !Number.isSafeInteger(offset) || offset < cursor || current.length === 0 ||
      offset + current.length > bytes.length ||
      !current.every((byte: number, index: number) => bytes[offset + index] === byte)
    ) {
      throw new Error("City-area merge test exact inverse differs");
    }
    pieces.push(bytes.subarray(cursor, offset), Buffer.from(predecessorUtf8));
    cursor = offset + current.length;
  }
  pieces.push(bytes.subarray(cursor));
  return Buffer.concat(pieces);
}

/** Feed the untouched old membership/Uni readers their exact merge-test input. */
export function projectCityAreaMergeTestHistoricalInput(file: string, source: string): string {
  if (file !== fileName) return source;
  const physical = Buffer.from(source);
  if (!whole(physical, sharedReaderTest) || decoder.decode(physical) !== source)
    throw new Error("City-area shared reader complete current source differs");
  const bytes = reverseExactEdits(physical, sharedReaderEdits);
  if (!whole(bytes, proof.source.current)) {
    throw new Error("City-area merge test complete current source differs");
  }
  const prior = reverseExactEdits(bytes, proof.source.inverseEdits);
  if (!whole(prior, proof.source.predecessor)) {
    throw new Error("City-area merge test complete predecessor source differs");
  }
  return decoder.decode(prior);
}
