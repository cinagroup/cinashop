/** Offline source-only release preparation. Never connects or applies SQL.
 * Example: tsx scripts/prepare-welcome-catalog-release.ts --source /path/source122.sql
 * --database DB --database-oid OID --login LOGIN --login-oid OID
 * --installer INSTALLER --installer-oid OID --owner FRESH_OWNER
 * --sql-out /path/candidate.sql --plan-out /path/plan.json
 * For rollback, prefix with `rollback` and add --writer-oid INSTALLED_OID.
 * Output paths must not exist. The generated SQL is not commissioning evidence. */
import {createHash} from 'node:crypto';
import {openSync,closeSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {SOURCE122_0195_SHA256} from '../src/migrations/WelcomeCatalogAdmission';
import {renderWelcomeCatalogTransition,renderWelcomeCatalogRollback,type WelcomeCatalogTransitionBinding} from '../src/migrations/WelcomeCatalogTransition';

const bindingKeys=['database','databaseOid','login','loginOid','installer','installerOid','owner'] as const;
const hex=(value:Uint8Array|string)=>createHash('sha256').update(value).digest('hex');
const fail=():never=>{throw Error('release_plan_invalid_input');};
function binding(input:unknown):WelcomeCatalogTransitionBinding {
 if(!input||typeof input!=='object'||Array.isArray(input)||![Object.prototype,null].includes(Object.getPrototypeOf(input)))return fail();
 const d=Object.getOwnPropertyDescriptors(input);
 if(Reflect.ownKeys(input).length!==bindingKeys.length||bindingKeys.some(k=>!d[k]||!d[k]!.enumerable||!('value'in d[k]!)))return fail();
 const o=Object.fromEntries(bindingKeys.map(k=>[k,d[k]!.value]));
 for(const k of ['database','login','installer','owner'])if(typeof o[k]!=='string'||!/^[a-z_][a-z0-9_]{0,62}$/.test(o[k] as string))return fail();
 for(const k of ['databaseOid','loginOid','installerOid'])if(typeof o[k]!=='number'||!Number.isSafeInteger(o[k])||(o[k] as number)<1||(o[k] as number)>4294967295||o[k]===4294967294)return fail();
 if(new Set([o.login,o.installer,o.owner]).size!==3||o.loginOid===o.installerOid)return fail();
 return Object.freeze(o) as unknown as WelcomeCatalogTransitionBinding;
}
function fixedSource(sourceBytes:Uint8Array) {
 if(!(sourceBytes instanceof Uint8Array))return fail();
 // Typed-array construction copies internal bytes without consulting an own
 // byteLength getter; hash, decoder and recorded size all use this one copy.
 const snapshot=new Uint8Array(sourceBytes);
 if(hex(snapshot)!==SOURCE122_0195_SHA256)return fail();
 let source:string;try{source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(snapshot);}catch{return fail();}
 return {snapshot,source};
}
export function prepareWelcomeCatalogRelease(sourceBytes:Uint8Array,input:unknown) {
 const b=binding(input);
 const {snapshot,source}=fixedSource(sourceBytes);
 const rendered=renderWelcomeCatalogTransition(source,b);
 if(rendered.sha256!==hex(rendered.sql))throw Error('release_plan_render_hash_mismatch');
 const plan=Object.freeze({schema:'welcome-catalog-release-plan-v1',status:'UNINSTALLED_SOURCE_CANDIDATE',source:Object.freeze({name:'Source122-0195',sha256:SOURCE122_0195_SHA256,bytes:snapshot.byteLength}),binding:b,sql:Object.freeze({sha256:rendered.sha256,bytes:Buffer.byteLength(rendered.sql,'utf8')}),model:rendered.model,writerOwnerOid:'assigned only inside transaction',prerequisites:Object.freeze([
  'UNVERIFIED: target PostgreSQL 16 UTF8 database and explicit OIDs/login identities match this plan',
  'UNVERIFIED: 0186–0195 and complete exact Source122 before-model/catalog are installed and admitted',
  'UNVERIFIED: installer is LOGIN superuser and owner of the protected source tables with required bootstrap privileges',
  'UNVERIFIED: selected LOGIN, process roles, database privileges and transaction profile match runtime',
  'UNVERIFIED: all writers, maintenance locks, draining and cross-system effects are coordinated',
  'UNVERIFIED: restorable backup, operator recovery and evidence retention plan exist',
  'UNVERIFIED: production authorization, tenant provenance, routes and native tests are complete'
 ]),applied:false,verifiedAgainstDatabase:false});
 return Object.freeze({sql:rendered.sql,plan});
}
/** Render only; the supplied writer OID and all target facts are unverified. */
export function prepareWelcomeCatalogRollback(sourceBytes:Uint8Array,input:unknown,expectedWriterOid:unknown) {
 const b=binding(input);
 if(typeof expectedWriterOid!=='number'||!Number.isSafeInteger(expectedWriterOid)||expectedWriterOid<1||expectedWriterOid>4294967295||expectedWriterOid===4294967294||expectedWriterOid===b.loginOid||expectedWriterOid===b.installerOid)return fail();
 const {snapshot,source}=fixedSource(sourceBytes);
 const rendered=renderWelcomeCatalogRollback(source,b,expectedWriterOid);
 if(rendered.sha256!==hex(rendered.sql))throw Error('release_plan_render_hash_mismatch');
 const plan=Object.freeze({schema:'welcome-catalog-rollback-plan-v1',status:'UNINSTALLED_SOURCE_CANDIDATE',direction:'rollback',source:Object.freeze({name:'Source122-0195',sha256:SOURCE122_0195_SHA256,bytes:snapshot.byteLength}),binding:b,expectedWriterOid,expectedWriterOidProvenance:'USER_SUPPLIED_UNVERIFIED',sql:Object.freeze({sha256:rendered.sha256,bytes:Buffer.byteLength(rendered.sql,'utf8')}),prerequisites:Object.freeze([
  'UNVERIFIED: supplied writer OID and all target database, role and catalog identities match the installation record',
  'UNVERIFIED: the exact installed after-model, physical transaction, locking and all-writer conditions are admitted',
  'UNVERIFIED: no protected evidence, capability or version records exist; the renderer refuses nonempty state',
  'UNVERIFIED: restorable backup, operator recovery and native rollback validation are complete'
 ]),applied:false,verifiedAgainstDatabase:false});
 return Object.freeze({sql:rendered.sql,plan});
}
const options=['source','database','database-oid','login','login-oid','installer','installer-oid','owner','sql-out','plan-out'] as const;
const rollbackOptions=[...options,'writer-oid'] as const;
function optionsFromArgs<K extends string>(args:readonly string[],keys:readonly K[]):Record<K,string>{
 const result:Partial<Record<K,string>>=Object.create(null);
 if(args.length!==keys.length*2)return fail();
 for(let i=0;i<args.length;i+=2){const key=args[i];const value=args[i+1];if(!key?.startsWith('--')||!keys.includes(key.slice(2) as K)||!value||value.startsWith('--')||Object.hasOwn(result,key.slice(2)))return fail();result[key.slice(2) as K]=value;}
 if(keys.some(k=>!Object.hasOwn(result,k)))return fail();return result as Record<K,string>;
}
function inputOid(value:string):number {if(!/^[1-9][0-9]{0,9}$/.test(value))return fail();const n=Number(value);if(!Number.isSafeInteger(n)||n>4294967295||n===4294967294)return fail();return n;}
/** Reject closed data namespaces lexically before any filesystem access. */
function allowedPath(value:string):string {
 const closed=/^(?:ci-readonly-key|owned-pg.*|finance-postgres.*|pg-native.*|.*postgres-cache|off.*-run.*|oracle-run.*|readcatalog-profile46-run.*|maintenance-profile49-run.*|maintenance-internal-profile51-run.*|maint51-run.*|ct54-run.*|mc55-run.*|ct56-run.*|cs61-run.*|fp[0-9]+-run-.*)$/;
 if(value.split('/').some(x=>closed.test(x)))return fail();const p=resolve(value);
 if(p.split('/').some(x=>closed.test(x)))return fail();return p;
}
/** Both paths are created exclusively and never automatically removed. An
 * error or crash can leave partial files; inspect and clean them separately.
 * Lexical path checks do not establish physical symlink isolation. */
export function writeReleaseArtifacts(sqlPath:string,planPath:string,value:ReturnType<typeof prepareWelcomeCatalogRelease>|ReturnType<typeof prepareWelcomeCatalogRollback>):void {
 const a=allowedPath(sqlPath),b=allowedPath(planPath);if(a===b)return fail();
 let first:number|undefined,second:number|undefined;
 try{
  first=openSync(a,'wx',0o600);second=openSync(b,'wx',0o600);
  writeFileSync(first,value.sql,{encoding:'utf8'});writeFileSync(second,JSON.stringify(value.plan,null,2)+'\n',{encoding:'utf8'});
  closeSync(first);first=undefined;closeSync(second);second=undefined;
 }catch(e){if(first!==undefined){try{closeSync(first);}catch{ /* Preserve original failure. */ }}if(second!==undefined){try{closeSync(second);}catch{ /* Preserve original failure. */ }}throw e;}
}
export function runWelcomeReleasePreparation(args:readonly string[]):void {
 const rollback=args[0]==='rollback';
 const o=optionsFromArgs<typeof rollbackOptions[number]>(rollback?args.slice(1):args,rollback?rollbackOptions:options),source=allowedPath(o.source),sqlPath=allowedPath(o['sql-out']),planPath=allowedPath(o['plan-out']);
 if(source===sqlPath||source===planPath||sqlPath===planPath)return fail();
 const input={database:o.database,databaseOid:inputOid(o['database-oid']),login:o.login,loginOid:inputOid(o['login-oid']),installer:o.installer,installerOid:inputOid(o['installer-oid']),owner:o.owner};
 const writerOid=rollback?inputOid(o['writer-oid']):null;
 const result=writerOid===null?prepareWelcomeCatalogRelease(readFileSync(source),input):prepareWelcomeCatalogRollback(readFileSync(source),input,writerOid);writeReleaseArtifacts(sqlPath,planPath,result);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{runWelcomeReleasePreparation(process.argv.slice(2));process.stdout.write('UNINSTALLED_SOURCE_CANDIDATE\n');}
 catch{process.stderr.write('Release preparation failed; inputs or output paths are invalid.\n');process.exitCode=1;}
}
