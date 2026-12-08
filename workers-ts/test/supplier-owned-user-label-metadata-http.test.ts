import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { Container } from '@/lib/di';
import {
  assertOwnedUserLabelMetadataRequest, privateResponse, supplierOwnedUserLabelMetadataHandler,
} from '@/controllers/supplier/SupplierOwnedUserLabelMetadataController';
import { SUPPLIER_OWNED_USER_LABEL_METADATA_PATH, type OwnedUserLabelCategory } from '@/services/supplier/SupplierOwnedUserLabelMetadata';
import { requiredSupplierPermissions } from '@/services/supplier/SupplierPermissionService';

const path=SUPPLIER_OWNED_USER_LABEL_METADATA_PATH;
const dto:OwnedUserLabelCategory[]=[{id:6,value:6,label_cate:0,label_name:'Owned',label:'Owned',store_id:0,type:2,children:[]}];
const actor={id:17,authVersion:'a'.repeat(32),expiresAt:Math.floor(Date.now()/1000)+60,ip:''};
function fixture(context:'active'|'absent'|'mismatch'='active', actorId=17, deny=false){
  const container={} as Container;
  const read=vi.fn(async()=>{if(deny)throw Error('no explicit grant');return dto;});
  const actorFor=vi.fn(async()=>({...actor,id:actorId}));
  const auth=vi.fn();
  const app=new Hono<AppHonoEnv>();
  app.onError((error,c)=>c.json({status:400,msg:error.message,data:null},400));
  app.use(path,privateResponse);
  app.use(path,async(c,next)=>{
    auth();
    if(context!=='absent'){
      c.set('supplierId',7);
      c.set('supplierAdminId',17);
      c.set('supplierInfo',{id:context==='mismatch'?8:7,adminId:17,supplierName:'Fixture',name:'Fixture',isShow:1});
      c.set('supplierAdminInfo',{id:17,account:'fixture',realName:'Fixture',level:0,roles:'',isPrimary:true});
      c.set('container',container);
    }
    await next();
  });
  app.get(path,supplierOwnedUserLabelMetadataHandler(read,actorFor));
  return {app,read,actorFor,auth,container};
}

describe('exact GET only private Supplier metadata HTTP boundary (synthetic trusted ports)',()=>{
  it('returns the independent metadata envelope from the authenticated context, not any client-supplied owner',async()=>{
    const f=fixture(),response=await f.app.request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store, max-age=0');
    expect(response.headers.get('pragma')).toBe('no-cache');
    expect(await response.json()).toEqual({status:200,msg:'ok',data:dto});
    expect(f.auth).toHaveBeenCalledTimes(1);
    expect(f.actorFor).toHaveBeenCalledTimes(1);
    expect(f.read).toHaveBeenCalledExactlyOnceWith(f.container,7,actor);
  });
  it.each([
    ['GET',path+'?supplier_id=9'],['GET',path+'?'],['GET',path+'?type=2'],
    ['GET',path+'?page=1'],['HEAD',path],['POST',path],['PUT',path],['DELETE',path],
  ])('refuses nonexact business request %s %s before auth or metadata',async(method,url)=>{
    const f=fixture(),response=await f.app.request(url,{method});
    expect(response.status).not.toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store, max-age=0');
    expect(f.auth).not.toHaveBeenCalled();expect(f.actorFor).not.toHaveBeenCalled();expect(f.read).not.toHaveBeenCalled();
  });
  it('disallows possible body framing and alternate or encoded paths',()=>{
    for(const headers of [new Headers({'content-length':'1'}),new Headers({'transfer-encoding':'chunked'})])
      expect(()=>assertOwnedUserLabelMetadataRequest(new Request('https://fixture.test'+path,{headers}))).toThrow();
    for(const alternate of [path+'/',path.toLowerCase(),path.replace('getUserLabel','%67etUserLabel'),path+'?'])
      expect(()=>assertOwnedUserLabelMetadataRequest(new Request('https://fixture.test'+alternate))).toThrow();
    expect(()=>assertOwnedUserLabelMetadataRequest(new Request('https://fixture.test'+path,{method:'POST',body:'{}'}))).toThrow();
  });
  it.each(['absent','mismatch'] as const)('rejects %s current identity before the read port',async(context)=>{
    const f=fixture(context),response=await f.app.request(path);
    expect(response.status).not.toBe(200);
    expect(f.actorFor).not.toHaveBeenCalled();expect(f.read).not.toHaveBeenCalled();
  });
  it('rejects an actor mismatch and a denied explicit opt-in without returning metadata',async()=>{
    const mismatch=fixture('active',19),failed=await mismatch.app.request(path);
    expect(failed.status).not.toBe(200); expect(mismatch.read).not.toHaveBeenCalled();
    const denied=fixture('active',17,true),response=await denied.app.request(path);
    expect(response.status).not.toBe(200);expect(denied.read).toHaveBeenCalledTimes(1);
    expect(await response.json()).toEqual({status:400,msg:'no explicit grant',data:null});
  });
  it('registers one exact GET behind current auth and permission, with a separate pre-auth no-store guard',()=>{
    const source=readFileSync(new NodeURL('../src/routes/supplierapi.ts',import.meta.url),'utf8');
    const guard="supplierapiRoutes.use('/product/getUserLabel', SupplierOwnedUserLabels.privateResponse);";
    const get="supplierapiRoutes.get('/product/getUserLabel', SupplierOwnedUserLabels.catalog);";
    expect(source.split(guard)).toHaveLength(2);expect(source.split(get)).toHaveLength(2);
    expect(source.indexOf(guard)).toBeLessThan(source.indexOf('supplierapiRoutes.use("/*", supplierAuthMiddleware);'));
    expect(source.indexOf(get)).toBeGreaterThan(source.indexOf('supplierapiRoutes.use("/*", supplierPermissionMiddleware);'));
    expect(source.match(/supplierapiRoutes\.(?:get|post|put|patch|delete|head)\(['"]\/product\/getUserLabel(?:[^'"]*)['"]/gu)).toHaveLength(1);
    // Existing canonical selection permission and registration remain separate.
    expect(source).toContain("supplierapiRoutes.get('/product/user-label/catalog', SupplierController.productUserLabelCatalog);");
    expect(requiredSupplierPermissions('GET','/supplierapi/product/user-label/catalog')).toEqual(['supplier.product.view']);
    expect(requiredSupplierPermissions('POST','/supplierapi/product/user-label/catalog')).toBeNull();
    const implementation=readFileSync(new NodeURL('../src/services/supplier/SupplierOwnedUserLabelMetadata.ts',import.meta.url),'utf8');
    expect(implementation).toContain("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY");
    expect(implementation).toContain("assertSupplierProductLabelAuthority(db, supplierId, actor, 'GET', SUPPLIER_OWNED_USER_LABEL_METADATA_PATH)");
    expect(implementation).toContain('await assertOwnedUserLabelMetadataOptIn(db, supplierId, actor.id);');
    expect(implementation).not.toMatch(/\.(?:insert|update|delete|upsert)\(|storeProductRelation|userLabelRelation|lockOutProductLabels/u);
  });
});
