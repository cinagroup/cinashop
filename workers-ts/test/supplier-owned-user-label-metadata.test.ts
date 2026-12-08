import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import type { DbClient } from '@/lib/di';
import {
  assertOwnedUserLabelMetadataOptIn, ownedUserLabelMetadataGrantQuery, ownedUserLabelCategoryQuery, ownedUserLabelQuery,
  projectOwnedUserLabelMetadata, readOwnedUserLabelMetadataFromPort, type OwnedUserLabelCategoryRow,
  type OwnedUserLabelRow,
} from '@/services/supplier/SupplierOwnedUserLabelMetadata';

const supplierId = 7;
const group = (id: number, sort: number, name = `Group ${id}`): OwnedUserLabelCategoryRow =>
  ({ id, name, sort, type: 2, relationId: supplierId, ownerId: 0, group: 0 });
const label = (id: number, labelCate: number, name = `Label ${id}`): OwnedUserLabelRow =>
  ({ id, labelCate, name, relationId: supplierId, tagId: `tag-${id}`, type: 2 });
const categories = [group(10, 1), group(20, 2), group(30, 3)];
const labels = [label(2, 20), label(1, 20)];
const categoryDto = (id: number) => ({ id, value:id, label_cate:0, label_name:`Group ${id}`,
  label:`Group ${id}`, store_id:0, type:2 });
const childDto = (id:number) => ({ id, label_cate:20, label_name:`Label ${id}`, relation_id:supplierId,
  tag_id:`tag-${id}`,type:2,label:`Label ${id}`,value:id });

function syntheticPort(authorize: (call: number) => void = () => undefined,
  groups: readonly OwnedUserLabelCategoryRow[] = categories, rows: readonly OwnedUserLabelRow[] = labels) {
  const events:string[]=[];let checks=0;
  return { events, port:{
    authorize:vi.fn(async()=>{events.push('authority');authorize(++checks);}),
    categories:vi.fn(async()=>{events.push('category');return groups;}),
    labels:vi.fn(async()=>{events.push('label');return rows;}),
  }};
}

describe('independent tenant-owned user-label metadata DTO and trusted read sequence',()=>{
  it('returns only explicit old-name metadata and exact category grouping, independently of purchase-label availability',async()=>{
    const {events,port}=syntheticPort(undefined,
      [{...group(10,1),isShow:0},group(20,2),group(30,3)] as OwnedUserLabelCategoryRow[],
      [{...label(2,20),status:0,color:'not wire data',addTime:99},label(1,20)] as OwnedUserLabelRow[]);
    expect(await readOwnedUserLabelMetadataFromPort(supplierId,port)).toEqual([
      categoryDto(30),
      {...categoryDto(20),children:[childDto(1),childDto(2)]},
      {...categoryDto(10),children:[]},
    ]);
    expect(events).toEqual(['authority','category','label','authority']);
  });
  it('orders equal category priorities by descending ID and labels deterministically by ascending ID; no orphan leakage',()=>{
    expect(projectOwnedUserLabelMetadata(supplierId,[group(10,1),group(30,1),group(20,1)],
      [label(9,999),label(2,20),label(1,20)])).toEqual([
        categoryDto(30),{...categoryDto(20),children:[childDto(1),childDto(2)]},categoryDto(10),
      ]);
  });
  it('retains empty and orphan cases without inventing category relations',()=>{
    expect(projectOwnedUserLabelMetadata(supplierId,[],[label(1,99)])).toEqual([]);
    expect(projectOwnedUserLabelMetadata(supplierId,[group(20,2),group(10,1)],[])).toEqual([
      {...categoryDto(20),children:[]},{...categoryDto(10),children:[]},
    ]);
    expect(projectOwnedUserLabelMetadata(supplierId,[group(20,2)],[label(1,99)])).toEqual([categoryDto(20)]);
  });
  it.each([1,2])('refuses missing/revoked explicit live grant at authority checkpoint %i',async(deniedAt)=>{
    const {events,port}=syntheticPort(n=>{if(n===deniedAt)throw Error('not explicitly granted');});
    await expect(readOwnedUserLabelMetadataFromPort(supplierId,port)).rejects.toThrow('not explicitly granted');
    expect(events).toEqual(deniedAt===1?['authority']:['authority','category','label','authority']);
  });
  it('rejects a malformed supplier ID before any authorization or metadata query',async()=>{
    const {events,port}=syntheticPort();
    for(const id of [0,-1,1.5,2_147_483_648,NaN])
      await expect(readOwnedUserLabelMetadataFromPort(id,port)).rejects.toThrow();
    expect(events).toEqual([]);
  });
  it.each([
    [{...group(1,0),type:0}], [{...group(1,0),relationId:8}], [{...group(1,0),ownerId:3}],
    [{...group(1,0),group:2}], [{...group(1,0),name:null}], [{...group(1,0),sort:NaN}],
    [{...group(1,0),id:0}], [group(1,0),group(1,1)],
  ])('refuses malformed or foreign category rows %j',(...rows)=>{
    expect(()=>projectOwnedUserLabelMetadata(supplierId,rows as OwnedUserLabelCategoryRow[],[])).toThrow();
  });
  it.each([
    [{...label(1,20),type:0}], [{...label(1,20),relationId:8}], [{...label(1,20),labelCate:-1}],
    [{...label(1,20),tagId:'x'.repeat(65)}], [{...label(1,20),name:null}], [{...label(1,20),id:0}],
    [label(1,20),label(1,21)],
  ])('refuses malformed, duplicate, or other-tenant label rows %j',(...rows)=>{
    expect(()=>projectOwnedUserLabelMetadata(supplierId,[group(20,2)],rows as OwnedUserLabelRow[])).toThrow();
  });
  it('fails closed rather than returning an incomplete bounded catalog',async()=>{
    const manyGroups=Array.from({length:1001},(_,i)=>group(i+1,0));
    const manyLabels=Array.from({length:2001},(_,i)=>label(i+1,20));
    const groupsPort=syntheticPort(undefined,manyGroups,[]);
    await expect(readOwnedUserLabelMetadataFromPort(supplierId,groupsPort.port)).rejects.toThrow();
    expect(groupsPort.events).toEqual(['authority','category']);
    const labelsPort=syntheticPort(undefined,[group(20,0)],manyLabels);
    await expect(readOwnedUserLabelMetadataFromPort(supplierId,labelsPort.port)).rejects.toThrow();
    expect(labelsPort.events).toEqual(['authority','category','label','authority']);
    const large=Array.from({length:100},(_,i)=>label(i+1,20,'🧪'.repeat(255)));
    expect(()=>projectOwnedUserLabelMetadata(supplierId,[group(20,0)],large)).toThrow();
  });
});

describe('actual Drizzle SQL source for independent owned label metadata (no database)',()=>{
  // The proxy is a synthetic port only: it records the generated SQL and
  // supplies an explicit fixture result; no PostgreSQL/PGlite is created.
  function proxy(rows:unknown[][]=[]) {
    const statements:{text:string;params:unknown[]}[]=[];
    const db=drizzle(async(text,params)=>{statements.push({text,params});return{rows};}) as unknown as DbClient;
    return {db,statements};
  }
  it('requires an exact positive live numeric active role/menu tuple, not broad or primary authority',()=>{
    const {db,statements}=proxy();
    const query=ownedUserLabelMetadataGrantQuery(db,supplierId,17).toSQL();
    const normalized=query.sql.replace(/\s+/g,' ');
    for(const fragment of [
      'from "system_admin"','inner join "system_supplier"','inner join "system_role"','inner join "system_menus"',
      '"system_supplier"."id" = "system_admin"."relation_id"','"system_supplier"."is_show" =','"system_supplier"."is_del" =',
      '"system_role"."type" =','"system_role"."relation_id" =','"system_role"."status" =','"system_role"."id" > 0',
      'pg_catalog.string_to_array("system_admin"."roles",', 'pg_catalog.btrim(role_token.value) = "system_role"."id"::text',
      '"system_menus"."type" =','"system_menus"."auth_type" =','"system_menus"."access" =','"system_menus"."is_del" =',
      '"system_menus"."id" > 0','"system_menus"."methods" =','"system_menus"."api_url" in',
      'pg_catalog.string_to_array("system_role"."rules",','pg_catalog.btrim(menu_token.value) = "system_menus"."id"::text',
      '"system_admin"."id" =','"system_admin"."admin_type" =','"system_admin"."relation_id" =',
      '"system_admin"."status" =','"system_admin"."is_del" =','pg_catalog.cardinality','limit',
    ])expect(normalized,fragment).toContain(fragment);
    expect(query.params).toEqual([supplierId,1,0,4,supplierId,1,4,2,1,0,'GET',
      'product/getUserLabel','/supplierapi/product/getUserLabel',17,4,supplierId,1,0,1]);
    expect(normalized).not.toMatch(/admin_id|\blike\b|\blower\b|\bcoalesce\b|\bunion\b/iu);
    expect(statements).toHaveLength(0);
  });
  it('requires a positive exact query result and refuses absent, duplicate or corrupt grants',async()=>{
    const valid=proxy([[41]]);
    await expect(assertOwnedUserLabelMetadataOptIn(valid.db,supplierId,17)).resolves.toBeUndefined();
    expect(valid.statements).toHaveLength(1);
    for(const rows of [[],[[0]],[[null]],[[41],[42]]]){
      const invalid=proxy(rows);
      await expect(assertOwnedUserLabelMetadataOptIn(invalid.db,supplierId,17)).rejects.toThrow();
      expect(invalid.statements).toHaveLength(1);
    }
    const invalidId=proxy([[41]]);
    await expect(assertOwnedUserLabelMetadataOptIn(invalidId.db,supplierId,0)).rejects.toThrow();
    expect(invalidId.statements).toHaveLength(0);
  });
  it('reads only explicitly selected own type2 metadata with exact group scope, bounded limits, and no buy-label binding',()=>{
    const {db,statements}=proxy();
    const categories=ownedUserLabelCategoryQuery(db,supplierId).toSQL(), labels=ownedUserLabelQuery(db,supplierId).toSQL();
    expect(categories.sql).toContain('from "category"');
    for(const col of ['type','relation_id','owner_id','group'])expect(categories.sql).toContain(`"category"."${col}" =`);
    expect(categories.sql).toContain('order by "category"."sort" desc, "category"."id" desc');
    expect(categories.params).toEqual([2,supplierId,0,0,1001]);
    expect(categories.sql).not.toContain('"is_show"');
    expect(labels.sql).toContain('from "user_label"');
    expect(labels.sql).toContain('"user_label"."type" =');
    expect(labels.sql).toContain('"user_label"."relation_id" =');
    expect(labels.sql).toContain('order by "user_label"."id" asc');
    expect(labels.params).toEqual([2,supplierId,2001]);
    for(const unrelated of ['"status"','"color"','"add_time"','"sort"','store_product_relation','user_label_relation','select *'])
      expect(labels.sql).not.toContain(unrelated);
    expect(statements).toHaveLength(0);
  });
});
