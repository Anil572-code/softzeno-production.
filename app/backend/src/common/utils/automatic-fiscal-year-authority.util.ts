import { Prisma } from '@prisma/client';
import {
  SYSTEM_NEPAL_FISCAL_AUTHORITY_TIMEZONE,
  SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION,
  assertSystemNepalFiscalCalendarIntegrity,
  describeNepalFiscalYearAuthority,
  fiscalYearBoundaryKeys,
  nextSystemNepalFiscalYearDefinition,
  resolveSystemNepalFiscalYearDefinition,
  systemNepalFiscalCalendarSummary,
  zonedDateKey,
  type SystemNepalFiscalYearDefinition,
} from './fiscal-year.util';

export class AutomaticFiscalYearAuthorityError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'AutomaticFiscalYearAuthorityError';
  }
}

type AuthorityChange =
  | {
      type: 'FISCAL_YEAR_CREATED';
      fiscalYearId: string;
      name: string;
    }
  | {
      type: 'INVOICE_SEQUENCE_CREATED';
      fiscalYearId: string;
      sequenceId: string;
      prefix: string;
    }
  | {
      type: 'INVOICE_SEQUENCE_PREFIX_NORMALIZED';
      fiscalYearId: string;
      sequenceId: string;
      previousPrefix: string | null;
      prefix: string;
    }
  | {
      type: 'PREVIOUS_FISCAL_YEAR_DEACTIVATED';
      fiscalYearId: string;
      name: string;
    }
  | {
      type: 'PREVIOUS_INVOICE_SEQUENCE_DEACTIVATED';
      fiscalYearId: string;
      sequenceId: string;
    }
  | {
      type: 'BUSINESS_TAX_PROFILE_FISCAL_YEAR_SYNCED';
      profileId: string;
      previousFiscalYear: string;
      fiscalYear: string;
    };

function startBoundaryDate(value: string) {
  return new Date(`${value}T00:00:00.000Z`);
}

function endBoundaryDate(value: string) {
  return new Date(`${value}T23:59:59.999Z`);
}

function definitionBoundary(definition: SystemNepalFiscalYearDefinition) {
  return {
    startsOn: definition.startsOn,
    endsOn: definition.endsOn,
  };
}

function recordBoundary(record: { startsAt: Date; endsAt: Date }) {
  return fiscalYearBoundaryKeys({
    id: '',
    name: '',
    startsAt: record.startsAt,
    endsAt: record.endsAt,
    isActive: true,
  });
}

function boundariesOverlap(
  first: { startsOn: string; endsOn: string },
  second: { startsOn: string; endsOn: string },
) {
  return (
    first.startsOn <= second.endsOn &&
    second.startsOn <= first.endsOn
  );
}

function fail(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): never {
  throw new AutomaticFiscalYearAuthorityError(code, message, details);
}

async function acquireAuthorityLock(
  tx: Prisma.TransactionClient,
  businessId: string,
) {
  const lockKey = `softzeno:fiscal-authority:${businessId}`;
  await tx.$queryRaw<Array<{ lockAcquired: number }>>(
    Prisma.sql`
      WITH authority_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)
      )
      SELECT 1::int AS "lockAcquired"
      FROM authority_lock
    `,
  );
}

function assertConfiguredFiscalYearTopology(
  configured: Array<{
    id: string;
    name: string;
    startsAt: Date;
    endsAt: Date;
  }>,
) {
  const ordered = configured
    .map((row) => ({
      row,
      keys: recordBoundary({
        startsAt: row.startsAt,
        endsAt: row.endsAt,
      }),
    }))
    .sort((first, second) =>
      first.keys.startsOn.localeCompare(second.keys.startsOn),
    );

  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];

    if (current.keys.startsOn <= previous.keys.endsOn) {
      fail(
        'FISCAL_YEAR_AUTHORITY_OVERLAP',
        `Configured Fiscal Years ${previous.row.name} and ${current.row.name} overlap. Fiscal issuance is blocked until the stored authority is reviewed.`,
        {
          previousFiscalYearId: previous.row.id,
          previousFiscalYear: previous.row.name,
          previousStartsOn: previous.keys.startsOn,
          previousEndsOn: previous.keys.endsOn,
          currentFiscalYearId: current.row.id,
          currentFiscalYear: current.row.name,
          currentStartsOn: current.keys.startsOn,
          currentEndsOn: current.keys.endsOn,
        },
      );
    }
  }
}

async function readInvoiceMaximum(
  tx: Prisma.TransactionClient,
  businessId: string,
  fiscalYearId: string,
) {
  const aggregate = await tx.taxInvoice.aggregate({
    where: {
      businessId,
      fiscalYearId,
    },
    _max: {
      invoiceNumber: true,
    },
    _count: {
      _all: true,
    },
  });

  return {
    invoiceCount: aggregate._count._all,
    maximumInvoiceNumber: Number(
      aggregate._max.invoiceNumber ?? 0,
    ),
  };
}

async function ensureFiscalYearRecord(
  tx: Prisma.TransactionClient,
  businessId: string,
  definition: SystemNepalFiscalYearDefinition,
  configured: Array<{
    id: string;
    businessId: string;
    name: string;
    startsAt: Date;
    endsAt: Date;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }>,
  changes: AuthorityChange[],
) {
  const existing =
    configured.find((row) => row.name === definition.name) ?? null;

  if (existing) {
    const keys = recordBoundary(existing);
    if (
      keys.startsOn !== definition.startsOn ||
      keys.endsOn !== definition.endsOn
    ) {
      fail(
        'FISCAL_YEAR_AUTHORITY_BOUNDARY_MISMATCH',
        `Fiscal Year ${definition.name} does not match the system Nepal fiscal calendar. Fiscal issuance is blocked until the stored boundary is reviewed.`,
        {
          fiscalYearId: existing.id,
          expectedStartsOn: definition.startsOn,
          expectedEndsOn: definition.endsOn,
          actualStartsOn: keys.startsOn,
          actualEndsOn: keys.endsOn,
        },
      );
    }

    if (!existing.isActive) {
      fail(
        'FISCAL_YEAR_AUTHORITY_RECORD_INACTIVE',
        `Fiscal Year ${definition.name} is system-required but currently inactive. Fiscal issuance is blocked rather than silently reactivating an authority record.`,
        {
          fiscalYearId: existing.id,
          fiscalYear: definition.name,
        },
      );
    }

    return existing;
  }

  const expected = definitionBoundary(definition);
  const conflicting = configured.find((row) => {
    const keys = recordBoundary(row);
    return boundariesOverlap(expected, {
      startsOn: keys.startsOn,
      endsOn: keys.endsOn,
    });
  });

  if (conflicting) {
    const keys = recordBoundary(conflicting);
    fail(
      'FISCAL_YEAR_AUTHORITY_OVERLAP',
      `Fiscal Year ${definition.name} cannot be provisioned because configured Fiscal Year ${conflicting.name} overlaps its authoritative date window.`,
      {
        requestedFiscalYear: definition.name,
        requestedStartsOn: definition.startsOn,
        requestedEndsOn: definition.endsOn,
        conflictingFiscalYearId: conflicting.id,
        conflictingFiscalYear: conflicting.name,
        conflictingStartsOn: keys.startsOn,
        conflictingEndsOn: keys.endsOn,
      },
    );
  }

  const created = await tx.fiscalYear.create({
    data: {
      businessId,
      name: definition.name,
      startsAt: startBoundaryDate(definition.startsOn),
      endsAt: endBoundaryDate(definition.endsOn),
      isActive: true,
    },
  });

  configured.push(created);
  changes.push({
    type: 'FISCAL_YEAR_CREATED',
    fiscalYearId: created.id,
    name: created.name,
  });

  return created;
}

async function ensureInvoiceSequence(
  tx: Prisma.TransactionClient,
  businessId: string,
  fiscalYear: {
    id: string;
    name: string;
  },
  changes: AuthorityChange[],
) {
  const evidence = await readInvoiceMaximum(
    tx,
    businessId,
    fiscalYear.id,
  );

  let sequence = await tx.invoiceSequence.findUnique({
    where: {
      businessId_fiscalYearId: {
        businessId,
        fiscalYearId: fiscalYear.id,
      },
    },
  });

  if (!sequence) {
    if (evidence.invoiceCount > 0) {
      fail(
        'FISCAL_YEAR_SEQUENCE_MISSING_WITH_HISTORY',
        `Fiscal Year ${fiscalYear.name} already has ${evidence.invoiceCount} invoice(s) but no sequence authority. Automatic reconstruction is prohibited.`,
        {
          fiscalYearId: fiscalYear.id,
          invoiceCount: evidence.invoiceCount,
          maximumInvoiceNumber: evidence.maximumInvoiceNumber,
        },
      );
    }

    sequence = await tx.invoiceSequence.create({
      data: {
        businessId,
        fiscalYearId: fiscalYear.id,
        prefix: fiscalYear.name,
        currentNumber: 0,
        isActive: true,
      },
    });

    changes.push({
      type: 'INVOICE_SEQUENCE_CREATED',
      fiscalYearId: fiscalYear.id,
      sequenceId: sequence.id,
      prefix: fiscalYear.name,
    });
  }

  if (!sequence.isActive) {
    fail(
      'FISCAL_YEAR_SEQUENCE_INACTIVE',
      `The invoice sequence for Fiscal Year ${fiscalYear.name} is inactive. Fiscal issuance is blocked rather than overriding an administrative lock.`,
      {
        fiscalYearId: fiscalYear.id,
        sequenceId: sequence.id,
      },
    );
  }

  if (
    Number(sequence.currentNumber) !==
    evidence.maximumInvoiceNumber
  ) {
    fail(
      'FISCAL_YEAR_SEQUENCE_DRIFT',
      `Fiscal Year ${fiscalYear.name} sequence is not aligned with issued invoices. Fiscal issuance is blocked to protect numbering continuity.`,
      {
        fiscalYearId: fiscalYear.id,
        sequenceId: sequence.id,
        sequenceCurrentNumber: sequence.currentNumber,
        maximumInvoiceNumber: evidence.maximumInvoiceNumber,
        invoiceCount: evidence.invoiceCount,
      },
    );
  }

  const prefix = String(sequence.prefix ?? '').trim();
  if (prefix !== fiscalYear.name) {
    if (
      evidence.invoiceCount === 0 &&
      Number(sequence.currentNumber) === 0
    ) {
      const previousPrefix = sequence.prefix ?? null;
      sequence = await tx.invoiceSequence.update({
        where: {
          id: sequence.id,
        },
        data: {
          prefix: fiscalYear.name,
        },
      });

      changes.push({
        type: 'INVOICE_SEQUENCE_PREFIX_NORMALIZED',
        fiscalYearId: fiscalYear.id,
        sequenceId: sequence.id,
        previousPrefix,
        prefix: fiscalYear.name,
      });
    } else {
      fail(
        'FISCAL_YEAR_SEQUENCE_PREFIX_MISMATCH',
        `Fiscal Year ${fiscalYear.name} already has invoice history but its sequence prefix does not match the fiscal year. Automatic rewriting is prohibited.`,
        {
          fiscalYearId: fiscalYear.id,
          sequenceId: sequence.id,
          sequencePrefix: sequence.prefix,
          expectedPrefix: fiscalYear.name,
        },
      );
    }
  }

  return {
    sequence,
    ...evidence,
  };
}

async function deactivateCompletedAuthority(
  tx: Prisma.TransactionClient,
  businessId: string,
  currentDefinition: SystemNepalFiscalYearDefinition,
  fiscalYears: Array<{
    id: string;
    name: string;
    startsAt: Date;
    endsAt: Date;
    isActive: boolean;
  }>,
  changes: AuthorityChange[],
) {
  const completed = fiscalYears.filter((row) => {
    const keys = recordBoundary(row);
    return (
      row.isActive &&
      keys.endsOn < currentDefinition.startsOn
    );
  });

  for (const fiscalYear of completed) {
    const evidence = await readInvoiceMaximum(
      tx,
      businessId,
      fiscalYear.id,
    );
    const sequence = await tx.invoiceSequence.findUnique({
      where: {
        businessId_fiscalYearId: {
          businessId,
          fiscalYearId: fiscalYear.id,
        },
      },
    });

    if (
      sequence &&
      Number(sequence.currentNumber) !==
        evidence.maximumInvoiceNumber
    ) {
      fail(
        'COMPLETED_FISCAL_YEAR_SEQUENCE_DRIFT',
        `Completed Fiscal Year ${fiscalYear.name} cannot be closed automatically because its stored sequence does not match issued invoice history.`,
        {
          fiscalYearId: fiscalYear.id,
          sequenceId: sequence.id,
          sequenceCurrentNumber: sequence.currentNumber,
          maximumInvoiceNumber: evidence.maximumInvoiceNumber,
        },
      );
    }

    if (!sequence && evidence.invoiceCount > 0) {
      fail(
        'COMPLETED_FISCAL_YEAR_SEQUENCE_MISSING',
        `Completed Fiscal Year ${fiscalYear.name} has invoice history but no sequence record. Automatic closure is prohibited.`,
        {
          fiscalYearId: fiscalYear.id,
          invoiceCount: evidence.invoiceCount,
        },
      );
    }

    await tx.fiscalYear.update({
      where: {
        id: fiscalYear.id,
      },
      data: {
        isActive: false,
      },
    });

    changes.push({
      type: 'PREVIOUS_FISCAL_YEAR_DEACTIVATED',
      fiscalYearId: fiscalYear.id,
      name: fiscalYear.name,
    });

    if (sequence?.isActive) {
      await tx.invoiceSequence.update({
        where: {
          id: sequence.id,
        },
        data: {
          isActive: false,
        },
      });

      changes.push({
        type: 'PREVIOUS_INVOICE_SEQUENCE_DEACTIVATED',
        fiscalYearId: fiscalYear.id,
        sequenceId: sequence.id,
      });
    }
  }
}

async function syncStoredProfileFiscalYear(
  tx: Prisma.TransactionClient,
  businessId: string,
  fiscalYear: string,
  changes: AuthorityChange[],
) {
  const profile = await tx.businessTaxProfile.findUnique({
    where: {
      businessId,
    },
    select: {
      id: true,
      fiscalYear: true,
    },
  });

  if (
    !profile ||
    String(profile.fiscalYear ?? '').trim() === fiscalYear
  ) {
    return;
  }

  const previousFiscalYear = String(
    profile.fiscalYear ?? '',
  ).trim();

  await tx.businessTaxProfile.update({
    where: {
      id: profile.id,
    },
    data: {
      fiscalYear,
    },
  });

  changes.push({
    type: 'BUSINESS_TAX_PROFILE_FISCAL_YEAR_SYNCED',
    profileId: profile.id,
    previousFiscalYear,
    fiscalYear,
  });
}

export async function ensureAutomaticNepalFiscalYearAuthority(
  tx: Prisma.TransactionClient,
  businessId: string,
  reference = new Date(),
) {
  const cleanBusinessId = String(businessId ?? '').trim();
  if (!cleanBusinessId) {
    fail(
      'FISCAL_YEAR_BUSINESS_REQUIRED',
      'Automatic fiscal-year authority requires a business.',
    );
  }

  if (
    !(reference instanceof Date) ||
    Number.isNaN(reference.getTime())
  ) {
    fail(
      'FISCAL_YEAR_REFERENCE_DATE_INVALID',
      'Automatic fiscal-year authority requires a valid reference timestamp.',
    );
  }

  assertSystemNepalFiscalCalendarIntegrity();

  const timezone = SYSTEM_NEPAL_FISCAL_AUTHORITY_TIMEZONE;
  const localDate = zonedDateKey(reference, timezone);
  const calendarSummary = systemNepalFiscalCalendarSummary();
  const currentDefinition =
    resolveSystemNepalFiscalYearDefinition(localDate);

  if (!currentDefinition) {
    fail(
      'FISCAL_CALENDAR_AUTHORITY_WINDOW_EXHAUSTED',
      `Nepal fiscal date ${localDate} is outside the installed system fiscal-calendar authority window (${calendarSummary.windowStartsOn} to ${calendarSummary.windowEndsOn}). Fiscal issuance is blocked until a centrally delivered calendar-authority update is installed.`,
      {
        localDate,
        authorityVersion:
          SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION,
        authorityWindowStartsOn:
          calendarSummary.windowStartsOn,
        authorityWindowEndsOn:
          calendarSummary.windowEndsOn,
        tenantActionRequired: false,
      },
    );
  }

  const nextDefinition =
    nextSystemNepalFiscalYearDefinition(currentDefinition.name);

  if (!nextDefinition) {
    fail(
      'NEXT_FISCAL_YEAR_AUTHORITY_HORIZON_REQUIRED',
      `Fiscal Year ${currentDefinition.name} is the last year in the installed authority horizon. A centrally delivered authority extension is required before fiscal issuance continues into this year.`,
      {
        currentFiscalYear: currentDefinition.name,
        authorityVersion:
          SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION,
        tenantActionRequired: false,
      },
    );
  }

  await acquireAuthorityLock(tx, cleanBusinessId);

  const business = await tx.business.findUnique({
    where: {
      id: cleanBusinessId,
    },
    select: {
      id: true,
    },
  });

  if (!business) {
    fail(
      'FISCAL_YEAR_BUSINESS_NOT_FOUND',
      'Business was not found while resolving automatic fiscal-year authority.',
      {
        businessId: cleanBusinessId,
      },
    );
  }

  const configured = await tx.fiscalYear.findMany({
    where: {
      businessId: cleanBusinessId,
    },
    orderBy: {
      startsAt: 'asc',
    },
  });

  assertConfiguredFiscalYearTopology(configured);

  const beforeState = {
    currentFiscalYear:
      configured.find(
        (row) => row.name === currentDefinition.name,
      )?.name ?? null,
    nextFiscalYear:
      configured.find(
        (row) => row.name === nextDefinition.name,
      )?.name ?? null,
  };

  const changes: AuthorityChange[] = [];

  const currentFiscalYear = await ensureFiscalYearRecord(
    tx,
    cleanBusinessId,
    currentDefinition,
    configured,
    changes,
  );

  const nextFiscalYear = await ensureFiscalYearRecord(
    tx,
    cleanBusinessId,
    nextDefinition,
    configured,
    changes,
  );

  await deactivateCompletedAuthority(
    tx,
    cleanBusinessId,
    currentDefinition,
    configured,
    changes,
  );

  const currentSequence = await ensureInvoiceSequence(
    tx,
    cleanBusinessId,
    currentFiscalYear,
    changes,
  );

  const nextSequence = await ensureInvoiceSequence(
    tx,
    cleanBusinessId,
    nextFiscalYear,
    changes,
  );

  if (nextSequence.invoiceCount > 0) {
    fail(
      'FUTURE_FISCAL_YEAR_HAS_INVOICES',
      `Future Fiscal Year ${nextFiscalYear.name} already contains invoices before its Shrawan 1 boundary. Automatic rollover is blocked for review.`,
      {
        fiscalYearId: nextFiscalYear.id,
        fiscalYear: nextFiscalYear.name,
        invoiceCount: nextSequence.invoiceCount,
        maximumInvoiceNumber:
          nextSequence.maximumInvoiceNumber,
        startsOn: nextDefinition.startsOn,
        localDate,
      },
    );
  }

  await syncStoredProfileFiscalYear(
    tx,
    cleanBusinessId,
    currentFiscalYear.name,
    changes,
  );

  const authority = describeNepalFiscalYearAuthority(
    currentFiscalYear,
    timezone,
    localDate,
  );

  if (authority.certifiedBoundary !== true) {
    fail(
      'FISCAL_YEAR_AUTHORITY_INTEGRITY_FAILED',
      `Fiscal Year ${currentFiscalYear.name} failed the installed Nepal fiscal-calendar boundary check.`,
      {
        fiscalYearId: currentFiscalYear.id,
        fiscalYear: currentFiscalYear.name,
        actualStartsOn:
          fiscalYearBoundaryKeys(currentFiscalYear).startsOn,
        actualEndsOn:
          fiscalYearBoundaryKeys(currentFiscalYear).endsOn,
        authorityVersion:
          SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION,
      },
    );
  }

  if (changes.length > 0) {
    await tx.platformAuditLog.create({
      data: {
        actorUserId: null,
        targetBusinessId: cleanBusinessId,
        action: 'AUTOMATIC_FISCAL_AUTHORITY_PROVISIONED',
        entityType: 'FiscalYearAuthority',
        entityId: cleanBusinessId,
        description:
          `System-managed Nepal fiscal authority ensured for ${currentFiscalYear.name}; next ${nextFiscalYear.name} is ready.`,
        beforeState,
        afterState: {
          authorityVersion:
            SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION,
          timezone,
          localDate,
          currentFiscalYear: {
            id: currentFiscalYear.id,
            name: currentFiscalYear.name,
            startsOn: currentDefinition.startsOn,
            endsOn: currentDefinition.endsOn,
            sequenceId: currentSequence.sequence.id,
            sequenceCurrentNumber:
              currentSequence.sequence.currentNumber,
          },
          nextFiscalYear: {
            id: nextFiscalYear.id,
            name: nextFiscalYear.name,
            startsOn: nextDefinition.startsOn,
            endsOn: nextDefinition.endsOn,
            sequenceId: nextSequence.sequence.id,
            sequenceCurrentNumber:
              nextSequence.sequence.currentNumber,
          },
        },
        metadata: {
          source: 'SYSTEM_MANAGED',
          trigger: 'RUNTIME_AUTHORITY_CHECK',
          shrawanOneAutomaticRollover: true,
          tenantFiscalYearControl: false,
          changes,
        },
      },
    });
  }

  return {
    authority,
    fiscalYear: currentFiscalYear,
    sequence: currentSequence.sequence,
    nextFiscalYear,
    nextFiscalYearStartsOn: nextDefinition.startsOn,
    nextSequence: nextSequence.sequence,
    timezone,
    localDate,
    rolloverReady: true,
    provisioned: changes.length > 0,
    changes,
  };
}
