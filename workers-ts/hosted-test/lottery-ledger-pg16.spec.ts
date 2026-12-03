import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Container, DbClient } from '../src/lib/di';
import { LotteryService } from '../src/services/activity/LotteryService';
import { AdminPointStatisticService, parsePointStatisticRange } from '../src/services/admin/AdminPointStatisticService';
import { V2UserCompatibilityService } from '../src/services/user/V2UserCompatibilityService';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Container;
let db: DbClient['$client'];
let service: LotteryService;
let uid: number;

beforeAll(async () => {
  container = await openHostedQrDatabase();
  db = container.db.$client;
  service = new LotteryService(container);
});
beforeEach(async () => {
  await db`TRUNCATE public.luck_lottery_record, public.luck_prize, public.luck_lottery, public.user_bill, public.user_money`;
  const [member] = await db`INSERT INTO public."user"(integral, now_money) VALUES (10, 8.01) RETURNING uid`;
  uid = member.uid;
});
afterAll(async () => { if (db) await db.end({timeout: 5}); });

async function activity(factor: 1 | 2) {
  const now = Math.floor(Date.now() / 1000);
  const [lottery] = await db`INSERT INTO public.luck_lottery(factor, factor_num, start_time, end_time, lottery_num, total_lottery_num)
    VALUES (${factor}, 3, ${now - 60}, ${now + 600}, 1, 1) RETURNING id`;
  const [prize] = await db`INSERT INTO public.luck_prize(lottery_id, type, name, num, chance, total)
    VALUES (${lottery.id}, ${factor + 1}, '奖品', ${factor === 1 ? '7' : '2.34'}, 1, -1) RETURNING id`;
  return { id: lottery.id as number, prizeId: prize.id as number };
}

describe.sequential('member lottery accounting on the migrated PG16 schema', () => {
  it('records both sides of a balance draw and credits only one of two competing historical claims', async () => {
    const { id, prizeId } = await activity(2);
    const drawn = await service.draw(uid, { id });
    expect(drawn.is_receive).toBe(1);
    const [record] = await db`INSERT INTO public.luck_lottery_record(uid, lottery_id, prize_id, type, prize_info)
      VALUES (${uid}, ${id}, ${prizeId}, 3, ${JSON.stringify({ id: prizeId, type: 3, num: '4.56' })}) RETURNING id`;
    await expect(service.receive(uid + 1, { id: record.id })).rejects.toThrow('中奖记录不存在');
    const claims = await Promise.allSettled([service.receive(uid, { id: record.id }), service.receive(uid, { id: record.id })]);
    expect(claims.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(claims.find(r => r.status === 'rejected')?.reason.message).toContain('已经领取成功');
    const ledger = new V2UserCompatibilityService(container);
    expect((await ledger.moneyList(uid, 1, {})).list).toMatchObject([
      { link_id: String(id), type: 'lottery_use', pm: 0, number: '3.00', balance: '5.01' },
    ]);
    expect((await ledger.moneyList(uid, 2, {})).list).toMatchObject([
      { link_id: String(prizeId), type: 'lottery_add', pm: 1, number: '4.56', balance: '11.91' },
      { link_id: String(prizeId), type: 'lottery_add', pm: 1, number: '2.34', balance: '7.35' },
    ]);
    expect(await db`SELECT now_money FROM public."user" WHERE uid=${uid}`).toEqual([{ now_money: '11.91' }]);
    expect(await db`SELECT is_receive FROM public.luck_lottery_record WHERE uid=${uid} ORDER BY id`).toEqual([
      { is_receive: 1 }, { is_receive: 1 },
    ]);
    expect(await db`SELECT id FROM public.user_bill WHERE uid=${uid}`).toHaveLength(0);
  });

  it('rolls back the draw, receipt, balance and debit if PostgreSQL rejects the credit', async () => {
    const { id } = await activity(2);
    await db`ALTER TABLE public.user_money ADD CONSTRAINT fixture_reject_lottery_add CHECK (type <> 'lottery_add')`;
    try {
      await expect(service.draw(uid, { id })).rejects.toThrow();
      expect(await db`SELECT now_money FROM public."user" WHERE uid=${uid}`).toEqual([{ now_money: '8.01' }]);
      expect(await db`SELECT id FROM public.user_money WHERE uid=${uid}`).toHaveLength(0);
      expect(await db`SELECT id FROM public.luck_lottery_record WHERE uid=${uid}`).toHaveLength(0);
    } finally {
      await db`ALTER TABLE public.user_money DROP CONSTRAINT fixture_reject_lottery_add`;
    }
    await expect(service.draw(uid, { id })).resolves.toMatchObject({ is_receive: 1 });
  });

  it('accounts for a capped integral draw once and reports PHP, current and earlier Worker history together', async () => {
    const { id, prizeId } = await activity(1);
    const draws = await Promise.allSettled([service.draw(uid, { id }), service.draw(uid, { id })]);
    expect(draws.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(draws.find(r => r.status === 'rejected')?.reason.message).toContain('当天抽奖次数已用完');
    expect(await db`SELECT type, event_key, pm, link_id, number, balance FROM public.user_bill WHERE uid=${uid} ORDER BY id`).toEqual([
      { type: 'lottery_use', event_key: 'lottery_use_integral', pm: 0, link_id: String(id), number: '3.00', balance: '7.00' },
      { type: 'lottery_add', event_key: 'lottery_give_integral', pm: 1, link_id: String(prizeId), number: '7.00', balance: '14.00' },
    ]);
    const now = Math.floor(Date.now() / 1000);
    await db`INSERT INTO public.user_bill(uid, category, type, event_key, pm, number, add_time) VALUES
      (${uid}, 'integral', 'lottery_use', '', 0, 2, ${now}),
      (${uid}, 'integral', 'lottery_add', '', 1, 5, ${now}),
      (${uid}, 'integral', 'lottery_use_integral', 'lottery_use_integral', 0, 11, ${now}),
      (${uid}, 'integral', 'lottery_give_integral', 'lottery_give_integral', 1, 13, ${now}),
      (${uid}, 'integral', 'lottery_give_integral', '', 1, 100, ${now}),
      (${uid}, 'integral', 'lottery_use_integral', 'lottery_use_integral', 1, 100, ${now}),
      (${uid}, 'now_money', 'lottery_give_integral', 'lottery_give_integral', 1, 100, ${now})`;
    const report = new AdminPointStatisticService(container);
    const range = parsePointStatisticRange('', now);
    expect((await report.channel(range)).list.find(row => row.name === '九宫格抽奖')).toMatchObject({ value: 25 });
    expect((await report.type(range)).list.find(row => row.name === '九宫格抽奖')).toMatchObject({ value: 16 });
  });
});

it('pages the signed owner’s winning records by original event time and preserves the prize captured at draw', async () => {
  const { id, prizeId } = await activity(1);
  const other = await db`INSERT INTO public."user" DEFAULT VALUES RETURNING uid`;
  async function record(owner: number, eventTime: number, type = 2, prizeInfo: string | null = null) {
    const [row] = await db`INSERT INTO public.luck_lottery_record(uid, lottery_id, prize_id, type, prize_info, add_time)
      VALUES (${owner}, ${id}, ${prizeId}, ${type}, ${prizeInfo}, ${eventTime}) RETURNING id`;
    return Number(row.id);
  }

  const recent = await record(uid, 200);
  const newestTie = await record(uid, 200, 2, '{"name":"开奖时的奖品"}');
  const older = await record(uid, 100);
  await record(uid, 300, 1);
  await record(other[0].uid, 400);
  await db`UPDATE public.luck_lottery_record SET is_receive = 1, receive_time = 646790400 WHERE id = ${newestTie}`;
  const first = await service.records(uid, { page: '1', limit: '2', uid: String(other[0].uid) });
  expect(first).toMatchObject([
    { id: newestTie, uid, prize: { name: '开奖时的奖品' }, prize_info: { name: '开奖时的奖品' },
      is_receive: 1, receive_time: '1990-07-01 09:00:00', add_time: 200 },
    { id: recent, uid, prize: { id: prizeId, name: '奖品' }, prize_info: null,
      receive_time: '', deliver_time: '', add_time: 200 },
  ]);
  expect((await service.records(uid, { page: '2', limit: '2' })).map(item => item.id)).toEqual([older]);
  expect(await service.records(uid, { page: '3', limit: '2' })).toEqual([]);
});

describe.sequential('legacy lottery details and cost admission', () => {
  it('keeps activity caps distinct from available draws and orders public and member winners by recorded time', async () => {
    const { id, prizeId } = await activity(1);
    await db`UPDATE public.luck_lottery SET name='旧活动',lottery_num=2,total_lottery_num=10,
      user_level='[1,2]',user_label='[3]',is_all_record=1,is_personal_record=1 WHERE id=${id}`;
    const [other] = await db`INSERT INTO public."user" (nickname) VALUES ('另一会员') RETURNING uid`;
    const [first] = await db`INSERT INTO public.luck_lottery_record
      (uid,lottery_id,prize_id,type,add_time,receive_time,receive_info)
      VALUES (${uid},${id},${prizeId},2,1704038460,1704038520,'{"address":"PRIVATE_CLAIM"}') RETURNING id`;
    const [laterIdOlderTime] = await db`INSERT INTO public.luck_lottery_record
      (uid,lottery_id,prize_id,type,add_time) VALUES (${uid},${id},${prizeId},2,1704038400) RETURNING id`;
    const [otherWinner] = await db`INSERT INTO public.luck_lottery_record
      (uid,lottery_id,prize_id,type,add_time) VALUES (${other.uid},${id},${prizeId},2,1704038490) RETURNING id`;
    await db`INSERT INTO public.luck_lottery_record
      (uid,lottery_id,prize_id,type,add_time) VALUES (${uid},${id},${prizeId},1,1704038510)`;

    const info = await service.info(uid, 1);
    expect(info).toMatchObject({
      id,lottery_num:3,total_lottery_num:10,todayCount:2,totalCount:7,
      lottery: {
        id,name:'旧活动',factor:1,factor_num:3,lottery_num:2,total_lottery_num:10,
        user_level:[1,2],user_label:[3],
        prize:[{id:prizeId,type:2,name:'奖品',image:'',prompt:''}],
      },
      all_record:[
        {id:otherWinner.id,uid:other.uid,lottery_id:id,prize_id:prizeId,add_time:'2024-01-01 00:01'},
        {id:first.id,uid,lottery_id:id,prize_id:prizeId,add_time:'2024-01-01 00:01',receive_time:'2024-01-01 00:02:00'},
        {id:laterIdOlderTime.id,uid,add_time:'2024-01-01 00:00',receive_time:''},
      ],
      user_record:[{id:first.id},{id:laterIdOlderTime.id}],
    });
    expect(JSON.stringify(info)).not.toContain('PRIVATE_CLAIM');
    const nested = (info as {lottery:{prize:object[]}}).lottery;
    expect(Object.keys(nested.prize[0]).sort()).toEqual(['id','image','name','prompt','type']);
  });

  it.each([
    [1,0], [1,-2], [2,0], [2,-2],
  ] as const)('does not debit or create lottery records for factor %s with cost %s', async (factor,cost) => {
    const {id} = await activity(factor);
    await db`UPDATE public.luck_lottery SET factor_num=${cost} WHERE id=${id}`;
    expect(await service.info(uid,factor)).toMatchObject({lottery_num:0,lottery:{factor_num:cost}});
    await expect(service.draw(uid,{id})).rejects.toThrow(/积分不足|余额不足/u);
    expect(await db`SELECT integral,now_money FROM public."user" WHERE uid=${uid}`).toEqual([{integral:10,now_money:'8.01'}]);
    expect(await db`SELECT id FROM public.user_money WHERE uid=${uid}`).toEqual([]);
    expect(await db`SELECT id FROM public.user_bill WHERE uid=${uid}`).toEqual([]);
    expect(await db`SELECT id FROM public.luck_lottery_record WHERE uid=${uid}`).toEqual([]);
  });
});
