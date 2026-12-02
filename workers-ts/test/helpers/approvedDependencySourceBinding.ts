/** Exact historical image of the approved terser/ws update; never runtime I/O. */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
export const projectApprovedDependencyPredecessor = (require(resolve(import.meta.dirname,
  '../../../view/uniapp-ts/scripts/terser-ws-source-continuity.cjs')) as {
  projectTerserWsPredecessor(file: string, source: string): string;
}).projectTerserWsPredecessor;
