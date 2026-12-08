/** Exact historical images of the approved dependency updates; never runtime I/O. */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const approvedDependency = require(resolve(import.meta.dirname,
  '../../../view/uniapp-ts/scripts/terser-ws-source-continuity.cjs')) as {
  projectTerserWsPredecessor(file: string, source: string): string;
  isMinimatchPatchSource(file: string): boolean;
};
export const projectApprovedDependencyPredecessor = approvedDependency.projectTerserWsPredecessor;
export const isMinimatchPatchSource = approvedDependency.isMinimatchPatchSource;
