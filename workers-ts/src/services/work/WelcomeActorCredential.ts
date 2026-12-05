import type {AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
/** Server-only credential-epoch consistency. It is not a human identity
 * issuer, an HMAC, or a guarantee that a recycled ID cannot share a hash. */
export async function welcomeActorCredential(actor:AdminAuthorityActor):Promise<string>{
 if(!Number.isSafeInteger(actor.id)||actor.id<1||typeof actor.authVersion!=='string'||!actor.authVersion)throw Error('welcome_actor_credential_invalid');
 const bytes=new TextEncoder().encode(`welcome-actor-credential:v1\0${actor.id}\0${actor.authVersion}`);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
