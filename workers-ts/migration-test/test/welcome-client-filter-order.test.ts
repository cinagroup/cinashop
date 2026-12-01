import { describe, it, expect } from 'vitest';
import { createWelcomeCrudClient, type WelcomeWireRequest } from '../../../view/admin-ts/src/utils/welcomeCrudProtocol';
import {pendingMemory,withReservation} from './welcome-pending-memory.fixture';
import { normalizeWelcomeWriteBody } from '../../src/services/work/WelcomeWriteContract';
import { emptyWelcomeForm, parseWelcomeForm } from '../../../view/admin-ts/src/pages/operations/welcomePanelModel';

const scope = 'a'.repeat(64);
const key = '01234567-89ab-4cde-8fab-0123456789ab';
const form = () => ({ type: 1, content: 'hello', attachments: [], userids: ['u'], sort: 0 });
async function capture(body: unknown) {
  const session = {}, store=pendingMemory();
  const calls: WelcomeWireRequest[] = [];
  const client = createWelcomeCrudClient({
    currentSession: () => session, newRequestId: () => key, newOwnerNonce: () => '12345678-9abc-4def-8abc-123456789abc', pendingStore: store, fingerprint: async () => 'c'.repeat(64),
    request: withReservation(async wire => {
      if (wire.path === '/work/welcome/recovery-context') return {httpStatus:200,headers:{},body:{status:200,msg:'ok',data:{version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'}}};
      calls.push(wire);
      if (wire.method === 'GET') return { httpStatus: 200, headers: {}, body: { status: 200, msg: 'ok', data: { version: 2, kind: 'welcome-context', scopeKey: scope, actorId:4, corpId:'corp', authorization: 'HOLD' } } };
      throw Error('unconfirmed fixture');
    },store),
  });
  await client.loadContext();
  client.prepareCreate(body);
  await expect(client.submit()).rejects.toThrow(/outcome_unknown/);
  return { raw: JSON.parse(calls[1]!.body!), client, calls };
}
describe('welcome client leaves configured filter order to the server', () => {
  it('transmits parsed member objects and numeric strings before trusted server filtering', async () => {
    const editor = emptyWelcomeForm();
    editor.content = '"hello"'; editor.type = '"REMOVE1"'; editor.sort = '"REMOVE9"';
    editor.userids = '{"first":"REMOVEb","second":"a","third":"REMOVEb"}';
    const body = parseWelcomeForm(editor);
    const { raw } = await capture(body);
    expect(raw).toEqual({ type: 'REMOVE1', content: 'hello', attachments: [], userids: { first: 'REMOVEb', second: 'a', third: 'REMOVEb' }, sort: 'REMOVE9' });
    expect(normalizeWelcomeWriteBody(raw, { filterString: value => value.replaceAll('REMOVE', '') }))
      .toEqual({ type: 1, content: 'hello', attachments: [], userids: ['b', 'a', 'b'], sort: 9 });
    expect(body.userids).toEqual({ first: 'REMOVEb', second: 'a', third: 'REMOVEb' });
    expect(body.type).toBe('REMOVE1'); expect(body.sort).toBe('REMOVE9');
    expect(() => normalizeWelcomeWriteBody(raw, { filterString: value => value })).toThrow('welcome_body_type');
  });
  it('sends raw oversized strings which the trusted server filter can shrink', async () => {
    const body = { ...form(), content: 'REMOVE'.repeat(501) + 'hello', userids: ['REMOVE'.repeat(20) + 'u'] };
    const { raw } = await capture(body);
    expect(raw).toEqual(body);
    const filtered = normalizeWelcomeWriteBody(raw, { filterString: value => value.replaceAll('REMOVE', '') });
    expect(filtered.content).toBe('hello');
    expect(filtered.userids).toEqual(['u']);
    expect(() => normalizeWelcomeWriteBody(raw, { filterString: value => value })).toThrow(/content_length/);
  });
  it.each(['', '0'])('does not preempt a configured replacement for %j', async content => {
    const { raw } = await capture({ ...form(), content });
    expect(raw.content).toBe(content);
    const filtered = normalizeWelcomeWriteBody(raw, { filterString: value => value === content ? 'replacement' : value });
    expect(filtered.content).toBe('replacement');
  });
  it('does not silently coerce explicit null fields before transmission', async () => {
    const body = { type: null, content: null, attachments: null, userids: null, sort: null };
    const { raw } = await capture(body);
    expect(raw).toEqual(body);
    const filtered = normalizeWelcomeWriteBody(raw, { filterString: value => value === '' ? 'default replacement' : value });
    expect(filtered).toMatchObject({ type: 0, content: 'default replacement', attachments: [], userids: [], sort: 0 });
  });
  it('keeps an invalid server result unresolved without a fresh key', async () => {
    const { raw, client, calls } = await capture({ ...form(), userids: ['x'.repeat(65)] });
    expect(() => normalizeWelcomeWriteBody(raw, { filterString: value => value })).toThrow(/userid/);
    expect(client.state().pending!.requestId).toBe(key);
    expect(() => client.prepareCreate(form())).toThrow(/outcome_unresolved/);
    await expect(client.retry()).rejects.toThrow(/outcome_unknown/);
    expect(calls[1]).toBe(calls[2]);
  });
});
