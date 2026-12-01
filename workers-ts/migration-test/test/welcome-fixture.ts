import {normalizeChannelCodeAuthor} from '../../src/services/work/EnterpriseWechatChannelCodeContract';
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
function canonical(v:any):string {if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v && typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
const operationId='11111111-1111-4111-8111-111111111111',leaseToken='22222222-2222-4222-8222-222222222222';
export async function fixture(kind:'CREATE'|'UPDATE'='CREATE') {
 const author=normalizeChannelCodeAuthor({name:'confirmed',cate_id:1,label_id:['oldtag'],reserve_userid:['reserve'],userids:['alice'],skip_verify:1,welcome_words:{text:{content:'old welcome'},attachments:[]}});
 const channelId=7,revision=kind==='CREATE'?1:2;
 const wire=kind==='CREATE'?{type:2,scene:2,skip_verify:true,state:'channelCode-7',user:['alice'],party:[]}:{config_id:'cfg',skip_verify:true,state:'channelCode-7',user:['alice'],party:[]};
 const wireText=JSON.stringify(wire),authorText=canonical({version:1,author}),desiredText=canonical({version:1,corpId:'corpA',channelId,desiredRevision:revision,wireText});
 const result=kind==='CREATE'?{config_id:'cfg',qr_code:'https://example.test/q'}:{config_id:'cfg'};
 const resultText=JSON.stringify(result),outcome={kind:'ACKNOWLEDGED',result},outcomeText=JSON.stringify(outcome);
 const [authorHash,desiredHash,payloadHash,resultHash,outcomeHash]=await Promise.all([authorText,desiredText,wireText,resultText,outcomeText].map(hash));
 return {event:{eventId:42,eventKey:'a'.repeat(64),corpId:'corpA',state:'channelCode-7',receivedTime:1000,changeType:'add_external_contact'},now:1010,
   binding:{corpId:'corpA',channelId,state:'ACTIVE',ownedConfigId:'cfg',appliedRevision:revision,appliedHash:desiredHash,appliedResult:result,appliedResultHash:resultHash,desiredRevision:revision,configFingerprint:'c'.repeat(64),credentialFingerprint:'d'.repeat(64)},
   appliedOperations:[{operationId,corpId:'corpA',channelId,kind,source:'ADMIN',status:'SUCCEEDED',authorRevision:revision,desiredRevision:revision,desiredHash,authorHash,payloadHash,
     authorText,desiredText,resultText,resultHash,outcomeText,outcomeHash,everUnknown:false,attemptCount:1,configFingerprint:'c'.repeat(64),credentialFingerprint:'d'.repeat(64),attempt:{operationId,channelId,corpId:'corpA',attemptNo:1,leaseToken,phase:'CONTACT_WAY',outcome:'ACKNOWLEDGED',requestHash:'b'.repeat(64),receiptHash:outcomeHash,receipt:outcome,startedAt:900,dispatchedAt:901,completedAt:902,configFingerprint:'c'.repeat(64),credentialFingerprint:'d'.repeat(64)}}]};
}
