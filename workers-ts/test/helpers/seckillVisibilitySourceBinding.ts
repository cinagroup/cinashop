/** Historical-only adapter; production never imports a source projection. */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { projectCityAreaMergeTestHistoricalInput } from './cityAreaMergeTestHistoricalInput';
import {
  isCityAreaManifestCheckpointTest, projectCityAreaManifestCheckpointTestPredecessor,
} from './cityAreaManifestCheckpointTestPredecessor';
const require = createRequire(import.meta.url);
const binding = require(resolve(import.meta.dirname, 'seckillVisibilitySourceBinding.cjs')) as {
  isSeckillVisibilitySource(file: string): boolean;
  projectSeckillVisibilityPredecessor(file: string, source: string): string;
};
// The membership reader uses this selector before it reads the merge inputs.
// Only these seven pinned migration tests need the manifest inverse there.
export const isSeckillVisibilitySource = (file: string): boolean =>
  binding.isSeckillVisibilitySource(file) || isCityAreaManifestCheckpointTest(file);
export function projectSeckillVisibilityPredecessor(file: string, source: string): string {
  // Both membership and Uni CI consume this outer TypeScript readport before
  // their unchanged provider merge-test reader checks its own exact input.
  const checkpoint = projectCityAreaManifestCheckpointTestPredecessor(file, source);
  const predecessor = projectCityAreaMergeTestHistoricalInput(file, checkpoint);
  return binding.projectSeckillVisibilityPredecessor(file, predecessor);
}
