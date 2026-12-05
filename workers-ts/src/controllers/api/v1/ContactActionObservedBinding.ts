import type {Hono,MiddlewareHandler} from 'hono';
import type {Env,AppVariables} from '@/env';
import {observeContactActionScope,listContactActions,readContactActionContext} from '@/services/work/ContactActionReadGateway';
import {discoverActionReservation,reserveActionDecision,settleActionReservation,readActionOutcome,writeActionDecision} from '@/services/work/ContactActionDecisionGateway';
import {registerContactActionReadRoutes} from './ContactActionReadHttp';
import {registerContactActionDecisionRoutes} from './ContactActionDecisionHttp';
import {registerContactActionHistoryRoutes} from './ContactActionHistoryHttp';
import {readContactActionHistory} from '@/services/work/ContactActionHistoryGateway';

type App={Bindings:Env;Variables:AppVariables};
/** Concrete, uninstalled candidate assembly. The selected trusted HTTP boundary
 * supplies real adminAuth and container. Gateway checks are mandatory: no caller
 * override for actor, corp, credential, authority or SQL implementation exists.
 * Replaces legacy action registration only after the original commissioning
 * gates; this function is not called by the production router. */
export function registerObservedContactActionCandidate(router:Hono<App>,adminAuth:MiddlewareHandler<App>):void {
 registerContactActionHistoryRoutes(router,{adminAuth,readHistory:readContactActionHistory});
 registerContactActionReadRoutes(router,{adminAuth,resolveScope:async c=>observeContactActionScope(c.get('container')),list:listContactActions,context:readContactActionContext});
 registerContactActionDecisionRoutes(router,{adminAuth,discover:discoverActionReservation,reserve:reserveActionDecision,settle:settleActionReservation,outcome:readActionOutcome,write:writeActionDecision});
}
