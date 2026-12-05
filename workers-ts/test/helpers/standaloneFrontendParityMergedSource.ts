/** The standalone merged October parity harness contains assertions accepted
 * from both merge parents. Three source reads therefore require the actual
 * accepted merge image, not the main-only image or newest physical source.
 * Use existing exact successor inverses; store only whole-image metadata. */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectHomeCouponHistoricalInput } from './homeCouponHistoricalInput';

interface Image { bytes: number; sha256: string; gitBlobSha1: string }
type SourceProof = { current: Image; acceptedMerge: Image };
const root = resolve(import.meta.dirname, '../../..');

// Accepted merge 3d4780a6a5816934f7b82b31132c0111a5f5065d, exact blobs
// independently bound to the already reviewed D283/D277 and D279 inverses.
const sources: Readonly<Record<string, SourceProof>> = Object.freeze({
  'view/uniapp-ts/src/pages/index/index.vue': {
    current: { bytes: 15190, sha256: 'c28fdef0df737e375b8aed7859960c04e4d2f3139c28fb8f7de8c2e17db5a607', gitBlobSha1: '03814748d0c04d17cafa4dc4af376c30e24456cd' },
    acceptedMerge: { bytes: 15257, sha256: 'd722a4675af8c6843f8b89a4341bbfbe4b85c2e275f9d9e1fce0e489e107e26e', gitBlobSha1: 'aa03e3e021448eb522f4eb7982fa6134c0cc4253' },
  },
  'view/uniapp-ts/src/pages/goods/search.vue': {
    current: { bytes: 10909, sha256: 'aae8c73b5a79916c0ed0488877e48fe83e03c2afd874bd3a6e5ef539de2c6fec', gitBlobSha1: 'b6bdc9405d0030457b081e30fba6b76cbbecc281' },
    acceptedMerge: { bytes: 5072, sha256: '9e402235ef457fc8e60628ed0f3a740eb8619befb5af013193b7700323f7f64c', gitBlobSha1: 'f35f9f17fbcd977472f422b030d4958e1df3a409' },
  },
  'view/uniapp-ts/src/composables/useGoodsSearch.ts': {
    current: { bytes: 9438, sha256: '80cd396e50e06ba034728fc4e18c52e0a9e83ec0c4dccb7c70ab242073cbac21', gitBlobSha1: '028ddbfbe6c53d46dee0a559c2b0e260997cd10e' },
    acceptedMerge: { bytes: 8985, sha256: '1e1fd7d533f2c1caa66489fbda3005bfa9479c617d69a576f6907096ad3be6cf', gitBlobSha1: '7be0b72e9cb68b009dd2918ccf01eab7f51dccbf' },
  },
});
function proofFor(file: string): SourceProof {
  if (!Object.hasOwn(sources, file)) throw Error('Standalone frontend parity merged source is not allowlisted');
  return sources[file]!;
}
function verify(bytes: Uint8Array, expected: Image): void {
  if (bytes.byteLength !== expected.bytes ||
    createHash('sha256').update(bytes).digest('hex') !== expected.sha256 ||
    createHash('sha1').update('blob ' + bytes.byteLength + '\0').update(bytes).digest('hex') !== expected.gitBlobSha1)
    throw Error('Standalone frontend parity complete source image differs');
}
export function projectStandaloneFrontendParityMergedSource(file: string, current: Uint8Array): string {
  const proof = proofFor(file);
  verify(current, proof.current);
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(current);
  const accepted = projectHomeCouponHistoricalInput(file, text);
  verify(new TextEncoder().encode(accepted), proof.acceptedMerge);
  return accepted;
}
export function readStandaloneFrontendParityMergedSource(file: string): string {
  proofFor(file);
  const path = resolve(root, file), stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || realpathSync(path) !== path)
    throw Error('Standalone frontend parity requires the regular physical source');
  return projectStandaloneFrontendParityMergedSource(file, readFileSync(path));
}
