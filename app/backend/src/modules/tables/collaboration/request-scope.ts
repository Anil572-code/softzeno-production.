import { DraftError, Scope, validId } from './draft-protocol';
/** Identity comes only from the existing authenticated session; outlet from one explicit header. */
export function requestScope(request:{user?:unknown;headers?:Record<string,unknown>;query?:unknown},areaId:string):Scope {
  const user = request.user as {id?:unknown;businessId?:unknown;role?:unknown} | undefined;
  const headers = request.headers ?? {};
  const outlet = headers['x-softzeno-outlet-id'];
  const alternate = headers['x-outlet-id'];
  const query = request.query;
  if (!user || !['OWNER','MANAGER'].includes(String(user.role)) || !validId(user.id) || !validId(user.businessId) || !validId(outlet) || (alternate!==undefined && alternate!==outlet) || !validId(areaId) || (query!==undefined && (!query || typeof query!=='object' || Array.isArray(query) || Object.keys(query).length))) throw new DraftError('INVALID_SCOPE');
  return {businessId:user.businessId, actorId:user.id, outletId:outlet, areaId};
}
