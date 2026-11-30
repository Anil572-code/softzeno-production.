import { BadRequestException } from "@nestjs/common";

/**
 * Outlet identities explicitly present on an authenticated operational request.
 * Multiple identities are possible on cross-outlet reporting and workflows.
 * Never authorize one outlet while silently ignoring another outletId.
 */
type OutletRequestLike = {
  headers?: Record<string, unknown>;
  params?: Record<string, unknown>;
  body?: Record<string, unknown> | null;
  query?: Record<string, unknown>;
};

function readIds(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => readIds(entry));
  }
  if (typeof value !== 'string') return [];
  const id = value.trim();
  return id ? [id] : [];
}

export function explicitOutletScopes(request: OutletRequestLike): string[] {
  const values: unknown[] = [
    request.headers?.['x-softzeno-outlet-id'],
    request.headers?.['x-outlet-id'],
    request.params?.outletId,
    request.body?.outletId,
    request.body?.selectedOutletId,
    request.query?.outletId,
    request.query?.selectedOutletId,
  ];
  const scopes = Array.from(new Set(values.flatMap(readIds)));
  // Guard against unbounded policy queries from malformed or hostile arrays.
  if (scopes.length > 8) {
    throw new BadRequestException({
      code: "TOO_MANY_OUTLET_CONTEXTS",
      message: "Too many outlet contexts were supplied in one request.",
    });
  }
  return scopes;
}
