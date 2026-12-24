import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { migrateCategories } from '../scripts/ncl-categories.mjs';

test('platform NCL conversion protects references and other owners, and is atomic and idempotent', async () => {
  const db = new PGlite();
  const run = apply => db.transaction(tx => migrateCategories(async (sql, args) => (await tx.query(sql, args)).rows, apply));
  const tree = async () => (await db.query('SELECT id, cate_name FROM store_product_category ORDER BY sort DESC, id')).rows;
  try {
    await db.exec(`
      CREATE TABLE store_product_category (id serial PRIMARY KEY, pid int DEFAULT 0, level int DEFAULT 0,
        type int DEFAULT 0, relation_id int DEFAULT 0, cate_name text, sort int, add_time int, is_show int DEFAULT 1);
      CREATE TABLE store_product (cate_id text);
      CREATE TABLE store_product_relation (type int, relation_id int, relation_pid int);
      CREATE TABLE store_product_cate (cate_id int, cate_pid int);
      CREATE TABLE store_product_category_brand (cate_id int);
      CREATE TABLE store_coupon_issue (coupon_type int, category_id text, legacy_category_id int);
      CREATE TABLE store_coupon_template (scope_type int, category_id int);
      INSERT INTO store_product_category(id,pid,level,type,relation_id,cate_name,sort) VALUES
        (60,0,0,0,0,'电子产品',100),(70,60,1,0,0,'手机通讯',90),(99,0,0,2,7,'供应商分类',0);
    `);
    const original = await tree();
    await run(false);
    assert.deepEqual(await tree(), original);
    for (const [table, values] of [
      ['store_product', "('9, +070')"], ['store_product_relation','(1,500,60)'], ['store_product_cate','(70,60)'],
      ['store_product_category_brand','(60)'], ['store_coupon_issue',"(1,'0070',0)"], ['store_coupon_template','(1,70)'],
    ]) {
      await db.exec('INSERT INTO ' + table + ' VALUES ' + values);
      await assert.rejects(run(true), /references/);
      await db.exec('DELETE FROM ' + table);
      assert.deepEqual(await tree(), original);
    }
    await db.exec("UPDATE store_product_category SET cate_name='自定义' WHERE id=60");
    await assert.rejects(run(true), /Unrecognized/);
    await db.exec("UPDATE store_product_category SET cate_name='电子产品' WHERE id=60");
    await db.exec("INSERT INTO store_product VALUES ('1'), ('100')");
    await assert.rejects(run(true), /adopt unrelated references/);
    assert.deepEqual(await tree(), original);
    await db.exec("DELETE FROM store_product WHERE cate_id='100'");
    await run(true);
    const result = await tree();
    assert.equal(result.length, 46);
    assert.ok(result.slice(0,45).every(row => row.id > 99));
    assert.equal(result[0].cate_name, 'NCL 01 化学原料');
    assert.equal(result[44].cate_name, 'NCL 45 法律安保');
    assert.deepEqual(result[45], original[2]);
    await run(true);
    assert.deepEqual(await tree(), result);

    // Older databases lack the reusable template module but still issue coupons.
    await db.exec(`DROP TABLE store_coupon_template;
      DELETE FROM store_product_category WHERE type=0;
      INSERT INTO store_product_category(id,cate_name,sort) VALUES(60,'电子产品',100);
      INSERT INTO store_coupon_issue VALUES(1,'60',0);`);
    await assert.rejects(run(true), /references/);
    await db.exec('DELETE FROM store_coupon_issue');
    assert.match(await run(false), /Checked 1 seed/);
    assert.match(await run(true), /Replaced 1 seed/);
    assert.equal(await run(false), 'NCL already installed');
    assert.deepEqual((await tree())[45], original[2]);
  } finally { await db.close(); }
});
