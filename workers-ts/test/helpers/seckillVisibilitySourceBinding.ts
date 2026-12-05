/** Historical-only adapter; production never imports a source projection. */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const binding = require(resolve(import.meta.dirname, 'seckillVisibilitySourceBinding.cjs')) as {
  isSeckillVisibilitySource(file: string): boolean;
  projectSeckillVisibilityPredecessor(file: string, source: string): string;
};
export const { isSeckillVisibilitySource, projectSeckillVisibilityPredecessor } = binding;
