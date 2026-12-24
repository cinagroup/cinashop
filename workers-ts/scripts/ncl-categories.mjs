// Existing installations only. Run with NCL_DATABASE_URL set and --check or --apply.
// Category primary keys are database identities, never Nice class numbers.
import ncl from '../../view/common/ncl.json' with { type: 'json' };
import postgres from 'postgres';

const labels = Object.keys(ncl.classes).sort().map(code => 'NCL ' + code + ' ' + ncl.classes[code]);
const demoRoots = ['电子产品','服装','食品生鲜','美妆个护','家居日用','运动户外'];
const demoChildren = ['手机通讯','电脑办公','影音娱乐','男装','女装','童装','休闲零食','粮油调味','水果蔬菜',
  '面部护肤','彩妆香水','洗护用品','厨房用品','收纳整理','床上用品','运动服饰','健身器材','户外装备'];
function seeded(row) {
  const index = row.id - 70;
  return (row.id >= 60 && row.id <= 65 && row.pid === 0 && row.level === 0 && row.cate_name === demoRoots[row.id - 60])
    || (index >= 0 && index < demoChildren.length && row.pid === 60 + Math.floor(index / 3)
      && row.level === 1 && row.cate_name === demoChildren[index]);
}

const tree = 'SELECT id, pid, level, cate_name, is_show FROM store_product_category WHERE type=0 AND relation_id=0 ORDER BY sort DESC, id DESC';
const complete = rows => rows.length === 45 && rows.every((row, i) => row.pid === 0 && row.level === 0 &&
  row.is_show === 1 && row.cate_name === labels[i]);

// The caller supplies a transaction. Reject unknown rows and references instead of
// guessing a new class for a product, rewriting a coupon, or orphaning a child.
export async function migrateCategories(query, apply) {
  await query('SET LOCAL search_path = pg_catalog, public');
  await query("SET LOCAL lock_timeout = '2s'");
  await query("SET LOCAL statement_timeout = '10s'");
  await query('SELECT pg_advisory_xact_lock(731703, 0)');
  // Installations predating reusable coupon templates have issued coupons only.
  // A permission failure or a malformed table still aborts the transaction.
  const hasTemplates = async () => (await query(
    "SELECT to_regclass('public.store_coupon_template') IS NOT NULL AS present"
  ))[0].present;
  const templates = await hasTemplates();
  await query(`LOCK TABLE store_product_category, store_product, store_product_relation,
    store_product_cate, store_product_category_brand, store_coupon_issue${templates ? ', store_coupon_template' : ''}
    IN SHARE ROW EXCLUSIVE MODE`);
  const before = await query(tree);
  if (complete(before)) return 'NCL already installed';
  if (!before.every(seeded)) throw Error('Unrecognized platform categories require explicit mapping');
  const ids = before.map(row => row.id);
  // Include legacy CSV fields, retired products, both sides of the parent relation and coupon scopes.
  const referenced = async keys => {
    if (!keys.length) return false;
    const [result] = await query(`WITH ids AS (SELECT value::int AS id FROM jsonb_array_elements_text($1::text::jsonb)),
      tokens AS (
        SELECT unnest(string_to_array(cate_id, ',')) AS token FROM store_product
        UNION ALL SELECT unnest(string_to_array(category_id, ',')) FROM store_coupon_issue WHERE coupon_type=1
      )
      SELECT EXISTS(
        SELECT 1 FROM tokens WHERE btrim(token) <> '' AND
          (btrim(token) !~ '^[+]?[0-9]+$' OR ltrim(btrim(token), '+0') IN (SELECT id::text FROM ids))
        UNION ALL SELECT 1 FROM store_product_category WHERE pid IN (SELECT id FROM ids) AND id NOT IN (SELECT id FROM ids)
        UNION ALL SELECT 1 FROM store_product_relation WHERE type=1 AND
          (relation_id IN (SELECT id FROM ids) OR relation_pid IN (SELECT id FROM ids))
        UNION ALL SELECT 1 FROM store_product_cate WHERE cate_id IN (SELECT id FROM ids) OR cate_pid IN (SELECT id FROM ids)
        UNION ALL SELECT 1 FROM store_product_category_brand WHERE cate_id IN (SELECT id FROM ids)
        UNION ALL SELECT 1 FROM store_coupon_issue WHERE coupon_type=1 AND legacy_category_id IN (SELECT id FROM ids)
        ${templates ? 'UNION ALL SELECT 1 FROM store_coupon_template WHERE scope_type=1 AND category_id IN (SELECT id FROM ids)' : ''}
      ) AS used`, [JSON.stringify(keys)]);
    return result.used;
  };
  if (await referenced(ids)) throw Error('Existing category references require explicit mapping');
  if (!apply) return 'Checked ' + ids.length + ' seed categories for replacement with 45 NCL classes';
  // Earlier seed scripts inserted IDs 60–87 without advancing the sequence.
  // Only move it forward. Don't give an old link (or a demo product with
  // cate_id=1) a new meaning. nextval may leave harmless gaps on rollback.
  await query(`DO $ncl$
    DECLARE
      seq regclass := pg_get_serial_sequence('store_product_category', 'id')::regclass;
      last_id bigint := (SELECT greatest(87, max(id)) FROM store_product_category);
    BEGIN
      IF seq IS NULL THEN RAISE EXCEPTION 'Missing category sequence'; END IF;
      FOR step IN 1..1000 LOOP
        IF nextval(seq) >= last_id THEN RETURN; END IF;
      END LOOP;
      RAISE EXCEPTION 'Category sequence needs maintenance';
    END $ncl$`);
  const added = await query(`INSERT INTO store_product_category (cate_name, sort, add_time)
    SELECT value, 46 - ord::int, extract(epoch from now())::int
    FROM jsonb_array_elements_text($1::text::jsonb) WITH ORDINALITY AS classes(value, ord)
    ORDER BY ord RETURNING id`, [JSON.stringify(labels)]);
  if (await referenced(added.map(row => row.id))) throw Error('New IDs would adopt unrelated references');
  const removed = await query(`DELETE FROM store_product_category WHERE type=0 AND relation_id=0 AND
    id IN (SELECT value::int FROM jsonb_array_elements_text($1::text::jsonb)) RETURNING id`, [JSON.stringify(ids)]);
  if (removed.length !== ids.length || !complete(await query(tree))) throw Error('Unexpected replacement result');
  if (templates !== await hasTemplates()) throw Error('Coupon schema changed during migration');
  return 'Replaced ' + ids.length + ' seed categories with 45 NCL classes';
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (!process.env.NCL_DATABASE_URL || !['--check','--apply'].includes(mode)) throw Error('Set NCL_DATABASE_URL and specify --check or --apply');
  const db = postgres(process.env.NCL_DATABASE_URL, { max: 1 });
  try {
    console.log(await db.begin(tx => migrateCategories((sql, args) => tx.unsafe(sql, args), mode === '--apply')));
  } finally { await db.end(); }
}
