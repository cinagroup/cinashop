import {URL} from 'node:url';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderSource122Controls } from '../../src/migrations/Source122Controls';
const source=readFileSync(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url),'utf8');
describe('Source122 independent structure controls',()=>{
 it('rejects modified or unrelated source',()=>{expect(()=>renderSource122Controls(source+' ')).toThrow('source122_control_source_mismatch');expect(()=>renderSource122Controls('')).toThrow('source122_control_source_mismatch');});
 it('keeps exact controls including early invalid-check guard and dual profiles',()=>{const x=renderSource122Controls(source);expect(source).toContain(x.setup);expect(x.setup).toContain('Reject only the three fixed invalid CHECK states');expect(x.setup).toContain('wcs188_expected_profile_pair');expect(x.setup).toContain('SELECT jsonb_agg(structure ORDER BY profile) INTO structure188');expect(x.structures[194]).toBe('structure194');});
 it('extracts seven template functions and exact temp cleanup',()=>{const x=renderSource122Controls(source);for(let n=188;n<=194;n++)expect(x.setup).toContain(`CREATE FUNCTION pg_temp.wco195_structure${n}(`);expect(source).toContain(x.cleanup);expect(x.cleanup).toContain('DROP TABLE pg_temp.wcs188_expected_profile_pair');expect(x.cleanup).not.toContain('DROP TABLE public.');});
});
