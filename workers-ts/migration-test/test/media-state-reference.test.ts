import {describe,it,expect} from 'vitest';
import {emptyState,transition,observe,type Identity,type State,type Outcome} from '../../src/MediaStateReference';
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
const id:Identity={holdId:'hold',eventId:9,corpId:'corp',index:0,authorHash:a,origin:'inline',sourceHash:a,kind:'image',sourceRef:'https://img',assetId:'asset',assetHash:b,credentialGeneration:'gen1'};
const ack:Outcome={kind:'ACK',type:'image',mediaId:'id1',createdAt:1000};
function prepared():State{return transition(emptyState(),{type:'prepare',requestId:'r',identity:id,trustedCurrent:id,commit:'ack'}).state;}
function marked():State{return transition(prepared(),{type:'mark',requestId:'r',markId:'m',current:id,assetHash:b,commit:'ack'}).state;}
function dispatched():State{return transition(marked(),{type:'dispatch',requestId:'r',markId:'m'}).state;}
function done(o:Outcome=ack):State{return transition(dispatched(),{type:'finish',requestId:'r',markId:'m',outcome:o,commit:'ack'}).state;}
describe('single-use source-bound media ledger reference',()=>{
 it('permits one mark and one dispatch, then gives only scoped unexpired ACK observation',()=>{
  const m=marked();expect(transition(m,{type:'mark',requestId:'r',markId:'m2',current:id,assetHash:b,commit:'ack'}).reply).toBe('held');
  const d=transition(m,{type:'dispatch',requestId:'r',markId:'m'});expect(d.reply).toBe('dispatch');
  expect(transition(d.state,{type:'dispatch',requestId:'r',markId:'m'}).reply).toBe('held');
  const f=transition(d.state,{type:'finish',requestId:'r',markId:'m',outcome:ack,commit:'ack'});expect(f.reply).toBe('recorded');
  expect(observe(f.state,id,1000)).toEqual({kind:'observed',mediaId:'id1',expiresAt:259900});
  expect(observe(f.state,id,259899).kind).toBe('observed');expect(observe(f.state,id,259900).kind).toBe('unavailable');
 });
 it('losing prepare ACK never reissues ready or bypasses source/credential drift',()=>{
  const p=transition(emptyState(),{type:'prepare',requestId:'r',identity:id,trustedCurrent:id,commit:'lost'});expect(p.reply).toBe('unknown_commit');
  expect(transition(p.state,{type:'prepare',requestId:'r',identity:id,trustedCurrent:id,commit:'ack'}).reply).toBe('recorded');
  expect(transition(p.state,{type:'mark',requestId:'r',markId:'m',current:id,assetHash:b,commit:'ack'}).reply).toBe('held');
  const changed={...id,credentialGeneration:'gen2'};expect(transition(p.state,{type:'prepare',requestId:'r2',identity:changed,trustedCurrent:changed,commit:'ack'}).reply).toBe('held');
 });
 it('losing mark ACK stores marker but issues no permit even on replay',()=>{
  const m=transition(prepared(),{type:'mark',requestId:'r',markId:'m',current:id,assetHash:b,commit:'lost'});
  expect(m.reply).toBe('unknown_commit');expect(transition(m.state,{type:'dispatch',requestId:'r',markId:'m'}).reply).toBe('held');
  expect(transition(m.state,{type:'mark',requestId:'r',markId:'m',current:id,assetHash:b,commit:'ack'}).reply).toBe('held');
 });
 it('rollback does not make a marker or an external effect',()=>{
  const p=prepared(),m=transition(p,{type:'mark',requestId:'r',markId:'m',current:id,assetHash:b,commit:'rollback'});
  expect(m.reply).toBe('rolled_back');expect(m.state).toBe(p);expect(transition(m.state,{type:'dispatch',requestId:'r',markId:'m'}).reply).toBe('rejected');
 });
 it('rejects changed source, asset and credential before mark and on observation',()=>{
  for(const current of [{...id,sourceHash:c,origin:'inherited' as const},{...id,assetHash:c},{...id,credentialGeneration:'gen2'},null]){
   expect(transition(prepared(),{type:'mark',requestId:'r',markId:'m',current,assetHash:b,commit:'ack'}).reply).toBe('held');expect(observe(done(),current,1001).kind).toBe('unavailable');
  }
 });
 it('UNKNOWN never yields cache or fresh permit, including changed keys',()=>{
  const s=done({kind:'UNKNOWN'});expect(observe(s,id,1001).kind).toBe('unavailable');
  expect(transition(s,{type:'prepare',requestId:'r2',identity:id,trustedCurrent:id,commit:'ack'}).reply).toBe('recorded');
  expect(transition(s,{type:'dispatch',requestId:'r',markId:'m'}).reply).toBe('held');
 });
 it('finish ACK loss permits identical historical receipt only, never dispatch again',()=>{
  const f=transition(dispatched(),{type:'finish',requestId:'r',markId:'m',outcome:ack,commit:'lost'});expect(f.reply).toBe('unknown_commit');
  expect(transition(f.state,{type:'finish',requestId:'r',markId:'m',outcome:ack,commit:'ack'}).reply).toBe('recorded');
  expect(transition(f.state,{type:'finish',requestId:'r',markId:'m',outcome:{kind:'UNKNOWN'},commit:'ack'}).reply).toBe('rejected');
  expect(transition(f.state,{type:'dispatch',requestId:'r',markId:'m'}).reply).toBe('held');
 });
 it('miniprogram must receive image ACK; a future or overflow timestamp is not usable',()=>{
  const mini={...id,kind:'miniprogram' as const};let s=transition(emptyState(),{type:'prepare',requestId:'r',identity:mini,trustedCurrent:mini,commit:'ack'}).state;
  s=transition(s,{type:'mark',requestId:'r',markId:'m',current:mini,assetHash:b,commit:'ack'}).state;s=transition(s,{type:'dispatch',requestId:'r',markId:'m'}).state;
  expect(transition(s,{type:'finish',requestId:'r',markId:'m',outcome:{kind:'ACK',type:'video',mediaId:'id',createdAt:1000},commit:'ack'}).reply).toBe('rejected');
  expect(transition(s,{type:'finish',requestId:'r',markId:'m',outcome:{kind:'ACK',type:'image',mediaId:'id',createdAt:2147224748},commit:'ack'}).reply).toBe('rejected');
  expect(observe(done(),id,999).kind).toBe('unavailable');
 });
 it('snapshots inputs rather than mutating caller identity',()=>{
  const mutable={...id},s=transition(emptyState(),{type:'prepare',requestId:'r',identity:mutable,trustedCurrent:mutable,commit:'ack'}).state;mutable.assetId='other';
  expect(s.record?.identity.assetId).toBe('asset');expect(Object.isFrozen(s.record?.identity)).toBe(true);
 });
});
