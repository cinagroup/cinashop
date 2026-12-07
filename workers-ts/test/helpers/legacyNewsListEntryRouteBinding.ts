/** Exact historical-only D306 public news entry projection; managed alias behavior is unchanged. */
import {createHash} from 'node:crypto';
const raw='/pages/extension/news_list/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectLegacyNewsListEntryRoutes(current:ReadonlySet<string>):Set<string>{
 if(current.size!==181||hash(current)!=='0e05d114b20fffd9681afb8c18b34c05db3bcaca6727c770b0508b8eee296572'||!current.has(raw))
  throw Error('Legacy news list entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==180||hash(prior)!=='50528fef94374f74e36eb88711d80162740faafe7095fdb1e43c30434953dd4b')
  throw Error('Legacy news list entry complete predecessor registered routes differ');
 return prior;
}
