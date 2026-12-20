import { and, asc, count, desc, eq, ilike, inArray, ne, sql } from 'drizzle-orm';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { articleContent, systemArticle, systemLog, wechatKey, wechatMedia, wechatNewsCategory, wechatReply } from '@/models/schema';
import { normalizeReplyInput, WechatContentService, type NormalizedReplyInput } from '@/services/wechat/WechatContentService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { contentId, newsInput, newsQuery, publicWechatReference, replyInput, safeWechatBody } from './AdminLegacyWechatContentInput';

const groups = wechatNewsCategory;
const articles = systemArticle;
const missing = () => new NotFoundException('找不到可操作的本地图文');
const mismatch = () => new Error('本地微信内容回读不一致');
const localArticle = () => and(eq(articles.cid, 0), eq(articles.merId, 0), eq(articles.productId, 0),
  eq(articles.status, 1), eq(articles.isDel, 0), eq(articles.hide, 0));

// A malformed or cross-catalogue new_id must not admit an unrelated article.
// The count and page use the very same complete, unique membership predicate.
function eligible() {
  return and(inArray(groups.status, [0, 1]), sql`${groups.newId} ~ '^[1-9][0-9]{0,9}(,[1-9][0-9]{0,9}){0,7}$'`,
    sql`cardinality(string_to_array(${groups.newId}, ',')) = (
      SELECT count(DISTINCT a.id) FROM unnest(string_to_array(${groups.newId}, ',')) AS link(raw_id)
      INNER JOIN system_article a ON a.id=CASE WHEN link.raw_id ~ '^[1-9][0-9]{0,9}$' THEN link.raw_id::bigint END
      WHERE a.cid=0 AND a.mer_id=0 AND a.product_id=0 AND a.status=1 AND a.is_del=0 AND a.hide=0)`);
}
function info(row: typeof wechatNewsCategory.$inferSelect) {
  const articleIds = row.newId.split(',').map(id => contentId(id));
  const addTime = /^[0-9]{1,10}$/u.test(row.addTime) ? row.addTime : '';
  return { id: row.id, sort: row.sort, status: row.status, cateName: row.cateName, cate_name: row.cateName,
    newId: row.newId, new_id: row.newId, addTime, add_time: addTime, articleIds, articleCount: articleIds.length };
}
async function group(tx: DbClient, id: number, lock = false) {
  const query = tx.select().from(groups).where(and(eq(groups.id, id), eligible())).limit(1);
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw missing();
  const result = info(row);
  if (lock) {
    const members = await tx.select({ id: articles.id }).from(articles)
      .where(and(inArray(articles.id, result.articleIds), localArticle())).orderBy(asc(articles.id)).for('update', { noWait: true });
    if (members.length !== result.articleIds.length) throw missing();
  }
  return result;
}

export async function readLocalWechatNewsInSnapshot(tx: DbClient, id: number) {
  const category = await group(tx, id);
  const rows = await tx.select({ id: articles.id, title: articles.title, author: articles.author, synopsis: articles.synopsis,
    content: sql<string>`left(COALESCE(NULLIF(${articles.content}, ''), ${articleContent.content}, ''),200001)`,
    imageInput: articles.imageInput, url: articles.url, sort: articles.sort, status: articles.status })
    .from(articles).leftJoin(articleContent, eq(articles.id, articleContent.nid))
    .where(and(inArray(articles.id, category.articleIds), localArticle()));
  const byId = new Map(rows.map(row => [row.id, row]));
  const list = category.articleIds.map(articleId => {
    const row = byId.get(articleId);
    if (!row) throw missing();
    const image = publicWechatReference(row.imageInput);
    return { ...row, content: safeWechatBody(row.content), image_input: image ? [image] : [], url: publicWechatReference(row.url) };
  });
  return { ...category, articles: list };
}

/** The existing write path locks the group and every member before
 * comparing the snapshot. QR editor reads use the same source checks inside
 * their read-only transaction and must not request any row locks. */
async function checkReplySource(tx: DbClient, reply: NormalizedReplyInput, lock: boolean) {
  if (reply.type === 'text') return;
  if (reply.type === 'image' || reply.type === 'voice') {
    // Imported, permanent public references only. No provider fetch or provisioning.
    const rows = await tx.select({ path: wechatMedia.path }).from(wechatMedia)
      .where(and(eq(wechatMedia.type, reply.type), eq(wechatMedia.mediaId, String(reply.data.media_id)),
        eq(wechatMedia.temporary, 0))).limit(2);
    if (rows.length !== 1 || rows[0].path !== reply.data.src) throw new ValidateException('只支持匹配的本地永久素材');
    return;
  }
  const [source] = await tx.select({ id: groups.id }).from(groups).where(and(eligible(), eq(groups.status, 1),
    sql`split_part(${groups.newId}, ',', 1)=${String(reply.data.id)}`)).orderBy(asc(groups.id)).limit(1);
  if (!source) throw missing();
  if (lock) await group(tx, source.id, true);
  const item = (await readLocalWechatNewsInSnapshot(tx, source.id)).articles[0];
  const expected = normalizeReplyInput({ key: reply.keys, type: 'news', data: {
    id: item.id, title: item.title, synopsis: item.synopsis, image: item.imageInput, image_input: item.image_input, url: item.url,
  } });
  if (JSON.stringify(reply.data) !== JSON.stringify(expected.data)) throw new ValidateException('请重新选择图文组首篇文章');
}

export function verifyLocalWechatReplyInSnapshot(tx: DbClient, reply: NormalizedReplyInput) {
  return checkReplySource(tx, reply, false);
}

async function lockReply(tx: DbClient, id: number, next?: NormalizedReplyInput) {
  const [reply] = await tx.select({ id: wechatReply.id }).from(wechatReply)
    .where(and(eq(wechatReply.id, id), eq(wechatReply.hide, 0))).for('update', { noWait: true });
  if (!reply) throw new NotFoundException('回复不存在或不可编辑');
  const keys = await tx.select({ key: wechatKey.keys }).from(wechatKey).where(eq(wechatKey.replyId, id)).limit(21);
  const reserved = (key: string) => key === 'default' || key === 'subscribe';
  const old = keys.find(row => reserved(row.key));
  if (keys.length > 20 || (old ? keys.length !== 1 || next?.keys[0] !== old.key : next?.keys.some(reserved)))
    throw new ValidateException('不能改动保留回复的关键词或删除、切换该回复');
}

type Action = 'news-save' | 'news-delete' | 'reply-save' | 'reply-delete' | 'reply-status';
export class AdminLegacyWechatContentService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  private read<T>(work: (tx: DbClient) => Promise<T>) {
    assertAdminAuthoritySession(this.actor);
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT set_config('statement_timeout',
        LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true)`);
      await loadAdminAuthorityReadActor(tx, this.actor, 'wechat_content.view');
      const result = await work(tx);
      assertAdminAuthoritySession(this.actor);
      return result;
    }).catch(adminAuthorityWriteError);
  }

  private write<T extends { id: number }>(action: Action, work: (tx: DbClient, content: WechatContentService) => Promise<T>) {
    return withAdminAuthorityWriteTx(this.container, this.actor, 'wechat_content.manage', async tx => {
      // Same catalog locks as WechatContentService; take news before replies
      // when a keyword snapshot references a selected local article.
      if (action !== 'reply-delete') await tx.execute(sql`SELECT pg_advisory_xact_lock(47102)`);
      if (action.startsWith('reply')) await tx.execute(sql`SELECT pg_advisory_xact_lock(47101)`);
      const result = await work(tx, new WechatContentService(createContainerFromDb(tx)));
      const method = action.endsWith('save') ? 'POST' : action.endsWith('delete') ? 'DELETE' : 'PUT';
      const target = action.startsWith('news') ? 'news' : 'keyword';
      const summary = JSON.stringify({ operation: action, id: result.id });
      const [log] = await tx.insert(systemLog).values({ adminId: this.actor.id, path: '/adminapi/app/wechat/' + target,
        type: 'wechat_content', method, action: summary, addTime: Math.floor(Date.now() / 1000) }).returning({ action: systemLog.action });
      if (log?.action !== summary) throw mismatch();
      await loadAdminAuthorityLiveActor(tx, this.actor, 'wechat_content.manage');
      return result;
    });
  }

  newsList(params: URLSearchParams) {
    const query = newsQuery(params);
    return this.read(async tx => {
      const like = '%' + query.name.replace(/[\\%_]/gu, '\\$&') + '%';
      const where = and(eligible(), query.name ? ilike(groups.cateName, like) : undefined,
        query.status === undefined ? undefined : eq(groups.status, query.status));
      const [total] = await tx.select({ count: count() }).from(groups).where(where);
      const rows = (await tx.select().from(groups).where(where).orderBy(desc(groups.sort), desc(groups.id))
        .limit(query.limit).offset((query.page - 1) * query.limit)).map(info);
      const first = rows.length ? await tx.select({ id: articles.id, title: articles.title, synopsis: articles.synopsis })
        .from(articles).where(and(localArticle(), inArray(articles.id, rows.map(item => item.articleIds[0])))) : [];
      const byId = new Map(first.map(item => [item.id, item]));
      return { list: rows.map(row => ({ ...row, firstArticle: byId.get(row.articleIds[0]) ?? null })), count: total.count };
    });
  }

  newsDetail(raw: string | undefined, params: URLSearchParams) {
    if (params.size) throw new ValidateException('图文详情不接受查询参数');
    const id = contentId(raw);
    return this.read(async tx => ({ info: await readLocalWechatNewsInSnapshot(tx, id) }));
  }

  saveNews(body: Record<string, unknown>) {
    const input = newsInput(body);
    return this.write('news-save', async (tx, content) => {
      if (input.id) await group(tx, input.id, true);
      const result = await content.saveNews(body);
      const saved = await readLocalWechatNewsInSnapshot(tx, result.id);
      if (saved.newId !== result.articleIds.join(',') || saved.sort !== input.sort || saved.status !== input.status
        || saved.cateName !== input.articles[0].title || saved.articles.length !== input.articles.length
        || saved.articles.some((row, i) => {
          const expected = input.articles[i];
          return row.title !== expected.title || row.author !== expected.author || row.synopsis !== expected.synopsis
            || row.sort !== expected.sort || row.url !== expected.url || row.imageInput !== expected.imageInput ||
              row.content !== safeWechatBody(expected.content);
        })) throw mismatch();
      return result;
    });
  }

  deleteNews(raw: string | undefined) {
    const id = contentId(raw);
    return this.write('news-delete', async (tx, content) => {
      await group(tx, id, true);
      await content.deleteNews(id);
      if ((await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, id))).length) throw mismatch();
      return { id };
    });
  }

  saveReply(raw: string | undefined, body: Record<string, unknown>) {
    const id = contentId(raw, true), input = replyInput(body);
    return this.write('reply-save', async (tx, content) => {
      if (id) await lockReply(tx, id, input);
      await checkReplySource(tx, input, true);
      const result = await content.saveReply(id, body);
      const saved = await content.replyDetail(result.id);
      if (saved.hide !== 0 || saved.type !== input.type || saved.status !== input.status ||
        JSON.stringify(saved.data) !== JSON.stringify(input.data) || JSON.stringify(saved.keys) !== JSON.stringify(input.keys)) throw mismatch();
      return result;
    });
  }

  deleteReply(raw: string | undefined) {
    const id = contentId(raw);
    return this.write('reply-delete', async (tx, content) => {
      await lockReply(tx, id);
      await content.deleteReply(id);
      if ((await tx.select({ id: wechatReply.id }).from(wechatReply).where(eq(wechatReply.id, id))).length ||
        (await tx.select({ id: wechatKey.id }).from(wechatKey).where(eq(wechatKey.replyId, id)).limit(1)).length) throw mismatch();
      return { id };
    });
  }

  setReplyStatus(raw: string | undefined, status: string | undefined) {
    const id = contentId(raw);
    if (status !== '0' && status !== '1') throw new ValidateException('回复状态无效');
    return this.write('reply-status', async (tx, content) => {
      await lockReply(tx, id);
      if (status === '1') {
        const current = await content.replyDetail(id);
        const input = replyInput({ keys: current.keys, type: current.type, data: current.data });
        const overlap = await tx.select({ id: wechatKey.id }).from(wechatKey)
          .where(and(ne(wechatKey.replyId, id), inArray(wechatKey.keys, input.keys))).limit(1);
        if (overlap.length || input.keys.length !== current.keys.length) throw new ValidateException('关键词存在冲突');
        await checkReplySource(tx, input, true);
      }
      await content.setReplyStatus(id, status);
      const [saved] = await tx.select({ status: wechatReply.status }).from(wechatReply).where(eq(wechatReply.id, id));
      if (saved?.status !== Number(status)) throw mismatch();
      return { id };
    });
  }
}
