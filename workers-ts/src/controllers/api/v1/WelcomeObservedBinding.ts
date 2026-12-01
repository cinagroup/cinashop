import type {Hono,MiddlewareHandler} from 'hono';
import type {Env,AppVariables} from '@/env';
import {observeWelcomeAssembly,prepareObservedFilter,type TrustedCompatibilityFilter} from '@/services/work/WelcomeTrustedAssembly';
import {authorizeWelcomeContext} from '@/services/work/AuthorizeWelcomeContext';
import {readWelcome,writeWelcome} from '@/services/work/EnterpriseWechatWelcomeCrudGateway';
import {registerBoundWelcomeCrudRoutes} from './WelcomeBoundHttp';
import {listWelcome,type WelcomePaginationPolicy} from '@/services/work/WelcomeListGateway';
import {observeRecoveryCorp,recoveryContext,readWelcomeOutcome} from '@/services/work/WelcomeOutcomeGateway';
import {registerWelcomeOutcomeRoutes} from './WelcomeOutcomeHttp';
import {registerWelcomeReservationRoutes} from './WelcomeReservationHttp';
import {discoverWelcomeReservation,reserveWelcomeRequest,settleWelcomeReservation} from '@/services/work/WelcomeReservationGateway';
/** Concrete source assembly only. Not invoked by the current application.
 * Commission the real auth middleware, full PHP-compatible filter engine,
 * same-transaction config/all-writer discipline and original gates first.
 * Observations/tags/brands are not authority or native transaction evidence. */
/** Can be mounted independently when the writer/filter compatibility engine is unavailable. */
export function registerObservedWelcomeRecoveryCandidate(router:Hono<{Bindings:Env;Variables:AppVariables}>,adminAuth:MiddlewareHandler<{Bindings:Env;Variables:AppVariables}>):void {
 registerWelcomeOutcomeRoutes(router,{adminAuth,resolveRecoveryCorp:async c=>observeRecoveryCorp(c.get('container')),recoveryContext,readOutcome:readWelcomeOutcome});
 registerWelcomeReservationRoutes(router,{adminAuth,resolveRecoveryCorp:async c=>observeRecoveryCorp(c.get('container')),discoverReservation:discoverWelcomeReservation,reserveRequest:reserveWelcomeRequest,settleReservation:settleWelcomeReservation});
}
export function registerObservedWelcomeCandidate(
 router:Hono<{Bindings:Env;Variables:AppVariables}>,
 adminAuth:MiddlewareHandler<{Bindings:Env;Variables:AppVariables}>,
 compatibility:TrustedCompatibilityFilter,
 pagination:WelcomePaginationPolicy,
):void {
 if(!compatibility||typeof compatibility.compile!=='function')throw Error('welcome_compatibility_filter_unavailable');
 registerWelcomeOutcomeRoutes(router,{adminAuth,resolveRecoveryCorp:async c=>observeRecoveryCorp(c.get('container')),recoveryContext,readOutcome:readWelcomeOutcome});
 registerBoundWelcomeCrudRoutes(router,{
  adminAuth,
  resolveRecoveryCorp:async c=>observeRecoveryCorp(c.get('container')),
  discoverReservation:discoverWelcomeReservation,
  reserveRequest:reserveWelcomeRequest,
  settleReservation:settleWelcomeReservation,
  resolveScope:async c=>observeWelcomeAssembly(c.get('container')),
  contextKey:scope=>scope.scopeKey,
  contextCorp:scope=>scope.corpId,
  authorizeContext:authorizeWelcomeContext,
  readWelcome,
  listWelcome:(c,container,scope,query)=>listWelcome(c,container,scope,query,compatibility,pagination),
  writeWelcome:(c,container,scope,command)=>writeWelcome(c,container,scope,command,prepareObservedFilter(scope,compatibility)),
 });
}
