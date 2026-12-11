/** Historical-only adapter; production never imports a source projection. */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { projectCityAreaMergeTestHistoricalInput } from './cityAreaMergeTestHistoricalInput';
const require = createRequire(import.meta.url);
const binding = require(resolve(import.meta.dirname, 'seckillVisibilitySourceBinding.cjs')) as {
  isSeckillVisibilitySource(file: string): boolean;
  projectSeckillVisibilityPredecessor(file: string, source: string): string;
};
export const { isSeckillVisibilitySource } = binding;
export function projectSeckillVisibilityPredecessor(file: string, source: string): string {
  // Both membership and Uni CI consume this outer TypeScript readport before
  // their unchanged provider merge-test reader checks its own exact input.
  const predecessor = projectCityAreaMergeTestHistoricalInput(file, source);
  return binding.projectSeckillVisibilityPredecessor(file, predecessor);
}
