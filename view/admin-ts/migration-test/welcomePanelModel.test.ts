import { describe, expect, it } from 'vitest';
import { emptyWelcomeForm, formFromDetail, parseWelcomeForm, sameSelectedDetail, selectionBusy } from '../src/pages/operations/welcomePanelModel';
import type { WelcomeClientDetail, WelcomeClientState } from '@/utils/welcomeCrudProtocol';
import { normalizeWelcomeWriteBody } from '../../../workers-ts/src/services/work/WelcomeWriteContract';

const detail: WelcomeClientDetail = {
  version: 1, kind: 'welcome', welcomeId: 7, revision: 3, ownerDigest: 'a'.repeat(64),
  data: { type: 1, content: null, attachments: null, userids: ['u', 'u'], sort: 9 }, authorization: 'HOLD',
};
const state = (phase: WelcomeClientState['phase']): WelcomeClientState => ({ phase, detail: null, receipt: null, pending: null, error: null });

describe('welcome editor model', () => {
  it('shows historical null exactly and refuses to silently turn it into writable defaults', () => {
    const form = formFromDetail(detail);
    expect(form.content).toBe('null'); expect(form.attachments).toBe('null');
    expect(() => parseWelcomeForm(form)).toThrow('历史内容不是文字');
    form.content = '"explicit"';
    expect(() => parseWelcomeForm(form)).toThrow('历史附件不是对象或数组');
    form.attachments = '{}';
    expect(parseWelcomeForm(form)).toEqual({ type: 1, content: 'explicit', attachments: {}, userids: ['u', 'u'], sort: 9 });
    expect(detail.data.content).toBeNull(); expect(detail.data.attachments).toBeNull();
  });

  it('preserves ordered duplicate members and nested attachment values', () => {
    const form = emptyWelcomeForm();
    form.content = '"hello"'; form.userids = '["b","a","b"]';
    form.attachments = '[{"msgtype":"image","image":{"pic_url":"/a","media_id":""}}]';
    const body = parseWelcomeForm(form);
    expect(body.userids).toEqual(['b', 'a', 'b']);
    expect(body.attachments).toEqual([{ msgtype: 'image', image: { pic_url: '/a', media_id: '' } }]);
  });

  it('preserves numeric text and associative member values without coercion or filtering', () => {
    const form = emptyWelcomeForm();
    form.type = '"01"'; form.sort = '" 9 "'; form.content = '"hello"';
    form.userids = '{"first":"b","second":"a","third":"b"}';
    const body = parseWelcomeForm(form);
    expect(body.type).toBe('01'); expect(body.sort).toBe(' 9 ');
    expect(body.userids).toEqual({ first: 'b', second: 'a', third: 'b' });
    expect(Object.keys(body.userids)).toEqual(['first', 'second', 'third']);
    expect(JSON.stringify(body.userids)).toBe('{"first":"b","second":"a","third":"b"}');
    form.userids = '" member "';
    expect(parseWelcomeForm(form).userids).toBe(' member ');
  });

  it('passes preserved fields to the real candidate normalizer under an explicit identity filter', () => {
    const form = emptyWelcomeForm();
    form.type = '"1"'; form.sort = '"9"'; form.content = '"hello"';
    form.userids = '{"first":"b","second":"a","third":"b"}';
    const body = parseWelcomeForm(form);
    const normalized = normalizeWelcomeWriteBody(body, { filterString: (value: string) => value });
    expect(normalized).toEqual({ type: 1, content: 'hello', attachments: [], userids: ['b', 'a', 'b'], sort: 9 });
    expect(body).toEqual({ type: '1', content: 'hello', attachments: [], userids: { first: 'b', second: 'a', third: 'b' }, sort: '9' });
  });

  it('requires parseable JSON and rejects a non-string member instead of dropping it', () => {
    const form = emptyWelcomeForm(); form.attachments = '{';
    expect(() => parseWelcomeForm(form)).toThrow('字段不是有效 JSON');
    form.attachments = '[]'; form.userids = '["u",null]';
    expect(() => parseWelcomeForm(form)).toThrow('成员必须是字符串、字符串数组或字符串值对象');
    for (const value of ['null', 'false', '42', '{"first":"u","second":null}', '{"first":["u"]}']) {
      form.userids = value;
      expect(() => parseWelcomeForm(form)).toThrow('成员必须是字符串、字符串数组或字符串值对象');
    }
    form.userids = '[]';
    for (const value of ['null', 'true', '1.5', '{}', '[]']) {
      form.type = value;
      expect(() => parseWelcomeForm(form)).toThrow('类型和排序必须是整数或字符串');
      form.type = '0'; form.sort = value;
      expect(() => parseWelcomeForm(form)).toThrow('类型和排序必须是整数或字符串');
      form.sort = '0';
    }
  });

  it('never treats a different selected preview as the loaded detail', () => {
    expect(sameSelectedDetail(7, detail)).toBe(true);
    expect(sameSelectedDetail(8, detail)).toBe(false);
    expect(sameSelectedDetail(null, detail)).toBe(false);
  });

  it('keeps selection blocked on prepared, in-flight, unknown and invalidated states', () => {
    for (const phase of ['loading', 'prepared', 'submitting', 'uncertain', 'invalidated'] as const) expect(selectionBusy(state(phase))).toBe(true);
    expect(selectionBusy(state('ready'))).toBe(false);
    expect(selectionBusy({ ...state('ready'), pending: { operation: 'create', requestId: 'key', welcomeId: 0, expectedRevision: 0, attempts: 1 } })).toBe(true);
  });
});
