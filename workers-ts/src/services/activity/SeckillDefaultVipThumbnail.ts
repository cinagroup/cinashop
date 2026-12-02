import { ValidateException } from '@/utils/errors';
import { createAttachmentImageVariant, parseCanonicalAttachmentId, signAttachmentVariantReferences } from '@/services/system/AttachmentService';
import { renderProductPictures } from './ProductAssetPolicy';
import { seckillTimePicture } from './SeckillTimeAssetPolicy';
import { seckillObservedPhpTruthy, seckillObservedPositiveImageDimension } from './SeckillDefaultVipPhpValue';

/** imageThumbStatus is a separate single sys_config observation. The two
 * dimensions and watermark flag belong to UploadService::init's separate
 * batch observations (not the seven-key detail frame). These observations
 * do not read or establish authority for system_config. */
export interface SeckillDefaultThumbnailConfigObservation {
  readonly imageThumbStatus?: unknown;
  readonly thumbSmallWidth?: unknown;
  readonly thumbSmallHeight?: unknown;
  readonly imageWatermarkStatus?: unknown;
}

export interface SeckillDefaultThumbnailEntry {
  /** The actual persisted image after product/reply ownership and media
   * policy admissions, BEFORE signing. Never a client-supplied attachment. */
  readonly reference: string;
  /** Whether the source passed to PHP get_image_thumb contained "?". This
   * is intentionally separate because copied R2 tokens are stripped during
   * target media admission, and new signing introduces a different "?". */
  readonly sourceHasQuestion?: boolean;
  /** Explicit per-reference storage resolution evidence, required when
   * PHP would attempt a thumbnail. R2 is the target provider candidate;
   * legacy-unchanged means the actual legacy storage/no-transform/fallback
   * outcome was separately admitted and its target-safe URL is this ref. */
  readonly provider?: 'target-r2' | 'legacy-unchanged';
}

const invalid = (): never => { throw new ValidateException('秒杀缩略图来源不完整或不支持'); };
const readOwn = (observation: object | undefined, name: PropertyKey): unknown => {
  if (!observation || typeof observation !== 'object') return invalid();
  const field = Object.getOwnPropertyDescriptor(observation, name);
  return field?.enumerable && 'value' in field ? field.value : invalid();
};

/** Actual supported target rendering of get_thumb_water(...,'small'):
 * - disabled, empty or source literal-question branch leaves the admitted
 *   reference untransformed (new R2 credentials are always signed);
 * - a separately admitted unchanged legacy-provider outcome remains that
 *   safe reference, not an inferred network failure;
 * - for explicitly admitted R2 source mappings without watermark, the
 *   existing signed dimension transform serves an actual scale-down using
 *   the SMALL dimensions. The existing asset protocol calls its generic
 *   dimension transform "mid"; no new public variant or resize authority.
 * The output never fetches an external URL; watermark, provider-specific
 * transforms, PHP site-prefix/transport rewriting and GD/OSS equivalence
 * are not approximated. Unknown enabled branches fail rather than silently
 * substituting the original URI. Caller supplies only already admitted
 * product or user/reply reference(s) from its established read snapshot.
 */
export async function renderSeckillDefaultSmallImages(appKey: string | undefined,
  entries: readonly SeckillDefaultThumbnailEntry[], config?: SeckillDefaultThumbnailConfigObservation): Promise<string[]> {
  if (entries.length > 10000) return invalid();
  const refs = entries.map(row => {
    const ref = readOwn(row, 'reference');
    if (typeof ref !== 'string') return invalid();
    if (ref === '') return ref;
    if (seckillTimePicture(ref) !== ref) return invalid(); // admitted canonical reference only
    return ref;
  });
  if (!refs.some(Boolean)) return refs;
  const enabled = seckillObservedPhpTruthy(readOwn(config, 'imageThumbStatus'));
  if (!enabled) return renderProductPictures(appKey, refs);
  const resize: number[] = [];
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    if (!ref) continue;
    const sourceHasQuestion = readOwn(entries[i], 'sourceHasQuestion');
    if (typeof sourceHasQuestion !== 'boolean' || (ref.includes('?') && !sourceHasQuestion)) return invalid();
    if (sourceHasQuestion) continue;
    const provider = readOwn(entries[i], 'provider');
    if (provider === 'legacy-unchanged') continue;
    if (provider !== 'target-r2' || parseCanonicalAttachmentId(ref) === null) return invalid();
    resize.push(i);
  }
  if (!resize.length) return renderProductPictures(appKey, refs);
  if (seckillObservedPhpTruthy(readOwn(config, 'imageWatermarkStatus'))) return invalid();
  const w = readOwn(config, 'thumbSmallWidth'), h = readOwn(config, 'thumbSmallHeight');
  const widthSet = seckillObservedPhpTruthy(w), heightSet = seckillObservedPhpTruthy(h);
  if (!widthSet || !heightSet) return renderProductPictures(appKey, refs);
  const variant = createAttachmentImageVariant('mid', seckillObservedPositiveImageDimension(w), seckillObservedPositiveImageDimension(h));
  if (!variant) return invalid();
  const transformed = new Set(resize);
  // Never send a raw unadmitted URL to the transformer. Only canonical
  // target references previously proven by the calling media policy can
  // enter this real signed asset request.
  const [unchanged, small] = await Promise.all([
    renderProductPictures(appKey, refs.map((ref, i) => transformed.has(i) ? '' : ref)),
    signAttachmentVariantReferences(appKey, resize.map(i => refs[i]), variant),
  ]);
  resize.forEach((index, i) => { unchanged[index] = small[i]; });
  return unchanged;
}
