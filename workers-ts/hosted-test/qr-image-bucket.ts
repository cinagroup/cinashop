import { createHash } from 'node:crypto';
import { expect } from 'vitest';

type Stored = {
  key: string; size: number; bytes: Uint8Array; httpMetadata: R2HTTPMetadata;
  customMetadata: Record<string,string>;
};

/** In-memory provider double. No real object storage or network access.
 * Optional hooks coordinate real PostgreSQL transactions around staged bytes. */
export function hostedQrImageBucket(hooks: {
  afterPut?: () => Promise<void>;
  beforeGet?: () => Promise<void>;
} = {}) {
  const objects = new Map<string, Stored>();
  const puts: string[] = [], deletions: string[] = [];
  const bucket = {
    async put(key: string, value: Uint8Array, options: R2PutOptions) {
      expect(options.onlyIf).toEqual({ etagDoesNotMatch: '*' });
      expect(options.sha256).toBe(createHash('sha256').update(value).digest('hex'));
      if (objects.has(key)) return null;
      const object = { key, size: value.length, bytes: Uint8Array.from(value),
        httpMetadata: options.httpMetadata as R2HTTPMetadata, customMetadata: options.customMetadata! };
      objects.set(key, object);
      puts.push(key);
      await hooks.afterPut?.();
      return { ...object };
    },
    async get(key: string) {
      await hooks.beforeGet?.();
      const object = objects.get(key);
      if (!object) return null;
      return { ...object, body: new Response(Uint8Array.from(object.bytes)).body,
        etag: 'fixture-image', httpEtag: '"fixture-image"',
        writeHttpMetadata(headers: Headers) {
          headers.set('Content-Type', object.httpMetadata.contentType!);
          headers.set('Content-Disposition', object.httpMetadata.contentDisposition!);
          headers.set('Cache-Control', object.httpMetadata.cacheControl!);
        },
      };
    },
    async delete(key: string) {
      deletions.push(key);
      objects.delete(key);
    },
  };
  return { bucket: bucket as unknown as R2Bucket, objects, puts, deletions };
}
