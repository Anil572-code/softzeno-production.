import { BadRequestException } from '@nestjs/common';
import { Request } from 'express';

function firstString(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === 'string' && first.trim() ? first.trim() : undefined;
  }
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function requireSelectedOutletId(req: Request): string {
  const outletId =
    firstString(req.headers?.['x-softzeno-outlet-id']) ||
    firstString(req.headers?.['x-outlet-id']) ||
    firstString(req.params?.outletId) ||
    firstString((req.body as any)?.outletId) ||
    firstString((req.body as any)?.selectedOutletId) ||
    firstString(req.query?.outletId) ||
    firstString(req.query?.selectedOutletId);

  if (!outletId) {
    throw new BadRequestException({
      code: 'OUTLET_CONTEXT_REQUIRED',
      message: 'Select an outlet before using this operational workspace.',
    });
  }

  return outletId;
}
