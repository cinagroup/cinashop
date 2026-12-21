'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectSearchDiscoveryHistoricalInput } = require('./searchDiscoveryHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/checkout-pickup-store-proof-predecessors-20261204.json'));
if (sha(raw) !== '48f8b08069e2329e7092b9dcc5a5e8dc19a47c95ef2ba1d7cdc314cf440dbe6a') throw Error('Checkout pickup immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'checkout-pickup-store-proof-predecessors/v1' ||
    proof.predecessorCommit !== 'c490d969f6392fc6b71e997fd4f0c7ebd5fc3998' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Checkout pickup historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectCheckoutPickupHistoricalInput(file, source) {
  // Undo only the checkout SKU proof wiring before replaying the older reader.
  if(file==='workers-ts/test/integral-coupon-work-source-continuity.test.ts'){
    if(typeof source!=='string')throw Error('Checkout evidence complete current source differs');
    const currentBytes=Buffer.from(source,'utf8');
    if(!matches(currentBytes,{"bytes": 3575, "sha256": "dda5c9936410970c74963253801c6033b7172d343ca640f94b08d41777a043db", "gitBlobSha1": "47db7f5825ee960a4949d14a69ae0bceaf83c41b"}) ||
       decode(currentBytes)!==source)throw Error('Checkout evidence complete current source differs');
    const previousBytes=Buffer.concat([
      currentBytes.subarray(0,156),
      Buffer.from("import {projectIntegralCouponWorkHistoricalInput} from './helpers/providerHistoricalInputs';\n"),
      currentBytes.subarray(279,2798),
      Buffer.from("    const current=projectHomeCouponHistoricalInput(row.file,physical(row.file));expect(image(current)).toEqual(row.current);\n    const former=projectIntegralCouponWorkHistoricalInput(row.file,current);expect(image(former)).toEqual(row.predecessor);\n"),
      currentBytes.subarray(3354,3392),
      Buffer.from("    for(const invalid of [former,current+'\\n',current.slice(1)])expect(()=>projectIntegralCouponWorkHistoricalInput(row.file,invalid)).toThrow('complete current source differs');\n"),
      currentBytes.subarray(3565)
    ]);
    if(!matches(previousBytes,{"bytes": 3244, "sha256": "45cde4419f249ffbe34e79a054733786f113999e404a480b422af51279a9e94e", "gitBlobSha1": "3cd3634b5585fe19e526ccb4d8b05b448ea6301e"}))
      throw Error('Checkout evidence complete predecessor differs');
    source=decode(previousBytes);
  }
  source = projectSearchDiscoveryHistoricalInput(file, source);
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Checkout pickup complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Checkout pickup complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Checkout pickup inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Checkout pickup complete predecessor differs');
  return decode(predecessor);
}
module.exports={projectCheckoutPickupHistoricalInput};
