import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {prepareWelcomeCatalogRelease,prepareWelcomeCatalogRollback,runWelcomeReleasePreparation,writeReleaseArtifacts} from '../../scripts/prepare-welcome-catalog-release';
import {renderWelcomeCatalogRollback} from '../../src/migrations/WelcomeCatalogTransition';

const b={database:'welcome_fixture',databaseOid:111,login:'welcome_login',loginOid:112,installer:'welcome_installer',installerOid:113,owner:'welcome_writer'};
const fixture=readFileSync(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url));
describe('offline catalog release preparation',()=>{
 it('renders the fixed source through CLI arguments once and labels assumptions unverified',()=>{
  const dir=mkdtempSync(join(tmpdir(),'welcome-release-'));const sqlPath=join(dir,'candidate.sql'),planPath=join(dir,'plan.json');
  try{
   runWelcomeReleasePreparation(['--source',fileURLToPath(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url)),'--database',b.database,'--database-oid',String(b.databaseOid),'--login',b.login,'--login-oid',String(b.loginOid),'--installer',b.installer,'--installer-oid',String(b.installerOid),'--owner',b.owner,'--sql-out',sqlPath,'--plan-out',planPath]);
   const sql=readFileSync(sqlPath,'utf8'),plan=JSON.parse(readFileSync(planPath,'utf8'));
   expect(plan.source.sha256).toBe('a3e91cff1ab3ac8f3ac049653322022b3558bca9d2e9e24d989e1709b57c3028');
   expect(plan.source.bytes).toBe(fixture.length);expect(plan.binding).toEqual(b);
   expect(plan.sql.sha256).toBe(createHash('sha256').update(sql,'utf8').digest('hex'));expect(plan.sql.bytes).toBe(Buffer.byteLength(sql));
   expect(sql).toContain('BEGIN;');expect(sql).toContain('source122 exact before function mismatch');
   expect(plan.applied).toBe(false);expect(plan.verifiedAgainstDatabase).toBe(false);expect(plan.prerequisites.every((s:string)=>s.startsWith('UNVERIFIED:'))).toBe(true);
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('snapshots source bytes without invoking a caller byteLength getter',()=>{
  const input=Buffer.from(fixture);let invoked=false;
  Object.defineProperty(input,'byteLength',{get(){invoked=true;throw Error('unexpected byteLength getter');}});
  const x=prepareWelcomeCatalogRelease(input,b);
  expect(invoked).toBe(false);expect(x.plan.source.bytes).toBe(fixture.length);
  expect(x.plan.source.sha256).toBe('a3e91cff1ab3ac8f3ac049653322022b3558bca9d2e9e24d989e1709b57c3028');
  expect(x.plan.sql.sha256).toBe(createHash('sha256').update(x.sql,'utf8').digest('hex'));
 });
 it('rejects changed source and missing, unknown, accessor or fabricated binding values',()=>{
  expect(()=>prepareWelcomeCatalogRelease(Buffer.from('wrong source'),b)).toThrow();
  expect(()=>prepareWelcomeCatalogRelease(fixture,{...b,databaseOid:0})).toThrow();
  expect(()=>prepareWelcomeCatalogRelease(fixture,{...b,loginOid:4294967294})).toThrow();
  expect(()=>prepareWelcomeCatalogRelease(fixture,{...b,owner:b.installer})).toThrow();
  expect(()=>prepareWelcomeCatalogRelease(fixture,{...b,password:'secret'})).toThrow();
  const accessor={...b};let called=false;Object.defineProperty(accessor,'owner',{enumerable:true,get(){called=true;return 'bad';}});
  expect(()=>prepareWelcomeCatalogRelease(fixture,accessor)).toThrow();expect(called).toBe(false);
  expect(()=>runWelcomeReleasePreparation([])).toThrow();
 });
 it('does not overwrite either output and leaves partial creations on failure',()=>{
  const dir=mkdtempSync(join(tmpdir(),'welcome-release-'));const a=join(dir,'a.sql'),p=join(dir,'plan.json');
  const item={sql:'SELECT 1;',plan:{status:'test'}} as unknown as ReturnType<typeof prepareWelcomeCatalogRelease>;
  try{
   writeFileSync(a,'existing-sql');expect(()=>writeReleaseArtifacts(a,p,item)).toThrow();expect(readFileSync(a,'utf8')).toBe('existing-sql');expect(existsSync(p)).toBe(false);
   rmSync(a);writeFileSync(p,'existing-plan');expect(()=>writeReleaseArtifacts(a,p,item)).toThrow();expect(readFileSync(p,'utf8')).toBe('existing-plan');expect(existsSync(a)).toBe(true);expect(readFileSync(a,'utf8')).toBe('');
   rmSync(a);rmSync(p);writeReleaseArtifacts(a,p,item);expect(readFileSync(a,'utf8')).toBe('SELECT 1;');expect(JSON.parse(readFileSync(p,'utf8'))).toEqual({status:'test'});
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('does not run the CLI when imported',()=>{expect(typeof prepareWelcomeCatalogRelease).toBe('function');expect(typeof runWelcomeReleasePreparation).toBe('function');});
 it('renders an explicitly unverified rollback plan from the exact source and supplied writer OID',()=>{
  const dir=mkdtempSync(join(tmpdir(),'welcome-rollback-'));const sqlPath=join(dir,'rollback.sql'),planPath=join(dir,'plan.json');
  try{
   const input=Buffer.from(fixture);let invoked=false;
   Object.defineProperty(input,'byteLength',{get(){invoked=true;throw Error('unexpected byteLength getter');}});
   // Database and role OIDs are distinct namespaces: databaseOid is allowed here.
   const writerOid=b.databaseOid;
   const prepared=prepareWelcomeCatalogRollback(input,b,writerOid);
   const expected=renderWelcomeCatalogRollback(fixture.toString('utf8'),b,writerOid);
   expect(invoked).toBe(false);expect(prepared.sql).toBe(expected.sql);
   expect(prepared.plan).toMatchObject({schema:'welcome-catalog-rollback-plan-v1',status:'UNINSTALLED_SOURCE_CANDIDATE',direction:'rollback',expectedWriterOid:writerOid,expectedWriterOidProvenance:'USER_SUPPLIED_UNVERIFIED',binding:b,applied:false,verifiedAgainstDatabase:false});
   expect(prepared.plan.source.bytes).toBe(fixture.length);
   expect(prepared.plan.source.sha256).toBe('a3e91cff1ab3ac8f3ac049653322022b3558bca9d2e9e24d989e1709b57c3028');
   expect(prepared.plan.sql.sha256).toBe(createHash('sha256').update(prepared.sql,'utf8').digest('hex'));
   expect(prepared.plan.sql.bytes).toBe(Buffer.byteLength(prepared.sql));
   expect(prepared.plan.prerequisites.every(s=>s.startsWith('UNVERIFIED:'))).toBe(true);
   expect(prepared.sql).toContain('welcome rollback refuses committed evidence or capability');
   const args=['rollback','--source',fileURLToPath(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url)),'--database',b.database,'--database-oid',String(b.databaseOid),'--login',b.login,'--login-oid',String(b.loginOid),'--installer',b.installer,'--installer-oid',String(b.installerOid),'--owner',b.owner,'--sql-out',sqlPath,'--plan-out',planPath,'--writer-oid',String(writerOid)];
   runWelcomeReleasePreparation(args);
   expect(readFileSync(sqlPath,'utf8')).toBe(expected.sql);
   expect(JSON.parse(readFileSync(planPath,'utf8'))).toEqual(prepared.plan);
   expect(()=>writeReleaseArtifacts(sqlPath,planPath,prepared)).toThrow();
   expect(readFileSync(sqlPath,'utf8')).toBe(expected.sql);
   expect(JSON.parse(readFileSync(planPath,'utf8'))).toEqual(prepared.plan);
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('rejects invalid rollback inputs and malformed or mixed CLI modes',()=>{
  for(const oid of [0,-1,4294967294,4294967296,1.5,NaN,Infinity,'114',null,b.loginOid,b.installerOid])
   expect(()=>prepareWelcomeCatalogRollback(fixture,b,oid)).toThrow();
  expect(()=>prepareWelcomeCatalogRollback(Buffer.from('changed'),b,114)).toThrow();
  const dir=mkdtempSync(join(tmpdir(),'welcome-rollback-invalid-'));const sqlPath=join(dir,'out.sql'),planPath=join(dir,'plan.json');
  try {
  const forward=['--source',fileURLToPath(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url)),'--database',b.database,'--database-oid',String(b.databaseOid),'--login',b.login,'--login-oid',String(b.loginOid),'--installer',b.installer,'--installer-oid',String(b.installerOid),'--owner',b.owner,'--sql-out',sqlPath,'--plan-out',planPath];
  for(const args of [
   ['rollback',...forward], ['rollback',...forward,'--writer-oid','0'],
   ['rollback',...forward,'--writer-oid','4294967294'], ['rollback',...forward,'--writer-oid','4294967296'], ['rollback',...forward,'--writer-oid','1.5'],
   ['rollback',...forward,'--writer-oid','112'], ['rollback',...forward,'--writer-oid','113'],
   ['rollback',...forward,'--writer-oid','0114'], ['rollback',...forward,'--writer-oid','not-a-number'], [...forward,'--writer-oid','114'],
   ['rollback',...forward.slice(0,-2),'--sql-out','duplicate','--writer-oid','114'],
   ['rollback',...forward.slice(0,-2),'--unknown','plan.json','--writer-oid','114'],
   ['forward',...forward], ['rollback','rollback',...forward,'--writer-oid','114']
  ]){expect(()=>runWelcomeReleasePreparation(args)).toThrow();expect(existsSync(sqlPath)).toBe(false);expect(existsSync(planPath)).toBe(false);}
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
});
