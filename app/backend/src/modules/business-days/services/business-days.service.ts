import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditAction,
  BusinessDayCycleStatus,
  BusinessDayCycleType,
  BusinessDayStatus,
  CashMovementDirection,
  CashSessionStatus,
  OrderItemStatus,
  OrderStatus,
  OutletStatus,
  PaymentAuditAction,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentStatus,
  Prisma,
  ProductionTicketStatus,
  TaxInvoiceStatus,
  TerminalStatus,
} from "@prisma/client";
import type { CashSession, Terminal } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  buildPaginationMeta,
  parsePagination,
} from "../../../common/utils/pagination.util";
import { calculateCanonicalCashTotals } from "../../../common/utils/cash-authority.util";
import {
  financialCurrencyToMinorUnits,
  financialMinorUnitsToNumber,
  roundFinancialCurrency,
} from "../../../common/utils/financial-money-authority.util";
import { CloseBusinessDayDto } from "../dto/close-business-day.dto";
import { OpenBusinessDayDto } from "../dto/open-business-day.dto";
import { ResumeBusinessDayDto } from "../dto/resume-business-day.dto";
type AuthenticatedUser = {
  id?: string;
  businessId?: string;
  role?: string;
  email?: string;
};
type BusinessDayContext = {
  businessId: string;
  userId?: string;
  role?: string;
  operatorName: string;
};

type BusinessDayHistoryQuery = {
  outletId?: string;
  terminalId?: string;
  status?: string;
  from?: string;
  to?: string;
  search?: string;
  page?: string;
  pageSize?: string;
  limit?: string;
  take?: string;
};

type CashSessionHistoryAggregate = {
  businessDayId: string | null;
  _count: { _all: number };
  _sum: {
    openingCash: Prisma.Decimal | null;
    expectedCash: Prisma.Decimal | null;
    countedCash: Prisma.Decimal | null;
    difference: Prisma.Decimal | null;
  };
};

type CashMovementHistoryAggregate = {
  businessDayId: string | null;
  _count: { _all: number };
  _sum: { amount: Prisma.Decimal | null };
};

type CloseCheckContext = {
  outletId?: string;
  terminalId?: string;
  cashSessionId?: string;
  requireCurrentCashSession?: boolean;
};

type CloseCheckIntegrityIssue = {
  key: string;
  code: string;
  message: string;
  orderId?: string | null;
  orderNumber?: number | null;
  invoiceId?: string | null;
  invoiceCode?: string | null;
  cashSessionId?: string | null;
  terminalId?: string | null;
  balance?: number | null;
};
const DEFAULT_TIMEZONE = "Asia/Kathmandu";
const DEFAULT_CUTOFF_TIME = "04:00";
// SOFTZENO_OPERATIONS_HARDENING_V1
// SOFTZENO_OPENING_CASH_RECONCILIATION_V1
@Injectable()
export class BusinessDaysService {
  constructor(private readonly prisma: PrismaService) {}
  async getCurrentBusinessDay(
    user: AuthenticatedUser | undefined,
    options: { outletId?: string; terminalId?: string; cutoffTime?: string; timezone?: string } = {},
  ) {
    const context = this.requireBusinessContext(user);
    const outlet = await this.resolveAuthorizedOutlet(context, options.outletId);
    const openBusinessDay = await this.findOpenBusinessDay(
      context.businessId,
      outlet.id,
    );
    const cutoffTime = this.normalizeTime(
      options.cutoffTime ||
        openBusinessDay?.cutoffTime ||
        outlet.defaultCutoffTime ||
        DEFAULT_CUTOFF_TIME,
    );
    const timezone = this.cleanText(
      options.timezone ||
        openBusinessDay?.timezone ||
        outlet.timezone ||
        DEFAULT_TIMEZONE,
      80,
    );
    const resolved = this.resolveBusinessDayForTimestamp(
      new Date(),
      cutoffTime,
      timezone,
    );
    const cleanTerminalId = this.cleanText(options.terminalId, 80);
    const terminal = cleanTerminalId
      ? await this.resolveTerminal(
          this.prisma,
          context.businessId,
          outlet.id,
          cleanTerminalId,
        )
      : null;
    const openingReference = terminal
      ? await this.findPreviousClosingReference(
          this.prisma,
          context.businessId,
          outlet.id,
          terminal.id,
          this.businessDateToDate(resolved.businessDate),
        )
      : null;
    const openBusinessDate = openBusinessDay
      ? this.dateKeyFromDate(openBusinessDay.businessDate)
      : "";
    const staleByDays =
      openBusinessDate && openBusinessDate !== resolved.businessDate
        ? this.businessDateDifference(
            openBusinessDate,
            resolved.businessDate,
          )
        : 0;
    const requiresClosure = Boolean(openBusinessDay && staleByDays > 0);
    const operationalState = !openBusinessDay
      ? "NO_BUSINESS_DAY"
      : requiresClosure
        ? "DUE_FOR_CLOSURE"
        : "OPERATIONAL";
    const latestBusinessDay = openBusinessDay
      ? { ...openBusinessDay, cashSessions: [] }
      : (await this.prisma.businessDay.findFirst({
      where: { businessId: context.businessId, outletId: outlet.id },
      orderBy: [{ businessDate: "desc" }, { openedAt: "desc" }],
      include: {
        cashSessions: {
          where: {
            status: CashSessionStatus.Closed,
            countedCash: { not: null },
            ...(terminal ? { terminalId: terminal.id } : {}),
          },
          orderBy: { closedAt: "desc" },
          take: 1,
        },
      },
    }));
    const latestBusinessDate = latestBusinessDay
      ? this.dateKeyFromDate(latestBusinessDay.businessDate)
      : "";
    const latestClosingSession = latestBusinessDay?.cashSessions?.[0] || null;
    const resumable = Boolean(
      !openBusinessDay &&
      latestBusinessDay?.status === BusinessDayStatus.CLOSED &&
      latestBusinessDate === resolved.businessDate &&
      (!terminal || latestClosingSession),
    );
    const operationalMessage = !openBusinessDay
      ? resumable
        ? "Today’s business day was closed earlier and can be resumed by an authorized manager."
        : "No active business day is open for this outlet. Use Day In before starting HMS/RMS operations."
      : requiresClosure
        ? `Business day ${openBusinessDate} has crossed ${staleByDays} outlet cutoff${staleByDays === 1 ? "" : "s"}. New orders are blocked; existing orders can still be completed and settled before Day Out.`
        : "Business day is open.";
    const operationMode = openBusinessDay
      ? "OPEN"
      : resumable
        ? "RESUME"
        : "DAY_IN";
    const operationReference = resumable
      ? {
          kind: "RESUME_CYCLE" as const,
          businessDayId: latestBusinessDay?.id || null,
          businessDate: latestBusinessDate || null,
          closingCash:
            latestClosingSession?.countedCash !== null &&
            latestClosingSession?.countedCash !== undefined
              ? this.toNumber(latestClosingSession.countedCash)
              : null,
          cashSessionId: latestClosingSession?.id || null,
        }
      : openingReference
        ? {
            kind: "PREVIOUS_BUSINESS_DAY" as const,
            businessDayId: openingReference.previousBusinessDayId,
            businessDate: openingReference.previousBusinessDate,
            closingCash: openingReference.previousClosingCash,
            cashSessionId: openingReference.previousCashSessionId,
          }
        : null;
    return {
      outlet,
      businessDay: openBusinessDay,
      isOpen: Boolean(openBusinessDay),
      operational: {
        state: operationalState,
        canCreateOrders: Boolean(openBusinessDay) && !requiresClosure,
        canContinueExistingOrders: Boolean(openBusinessDay),
        requiresClosure,
        staleByDays,
        openBusinessDate: openBusinessDate || undefined,
        currentBusinessDate: resolved.businessDate,
        message: operationalMessage,
      },
      operationContext: {
        mode: operationMode,
        canOpenDayIn: operationMode === "DAY_IN",
        canResume: operationMode === "RESUME",
        resolvedBusinessDate: resolved.businessDate,
        cutoffTime,
        timezone,
        reference: operationReference,
      },
      suggested: {
        outletId: outlet.id,
        businessDate: resolved.businessDate,
        cutoffTime,
        timezone,
        resolvedAt: new Date().toISOString(),
      },
      resume: {
        eligible: resumable,
        businessDayId: resumable ? latestBusinessDay?.id || null : null,
        businessDate: resumable ? latestBusinessDate : null,
        closedAt: resumable ? latestBusinessDay?.closedAt || null : null,
        closedByName: resumable ? latestBusinessDay?.closedByName || null : null,
        previousClosingCash: resumable && latestClosingSession?.countedCash !== null
          ? this.toNumber(latestClosingSession?.countedCash)
          : null,
        previousCashSessionId: resumable ? latestClosingSession?.id || null : null,
      },
      openingReference: openingReference
        ? {
            available: true,
            previousClosingCash: openingReference.previousClosingCash,
            previousBusinessDayId: openingReference.previousBusinessDayId,
            previousBusinessDate: openingReference.previousBusinessDate,
            previousCashSessionId: openingReference.previousCashSessionId,
            previousCashSessionNumber: openingReference.previousCashSessionNumber,
            terminalId: terminal?.id || null,
            terminalName: terminal?.name || null,
          }
        : {
            available: false,
            previousClosingCash: null,
            previousBusinessDayId: null,
            previousBusinessDate: null,
            previousCashSessionId: null,
            previousCashSessionNumber: null,
            terminalId: terminal?.id || null,
            terminalName: terminal?.name || null,
          },
      message: operationalMessage,
    };
  }
  async openBusinessDay(
    user: AuthenticatedUser | undefined,
    dto: OpenBusinessDayDto,
  ) {
    const context = this.requireBusinessContext(user);
    const outlet = await this.resolveAuthorizedOutlet(context, dto.outletId);
    const outletCutoffTime = this.normalizeTime(
      outlet.defaultCutoffTime || DEFAULT_CUTOFF_TIME,
    );
    const requestedCutoffTime = dto.cutoffTime
      ? this.normalizeTime(dto.cutoffTime)
      : "";
    if (requestedCutoffTime && requestedCutoffTime !== outletCutoffTime) {
      throw new BadRequestException({
        code: "BUSINESS_DAY_CUTOFF_MISMATCH",
        message:
          "Business day cutoff time must come from the selected outlet settings.",
        outletId: outlet.id,
        requestedCutoffTime,
        outletCutoffTime,
      });
    }

    const cutoffTime = outletCutoffTime;
    const openingTime = this.normalizeTime(dto.openingTime || cutoffTime);
    const outletTimezone =
      this.cleanText(outlet.timezone || DEFAULT_TIMEZONE, 80) ||
      DEFAULT_TIMEZONE;
    const requestedTimezone = this.cleanText(dto.timezone, 80);
    if (requestedTimezone && requestedTimezone !== outletTimezone) {
      throw new BadRequestException({
        code: "BUSINESS_DAY_TIMEZONE_MISMATCH",
        message:
          "Business day timezone must come from the selected outlet settings.",
        outletId: outlet.id,
        requestedTimezone,
        outletTimezone,
      });
    }

    const timezone = outletTimezone;
    const requestedBusinessDate = this.normalizeBusinessDate(dto.businessDate);
    const systemBusinessDate = this.resolveBusinessDayForTimestamp(
      new Date(),
      cutoffTime,
      timezone,
    ).businessDate;
    const resolvedDate = requestedBusinessDate || systemBusinessDate;

    if (requestedBusinessDate && requestedBusinessDate !== systemBusinessDate) {
      throw new BadRequestException({
        code: "BUSINESS_DAY_DATE_MISMATCH",
        message:
          "Business date must match the system-resolved outlet business date.",
        outletId: outlet.id,
        requestedBusinessDate,
        systemBusinessDate,
      });
    }

    const businessDate = this.businessDateToDate(resolvedDate);

    return this.prisma.$transaction(async (tx) => {
      // Shared outlet guard: coordinate Day In / Resume / Day Out with
      // cash drawer open, close and movement mutations in PaymentsService.
      await this.acquireTransactionLock(
        tx,
        `SOFTZENO:BUSINESS_DAY_OUTLET:${context.businessId}:${outlet.id}`,
      );
      await this.acquireTransactionLock(
        tx,
        `business-day-open:${context.businessId}:${outlet.id}:${resolvedDate}`,
      );

      const existingOpenDay = await tx.businessDay.findFirst({
        where: {
          businessId: context.businessId,
          outletId: outlet.id,
          status: { in: [BusinessDayStatus.OPEN, BusinessDayStatus.CLOSING] },
        },
        orderBy: { openedAt: "desc" },
      });

      const existingForDate = await tx.businessDay.findFirst({
        where: {
          businessId: context.businessId,
          outletId: outlet.id,
          businessDate,
        },
        orderBy: { openedAt: "desc" },
      });

      if (existingForDate?.status === BusinessDayStatus.CLOSED) {
        throw new BadRequestException({
          code: "BUSINESS_DAY_ALREADY_CLOSED",
          message:
            "This Business Day is already closed. Use Resume when eligible.",
          businessDate: resolvedDate,
        });
      }

      if (
        existingOpenDay &&
        existingOpenDay.businessDate.getTime() !== businessDate.getTime()
      ) {
        throw new BadRequestException({
          code: "ANOTHER_BUSINESS_DAY_ALREADY_OPEN",
          message:
            "Another Business Day is already open for this outlet.",
          businessDayId: existingOpenDay.id,
          businessDate: this.dateKeyFromDate(existingOpenDay.businessDate),
        });
      }

      let businessDay = existingForDate || existingOpenDay;
      const alreadyOpen = Boolean(businessDay);

      if (!businessDay) {
        businessDay = await tx.businessDay.create({
          data: {
            businessId: context.businessId,
            outletId: outlet.id,
            businessDate,
            status: BusinessDayStatus.OPEN,
            openingTime,
            cutoffTime,
            timezone,
            openedById: context.userId,
            openedByName: context.operatorName,
            openingCash: new Prisma.Decimal(0),
            expectedCash: new Prisma.Decimal(0),
            cashDifference: new Prisma.Decimal(0),
          },
        });
      }

      const existingCycle = await tx.businessDayCycle.findFirst({
        where: { businessDayId: businessDay.id },
        orderBy: { sequenceNumber: "desc" },
      });

      if (!existingCycle) {
        await tx.businessDayCycle.create({
          data: {
            businessDayId: businessDay.id,
            sequenceNumber: 1,
            type: BusinessDayCycleType.INITIAL,
            status: BusinessDayCycleStatus.OPEN,
            openedAt: businessDay.openedAt,
            openedById: businessDay.openedById,
            openedByName: businessDay.openedByName,
            openingCash: new Prisma.Decimal(0),
            openingDifference: new Prisma.Decimal(0),
            cashSessionId: null,
          },
        });
      }

      return {
        businessDay,
        cashSession: null,
        terminal: null,
        alreadyOpen,
        cashSessionAlreadyOpen: false,
        openingReference: {
          available: false,
          previousClosingCash: null,
          previousBusinessDayId: null,
          previousBusinessDate: null,
          previousCashSessionId: null,
          previousCashSessionNumber: null,
          terminalId: null,
          terminalName: null,
        },
        openingDifference: null,
        openingDifferenceConfirmed: false,
        message: alreadyOpen
          ? "The outlet Business Day is already open."
          : "Outlet Business Day opened. Open only the station cash drawers needed today from Payments.",
      };
    });
  }
  async resumeBusinessDay(
    user: AuthenticatedUser | undefined,
    dto: ResumeBusinessDayDto,
  ) {
    const context = this.requireBusinessContext(user);
    this.requireManagerRole(context, "resume");
    const outlet = await this.resolveAuthorizedOutlet(context, dto.outletId);
    const businessDayId = this.cleanText(dto.businessDayId, 80);
    const reasonCode = this.cleanText(dto.resumeReasonCode, 40).toUpperCase();
    const reasonText = this.cleanText(dto.resumeReasonText, 500);
    const allowedReasons = new Set([
      "ACCIDENTAL_DAY_OUT",
      "RESTAURANT_REOPENED",
      "OPERATING_HOURS_EXTENDED",
      "EVENT_OR_BOOKING_EXTENDED",
      "MANAGEMENT_DECISION",
      "OTHER",
    ]);

    if (!reasonCode || !allowedReasons.has(reasonCode)) {
      throw new BadRequestException({
        code: "RESUME_REASON_REQUIRED",
        message: "Select a valid Resume reason.",
      });
    }
    if (reasonCode === "OTHER" && !reasonText) {
      throw new BadRequestException({
        code: "RESUME_REASON_REQUIRED",
        message: "Explain why the Business Day is being resumed.",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      // Shared outlet guard: coordinate Day In / Resume / Day Out with
      // cash drawer open, close and movement mutations in PaymentsService.
      await this.acquireTransactionLock(
        tx,
        `SOFTZENO:BUSINESS_DAY_OUTLET:${context.businessId}:${outlet.id}`,
      );
      await this.acquireTransactionLock(
        tx,
        `business-day-resume:${context.businessId}:${outlet.id}`,
      );

      const businessDay = await tx.businessDay.findFirst({
        where: {
          id: businessDayId,
          businessId: context.businessId,
          outletId: outlet.id,
        },
      });
      if (!businessDay) {
        throw new NotFoundException({
          code: "BUSINESS_DAY_NOT_FOUND",
          message: "Business Day was not found for this outlet.",
        });
      }
      if (businessDay.status !== BusinessDayStatus.CLOSED) {
        throw new BadRequestException({
          code: "BUSINESS_DAY_NOT_CLOSED",
          message: "Only a closed Business Day can be resumed.",
        });
      }

      const latest = await tx.businessDay.findFirst({
        where: { businessId: context.businessId, outletId: outlet.id },
        orderBy: [{ businessDate: "desc" }, { openedAt: "desc" }],
      });
      if (!latest || latest.id !== businessDay.id) {
        throw new BadRequestException({
          code: "NEWER_BUSINESS_DAY_EXISTS",
          message: "An older Business Day cannot be resumed.",
        });
      }

      const resolvedDate = this.resolveBusinessDayForTimestamp(
        new Date(),
        this.normalizeTime(
          businessDay.cutoffTime ||
            outlet.defaultCutoffTime ||
            DEFAULT_CUTOFF_TIME,
        ),
        this.cleanText(
          businessDay.timezone || outlet.timezone || DEFAULT_TIMEZONE,
          80,
        ),
      ).businessDate;

      if (this.dateKeyFromDate(businessDay.businessDate) !== resolvedDate) {
        throw new BadRequestException({
          code: "BUSINESS_DAY_NOT_ELIGIBLE_FOR_RESUME",
          message:
            "Only the latest closed Business Day in the current operating period can be resumed.",
        });
      }

      const anotherOpenDay = await tx.businessDay.findFirst({
        where: {
          businessId: context.businessId,
          outletId: outlet.id,
          status: { in: [BusinessDayStatus.OPEN, BusinessDayStatus.CLOSING] },
        },
      });
      if (anotherOpenDay) {
        throw new BadRequestException({
          code: "BUSINESS_DAY_ALREADY_OPEN",
          message: "A Business Day is already open for this outlet.",
        });
      }

      const lastCycle = await tx.businessDayCycle.findFirst({
        where: { businessDayId: businessDay.id },
        orderBy: { sequenceNumber: "desc" },
      });
      if (lastCycle?.status === BusinessDayCycleStatus.OPEN) {
        throw new BadRequestException({
          code: "RESUME_CONFLICT",
          message: "This Business Day already has an active cycle.",
        });
      }

      const now = new Date();
      const cycle = await tx.businessDayCycle.create({
        data: {
          businessDayId: businessDay.id,
          sequenceNumber: (lastCycle?.sequenceNumber || 0) + 1,
          type: BusinessDayCycleType.RESUME,
          status: BusinessDayCycleStatus.OPEN,
          openedAt: now,
          openedById: context.userId,
          openedByName: context.operatorName,
          openingCash: new Prisma.Decimal(0),
          previousClosingCash: null,
          openingDifference: new Prisma.Decimal(0),
          resumeReasonCode: reasonCode,
          resumeReasonText: reasonText || null,
          cashSessionId: null,
        },
      });

      const resumedBusinessDay = await tx.businessDay.update({
        where: { id: businessDay.id },
        data: {
          status: BusinessDayStatus.OPEN,
          expectedCash: new Prisma.Decimal(0),
          countedCash: null,
          cashDifference: new Prisma.Decimal(0),
          unresolvedCount: 0,
          closedAt: null,
          closedById: null,
          closedByName: null,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId: context.businessId,
          userId: context.userId,
          action: AuditAction.BUSINESS_DAY_RESUMED,
          entityType: "BusinessDay",
          entityId: businessDay.id,
          description:
            "Outlet Business Day resumed. Station cash drawers remain independently managed.",
          metadata: {
            businessDate: this.dateKeyFromDate(businessDay.businessDate),
            cycleNumber: cycle.sequenceNumber,
            outletId: outlet.id,
            resumedBy: context.operatorName,
            resumedAt: now.toISOString(),
            resumeReasonCode: reasonCode,
            resumeReasonText: reasonText || null,
            cashDrawersOpenedAutomatically: false,
          },
        },
      });

      return {
        businessDay: resumedBusinessDay,
        cycle,
        cashSession: null,
        terminal: null,
        message:
          "Outlet Business Day resumed. Open only the station cash drawers needed today from Payments.",
      };
    });
  }

  async getCloseCheck(
    user: AuthenticatedUser | undefined,
    businessDayId?: string,
    outletId?: string,
    _terminalId?: string,
    _cashSessionId?: string,
  ) {
    const context = this.requireBusinessContext(user);
    const outlet = await this.resolveAuthorizedOutlet(context, outletId);
    const businessDay = await this.getTargetOpenBusinessDay(
      context.businessId,
      outlet.id,
      businessDayId,
    );
    return {
      businessDay,
      ...(await this.buildCloseCheck(
        context.businessId,
        businessDay.id,
        this.prisma,
        { outletId: outlet.id },
      )),
    };
  }
  async closeBusinessDay(
    user: AuthenticatedUser | undefined,
    dto: CloseBusinessDayDto,
  ) {
    const context = this.requireBusinessContext(user);
    this.requireManagerRole(context);
    const outlet = await this.resolveAuthorizedOutlet(context, dto.outletId);
    const requestedBusinessDay = await this.getTargetOpenBusinessDay(
      context.businessId,
      outlet.id,
      dto.businessDayId,
    );
    const closeNote = this.cleanText(dto.closeNote, 500);

    const transactionResult = await this.prisma.$transaction(async (tx) => {
      // Shared outlet guard: coordinate Day In / Resume / Day Out with
      // cash drawer open, close and movement mutations in PaymentsService.
      await this.acquireTransactionLock(
        tx,
        `SOFTZENO:BUSINESS_DAY_OUTLET:${context.businessId}:${outlet.id}`,
      );
      await this.acquireTransactionLock(
        tx,
        `business-day-close:${context.businessId}:${requestedBusinessDay.id}`,
      );

      const businessDay = await tx.businessDay.findFirst({
        where: {
          id: requestedBusinessDay.id,
          businessId: context.businessId,
          outletId: outlet.id,
        },
      });

      if (!businessDay) {
        throw new NotFoundException({
          code: "BUSINESS_DAY_NOT_FOUND",
          message: "Business Day was not found for this outlet.",
        });
      }
      if (businessDay.status === BusinessDayStatus.CLOSED) {
        throw new BadRequestException({
          code: "BUSINESS_DAY_ALREADY_CLOSED",
          message: "This Business Day is already closed.",
          businessDayId: businessDay.id,
        });
      }

      const pendingRefund = await tx.paymentRefund.findFirst({where:{businessId:context.businessId,outletId:outlet.id,businessDayId:businessDay.id,state:{in:["REQUESTED","NEEDS_RECONCILIATION"]}},select:{id:true}});
      if (pendingRefund) throw new BadRequestException({code:"BUSINESS_DAY_PENDING_REFUND",message:"Resolve pending refunds before Day Out."});

      const closeCheck = await this.buildCloseCheck(
        context.businessId,
        businessDay.id,
        tx,
        { outletId: outlet.id },
      );

      if (!closeCheck.canClose || closeCheck.unresolvedCount > 0) {
        throw new BadRequestException({
          code: "BUSINESS_DAY_CLOSE_BLOCKED",
          message:
            "Day Out is blocked until all open station cash drawers and other reported records are resolved.",
          businessDayId: businessDay.id,
          unresolved: closeCheck.unresolved,
          unresolvedCount: closeCheck.unresolvedCount,
          details: closeCheck.details,
          recommendedActions: closeCheck.recommendedActions,
        });
      }

      const activeCycle = await tx.businessDayCycle.findFirst({
        where: {
          businessDayId: businessDay.id,
          status: BusinessDayCycleStatus.OPEN,
        },
        orderBy: { sequenceNumber: "desc" },
      });

      const cycleOpenedAt = activeCycle?.openedAt || businessDay.openedAt;
      const cashSessionSummary = await tx.cashSession.aggregate({
        where: {
          businessId: context.businessId,
          outletId: outlet.id,
          businessDayId: businessDay.id,
          status: CashSessionStatus.Closed,
          openedAt: { gte: cycleOpenedAt },
        },
        _sum: {
          expectedCash: true,
          countedCash: true,
        },
      });

      const expectedCash = new Prisma.Decimal(
        cashSessionSummary._sum.expectedCash ?? 0,
      );
      const countedCash = new Prisma.Decimal(
        cashSessionSummary._sum.countedCash ?? 0,
      );
      const cashDifference = countedCash.minus(expectedCash);

      if (activeCycle) {
        await tx.businessDayCycle.update({
          where: { id: activeCycle.id },
          data: {
            status: BusinessDayCycleStatus.CLOSED,
            closedAt: new Date(),
            closedById: context.userId,
            closedByName: context.operatorName,
            expectedClosingCash: expectedCash,
            countedClosingCash: countedCash,
            closingDifference: cashDifference,
            closingVarianceReason: null,
          },
        });
      }

      // Reject concurrent or external state changes rather than overwriting
      // a Business Day that is no longer eligible for Day Out.
      const closedCount = await tx.businessDay.updateMany({
        where: {
          id: businessDay.id,
          businessId: context.businessId,
          outletId: outlet.id,
          status: { in: [BusinessDayStatus.OPEN, BusinessDayStatus.CLOSING] },
        },
        data: {
          status: BusinessDayStatus.CLOSED,
          closedAt: new Date(),
          closedById: context.userId,
          closedByName: context.operatorName,
          expectedCash,
          countedCash,
          cashDifference,
          unresolvedCount: 0,
          closeNote: closeNote || undefined,
        },
      });
      if (closedCount.count !== 1) {
        throw new BadRequestException({
          code: "BUSINESS_DAY_CLOSE_CONFLICT",
          message: "Business Day state changed during Day Out. Refresh and retry.",
        });
      }
      const closedBusinessDay = await tx.businessDay.findFirst({
        where: { id: businessDay.id, businessId: context.businessId, outletId: outlet.id },
      });
      if (!closedBusinessDay) {
        throw new NotFoundException("Closed Business Day could not be found");
      }

      return {
        closedBusinessDay,
        closeCheck,
      };
    });

    return {
      businessDay: transactionResult.closedBusinessDay,
      unresolved: transactionResult.closeCheck.unresolved,
      unresolvedCount: 0,
      rawUnresolvedCount: 0,
      currentCashSessionClosedByDayOut: false,
      managerOverrideUsed: false,
      message: "Outlet Business Day closed successfully.",
    };
  }

  async getBusinessDayHistory(
    user: AuthenticatedUser | undefined,
    query: BusinessDayHistoryQuery = {},
  ) {
    const context = this.requireBusinessContext(user);
    const cleanOutletId = this.cleanText(query.outletId, 80);
    const accessibleOutletIds = await this.getAccessibleOutletIds(context);
    if (
      accessibleOutletIds !== null &&
      cleanOutletId &&
      !accessibleOutletIds.includes(cleanOutletId)
    ) {
      throw new ForbiddenException("Outlet access is required.");
    }
    const outlet = cleanOutletId
      ? await this.resolveOutlet(context.businessId, cleanOutletId)
      : null;
    const cleanTerminalId = this.cleanText(query.terminalId, 80);
    const terminal = cleanTerminalId
      ? await this.resolveTerminal(
          this.prisma,
          context.businessId,
          outlet?.id,
          cleanTerminalId,
        )
      : null;
    const status = this.parseBusinessDayStatus(query.status);
    const search = this.cleanText(query.search, 120);
    const { page, pageSize, skip } = parsePagination(query, {
      defaultPageSize: 25,
      maxPage: 1_000_000,
      maxPageSize: 250,
    });
    const dateRange = this.buildBusinessDateRange(query.from, query.to);

    const searchOr: Prisma.BusinessDayWhereInput[] = [];
    if (search) {
      searchOr.push(
        { openedByName: { contains: search, mode: "insensitive" } },
        { closedByName: { contains: search, mode: "insensitive" } },
        { closeNote: { contains: search, mode: "insensitive" } },
        {
          outlet: {
            is: {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { code: { contains: search, mode: "insensitive" } },
              ],
            },
          },
        },
      );
      if (/^\d{4}-\d{2}-\d{2}$/.test(search)) {
        searchOr.push({ businessDate: this.businessDateToDate(search) });
      }
    }

    const where: Prisma.BusinessDayWhereInput = {
      businessId: context.businessId,
      ...(outlet
        ? { outletId: outlet.id }
        : accessibleOutletIds !== null
          ? { outletId: { in: accessibleOutletIds } }
          : {}),
      ...(status ? { status } : {}),
      ...(dateRange ? { businessDate: dateRange } : {}),
      ...(terminal
        ? {
            cashSessions: {
              some: {
                terminalId: terminal.id,
              },
            },
          }
        : {}),
      ...(searchOr.length ? { OR: searchOr } : {}),
    };

    const [rows, total, statusGroups, businessTotals] = await Promise.all([
      this.prisma.businessDay.findMany({
        where,
        include: {
          outlet: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
        },
        orderBy: [{ businessDate: "desc" }, { openedAt: "desc" }],
        skip,
        take: pageSize,
      }),
      this.prisma.businessDay.count({ where }),
      this.prisma.businessDay.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      }),
      this.prisma.businessDay.aggregate({
        where,
        _sum: {
          openingCash: true,
          expectedCash: true,
          countedCash: true,
          cashDifference: true,
        },
      }),
    ]);

    const businessDayIds = rows.map((row) => row.id);
    const [sessionGroups, openSessionGroups, movementGroups] =
      await Promise.all([
        this.prisma.cashSession.groupBy({
          by: ["businessDayId"],
          where: {
            businessId: context.businessId,
            businessDayId: { in: businessDayIds },
            ...(terminal ? { terminalId: terminal.id } : {}),
          },
          _count: { _all: true },
          _sum: {
            openingCash: true,
            expectedCash: true,
            countedCash: true,
            difference: true,
          },
        }),
        this.prisma.cashSession.groupBy({
          by: ["businessDayId"],
          where: {
            businessId: context.businessId,
            businessDayId: { in: businessDayIds },
            status: CashSessionStatus.Open,
            ...(terminal ? { terminalId: terminal.id } : {}),
          },
          _count: { _all: true },
        }),
        this.prisma.cashMovement.groupBy({
          by: ["businessDayId"],
          where: {
            businessId: context.businessId,
            businessDayId: { in: businessDayIds },
          },
          _count: { _all: true },
          _sum: { amount: true },
        }),
      ]);

    const sessionByDay = new Map<string, CashSessionHistoryAggregate>(
      sessionGroups
        .filter((group) => Boolean(group.businessDayId))
        .map((group) => [
          group.businessDayId as string,
          group as CashSessionHistoryAggregate,
        ]),
    );
    const openSessionsByDay = new Map<string, number>(
      openSessionGroups
        .filter((group) => Boolean(group.businessDayId))
        .map((group) => [group.businessDayId as string, group._count._all]),
    );
    const movementsByDay = new Map<string, CashMovementHistoryAggregate>(
      movementGroups
        .filter((group) => Boolean(group.businessDayId))
        .map((group) => [
          group.businessDayId as string,
          group as CashMovementHistoryAggregate,
        ]),
    );

    const records = rows.map((businessDay) => {
      const cashSummary = sessionByDay.get(businessDay.id);
      const movementSummary = movementsByDay.get(businessDay.id);
      return {
        id: businessDay.id,
        businessId: businessDay.businessId,
        outletId: businessDay.outletId,
        outletName: businessDay.outlet?.name || null,
        outletCode: businessDay.outlet?.code || null,
        terminalId: terminal?.id || null,
        terminalName: terminal?.name || null,
        businessDate: this.dateKeyFromDate(businessDay.businessDate),
        status: businessDay.status,
        openingTime: businessDay.openingTime,
        cutoffTime: businessDay.cutoffTime,
        timezone: businessDay.timezone,
        openedAt: businessDay.openedAt,
        closedAt: businessDay.closedAt,
        openedById: businessDay.openedById,
        openedByName: businessDay.openedByName,
        closedById: businessDay.closedById,
        closedByName: businessDay.closedByName,
        openingCash: businessDay.openingCash,
        expectedCash: businessDay.expectedCash,
        countedCash: businessDay.countedCash,
        cashDifference: businessDay.cashDifference,
        unresolvedCount: businessDay.unresolvedCount,
        closeNote: businessDay.closeNote,
        cashSessionCount: cashSummary?._count._all ?? 0,
        openCashSessionCount: openSessionsByDay.get(businessDay.id) ?? 0,
        cashOpeningTotal:
          cashSummary?._sum.openingCash ?? new Prisma.Decimal(0),
        cashExpectedTotal:
          cashSummary?._sum.expectedCash ?? new Prisma.Decimal(0),
        cashCountedTotal:
          cashSummary?._sum.countedCash ?? new Prisma.Decimal(0),
        cashDifferenceTotal:
          cashSummary?._sum.difference ?? new Prisma.Decimal(0),
        cashMovementCount: movementSummary?._count._all ?? 0,
        cashMovementTotal:
          movementSummary?._sum.amount ?? new Prisma.Decimal(0),
      };
    });

    const countByStatus = new Map(
      statusGroups.map((group) => [group.status, group._count._all]),
    );
    const pagination = buildPaginationMeta(
      { page, pageSize, total, itemCount: records.length },
      { emptyTotalPages: 0, clampPageToTotal: false },
    );
    const totals = {
      businessDays: total,
      openDays: countByStatus.get(BusinessDayStatus.OPEN) ?? 0,
      closingDays: countByStatus.get(BusinessDayStatus.CLOSING) ?? 0,
      closedDays: countByStatus.get(BusinessDayStatus.CLOSED) ?? 0,
      openingCash: businessTotals._sum.openingCash ?? new Prisma.Decimal(0),
      expectedCash: businessTotals._sum.expectedCash ?? new Prisma.Decimal(0),
      countedCash: businessTotals._sum.countedCash ?? new Prisma.Decimal(0),
      cashDifference:
        businessTotals._sum.cashDifference ?? new Prisma.Decimal(0),
    };
    return {
      records,
      items: records,
      totals,
      pagination,
      total,
      page,
      pageSize,
      limit: pageSize,
      take: pageSize,
      totalPages: pagination.totalPages,
      hasMore: pagination.hasNextPage,
      filters: {
        outletId: outlet?.id || null,
        terminalId: terminal?.id || null,
        status: status || null,
        search: search || null,
        from: this.normalizeOptionalBusinessDate(query.from) || null,
        to: this.normalizeOptionalBusinessDate(query.to) || null,
      },
    };
  }

  async getBusinessDayDetail(
    user: AuthenticatedUser | undefined,
    businessDayId: string,
    outletId?: string,
  ) {
    const context = this.requireBusinessContext(user);
    const businessDay = await this.getBusinessDayForRead(
      context.businessId,
      businessDayId,
      outletId,
    );
    await this.requireAuthorizedOutletId(context, businessDay.outletId);
    const [closeCheck, cashSessions, cashMovements, cycles] = await Promise.all([
      this.buildCloseCheck(context.businessId, businessDay.id),
      this.prisma.cashSession.findMany({
        where: {
          businessId: context.businessId,
          businessDayId: businessDay.id,
        },
        orderBy: { openedAt: "asc" },
      }),
      this.prisma.cashMovement.findMany({
        where: {
          businessId: context.businessId,
          businessDayId: businessDay.id,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.businessDayCycle.findMany({
        where: { businessDayId: businessDay.id },
        orderBy: { sequenceNumber: "asc" },
      }),
    ]);
    const terminalIds = [
      ...new Set(
        cashSessions
          .map((session) => session.terminalId)
          .filter((terminalId): terminalId is string => Boolean(terminalId)),
      ),
    ];
    const terminals = terminalIds.length
      ? await this.prisma.terminal.findMany({
          where: {
            businessId: context.businessId,
            id: { in: terminalIds },
          },
          select: { id: true, name: true, code: true },
        })
      : [];
    const terminalById = new Map<
      string,
      Pick<Terminal, "id" | "name" | "code">
    >(terminals.map((terminal) => [terminal.id, terminal]));

    return {
      businessDay: {
        ...businessDay,
        businessDate: this.dateKeyFromDate(businessDay.businessDate),
        outletName: businessDay.outlet?.name || null,
        outletCode: businessDay.outlet?.code || null,
      },
      cashSessions: cashSessions.map((session) => ({
        ...session,
        terminalName: session.terminalId
          ? terminalById.get(session.terminalId)?.name || null
          : null,
        terminalCode: session.terminalId
          ? terminalById.get(session.terminalId)?.code || null
          : null,
      })),
      cashMovements,
      cycles,
      timeline: cycles.flatMap((cycle) => {
        const events: Array<Record<string, unknown>> = [{
          type: cycle.type === BusinessDayCycleType.RESUME ? "RESUMED" : "OPENED",
          at: cycle.openedAt, cycleNumber: cycle.sequenceNumber, operatorName: cycle.openedByName,
          openingCash: cycle.openingCash, previousClosingCash: cycle.previousClosingCash,
          difference: cycle.openingDifference, resumeReasonCode: cycle.resumeReasonCode, resumeReasonText: cycle.resumeReasonText,
        }];
        if (cycle.closedAt) events.push({ type: "CLOSED", at: cycle.closedAt, cycleNumber: cycle.sequenceNumber, operatorName: cycle.closedByName, expectedCash: cycle.expectedClosingCash, countedCash: cycle.countedClosingCash, difference: cycle.closingDifference, varianceReason: cycle.closingVarianceReason });
        return events;
      }),
      closeCheck,
    };
  }

  async getBusinessDayCashSessions(
    user: AuthenticatedUser | undefined,
    businessDayId: string,
    options: { outletId?: string; terminalId?: string } = {},
  ) {
    const context = this.requireBusinessContext(user);
    const businessDay = await this.getBusinessDayForRead(
      context.businessId,
      businessDayId,
      options.outletId,
    );
    await this.requireAuthorizedOutletId(context, businessDay.outletId);
    const terminalId = this.cleanText(options.terminalId, 80);
    const sessions = await this.prisma.cashSession.findMany({
      where: {
        businessId: context.businessId,
        businessDayId: businessDay.id,
        ...(terminalId ? { terminalId } : {}),
      },
      orderBy: [{ openedAt: "asc" }, { sessionNumber: "asc" }],
    });
    return {
      businessDay,
      sessions,
      total: sessions.length,
    };
  }

  async getBusinessDayCashMovements(
    user: AuthenticatedUser | undefined,
    businessDayId: string,
    outletId?: string,
  ) {
    const context = this.requireBusinessContext(user);
    const businessDay = await this.getBusinessDayForRead(
      context.businessId,
      businessDayId,
      outletId,
    );
    await this.requireAuthorizedOutletId(context, businessDay.outletId);
    const movements = await this.prisma.cashMovement.findMany({
      where: {
        businessId: context.businessId,
        businessDayId: businessDay.id,
      },
      orderBy: { createdAt: "asc" },
    });
    return {
      businessDay,
      movements,
      total: movements.length,
    };
  }

  async validateBusinessDayOpen(businessId: string, outletId?: string) {
    const outlet = await this.resolveOutlet(businessId, outletId);
    const businessDay = await this.findOpenBusinessDay(businessId, outlet.id);
    if (!businessDay) {
      throw new BadRequestException({
        code: "BUSINESS_DAY_NOT_OPEN",
        message:
          "No active business day is open for this outlet. Use Day In before continuing.",
        outletId: outlet.id,
      });
    }
    return businessDay;
  }
  resolveBusinessDayForTimestamp(
    timestamp: Date,
    cutoffTime = DEFAULT_CUTOFF_TIME,
    timezone = DEFAULT_TIMEZONE,
  ) {
    const cleanCutoff = this.normalizeTime(cutoffTime);
    const cleanTimezone = this.cleanText(timezone, 80) || DEFAULT_TIMEZONE;
    const parts = this.getZonedDateParts(timestamp, cleanTimezone);
    const currentMinutes = parts.hour * 60 + parts.minute;
    const cutoffMinutes = this.timeToMinutes(cleanCutoff);
    const localDate = `${parts.year}-${parts.month}-${parts.day}`;
    const businessDate =
      currentMinutes < cutoffMinutes
        ? this.addDaysToDateKey(localDate, -1)
        : localDate;
    return {
      businessDate,
      cutoffTime: cleanCutoff,
      timezone: cleanTimezone,
      timestamp: timestamp.toISOString(),
    };
  }

  private parseBusinessDayStatus(value: unknown) {
    const raw = this.cleanText(value, 20).toUpperCase();
    if (!raw || raw === "ALL") return undefined;
    const allowed = Object.values(BusinessDayStatus) as string[];
    if (!allowed.includes(raw)) {
      throw new BadRequestException({
        code: "INVALID_BUSINESS_DAY_STATUS",
        message: "Invalid business day status filter.",
        status: raw,
      });
    }
    return raw as BusinessDayStatus;
  }

  private buildBusinessDateRange(from?: string, to?: string) {
    const cleanFrom = this.normalizeOptionalBusinessDate(from);
    const cleanTo = this.normalizeOptionalBusinessDate(to);
    if (!cleanFrom && !cleanTo) return undefined;
    if (cleanFrom && cleanTo && cleanFrom > cleanTo) {
      throw new BadRequestException({
        code: "INVALID_BUSINESS_DATE_RANGE",
        message: "The From date cannot be after the To date.",
        from: cleanFrom,
        to: cleanTo,
      });
    }
    const range: Prisma.DateTimeFilter = {};
    if (cleanFrom) range.gte = this.businessDateToDate(cleanFrom);
    if (cleanTo) range.lte = this.businessDateToDate(cleanTo);
    return range;
  }

  private normalizeOptionalBusinessDate(value: unknown) {
    const raw = this.cleanText(value, 10);
    if (!raw) return "";
    return this.normalizeBusinessDate(raw);
  }

  private dateKeyFromDate(value: Date | string | null | undefined) {
    if (!value) return "";
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return date.toISOString().slice(0, 10);
  }

  private async getBusinessDayForRead(
    businessId: string,
    businessDayId: string,
    outletId?: string,
  ) {
    const cleanBusinessDayId = this.cleanText(businessDayId, 80);
    if (!cleanBusinessDayId) {
      throw new BadRequestException({
        code: "BUSINESS_DAY_ID_REQUIRED",
        message: "Business day id is required.",
      });
    }
    const cleanOutletId = this.cleanText(outletId, 80);
    const businessDay = await this.prisma.businessDay.findFirst({
      where: {
        id: cleanBusinessDayId,
        businessId,
        ...(cleanOutletId ? { outletId: cleanOutletId } : {}),
      },
      include: {
        outlet: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });
    if (!businessDay) {
      throw new NotFoundException({
        code: "BUSINESS_DAY_NOT_FOUND",
        message: "Business day was not found for this business/outlet.",
        businessDayId: cleanBusinessDayId,
      });
    }
    return businessDay;
  }

  private async findOpenBusinessDay(businessId: string, outletId?: string) {
    const where: Prisma.BusinessDayWhereInput = {
      businessId,
      status: {
        in: [BusinessDayStatus.OPEN, BusinessDayStatus.CLOSING],
      },
    };
    if (outletId) {
      where.outletId = outletId;
    }
    return this.prisma.businessDay.findFirst({
      where,
      orderBy: { openedAt: "desc" },
    });
  }
  private async getTargetOpenBusinessDay(
    businessId: string,
    outletId?: string,
    businessDayId?: string,
  ) {
    const businessDay = businessDayId
      ? await this.prisma.businessDay.findFirst({
          where: {
            id: businessDayId,
            businessId,
            ...(outletId ? { outletId } : {}),
          },
        })
      : await this.findOpenBusinessDay(businessId, outletId);
    if (!businessDay) {
      throw new NotFoundException({
        code: "BUSINESS_DAY_NOT_FOUND",
        message: "No open business day was found for this outlet.",
        outletId,
      });
    }
    if (businessDay.status === BusinessDayStatus.CLOSED) {
      throw new BadRequestException({
        code: "BUSINESS_DAY_ALREADY_CLOSED",
        message: "This business day is already closed.",
        businessDayId: businessDay.id,
      });
    }
    return businessDay;
  }
  private async findPreviousClosingReference(
    db: PrismaService | Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    terminalId: string,
    beforeBusinessDate: Date,
  ) {
    const previousBusinessDay = await db.businessDay.findFirst({
      where: {
        businessId,
        outletId,
        status: BusinessDayStatus.CLOSED,
        businessDate: { lt: beforeBusinessDate },
        cashSessions: {
          some: {
            terminalId,
            status: CashSessionStatus.Closed,
            countedCash: { not: null },
          },
        },
      },
      orderBy: [{ businessDate: "desc" }, { closedAt: "desc" }],
      select: {
        id: true,
        businessDate: true,
        cashSessions: {
          where: {
            terminalId,
            status: CashSessionStatus.Closed,
            countedCash: { not: null },
          },
          orderBy: { closedAt: "desc" },
          take: 1,
          select: {
            id: true,
            sessionNumber: true,
            countedCash: true,
            closedAt: true,
          },
        },
      },
    });
    const previousCashSession = previousBusinessDay?.cashSessions[0];
    if (!previousBusinessDay || !previousCashSession?.countedCash) {
      return null;
    }
    return {
      previousBusinessDayId: previousBusinessDay.id,
      previousBusinessDate: this.dateKeyFromDate(
        previousBusinessDay.businessDate,
      ),
      previousCashSessionId: previousCashSession.id,
      previousCashSessionNumber: previousCashSession.sessionNumber,
      previousClosingCash: this.toNumber(previousCashSession.countedCash),
    };
  }

  private async resolveTerminal(
    db: PrismaService | Prisma.TransactionClient,
    businessId: string,
    outletId: string | undefined,
    terminalId: string,
  ) {
    const cleanTerminalId = this.cleanText(terminalId, 80);
    const terminal = await db.terminal.findFirst({
      where: {
        id: cleanTerminalId,
        businessId,
        status: TerminalStatus.ACTIVE,
        ...(outletId ? { outletId } : {}),
      },
    });
    if (!terminal) {
      throw new NotFoundException({
        code: "TERMINAL_NOT_FOUND",
        message: outletId
          ? "The selected terminal was not found, is inactive, or does not belong to the selected outlet."
          : "The selected terminal was not found or is inactive.",
        outletId,
        terminalId: cleanTerminalId,
      });
    }
    return terminal;
  }

  private async acquireTransactionLock(
    tx: Prisma.TransactionClient,
    lockKey: string,
  ) {
    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      )
      SELECT 1::int AS "acquired"
      FROM advisory_lock
    `);
  }

  private buildCashSessionNumber(count: number) {
    const date = new Date();
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("");
    return `CS-${stamp}-${String(count + 1).padStart(4, "0")}`;
  }

  private async buildCloseCheck(
    businessId: string,
    businessDayId: string,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
    context: CloseCheckContext = {},
  ) {
    const MAX_DETAILS = 50;
    const activeOrderItemWhere = {
      status: { not: OrderItemStatus.CANCELLED },
    };
    const unresolvedSettlementStatuses = [
      PaymentSettlementStatus.Pending,
      PaymentSettlementStatus.Processing,
      PaymentSettlementStatus.PartiallySettled,
      PaymentSettlementStatus.Disputed,
    ];

    const [candidateOpenOrders, billedOrders, finalizedInvoices, digitalReceipts, openCashSessions] =
      await Promise.all([
        db.order.findMany({
          where: {
            businessId,
            businessDayId,
            OR: [
              {
                status: { in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN] },
                items: { some: activeOrderItemWhere },
              },
              {
                status: OrderStatus.SETTLED,
                OR: [
                  {
                    tableId: { not: null },
                    productionTickets: {
                      some: {
                        status: {
                          in: [
                            ProductionTicketStatus.PENDING,
                            ProductionTicketStatus.PRINTED,
                            ProductionTicketStatus.IN_PROGRESS,
                          ],
                        },
                      },
                    },
                  },
                  {
                    tableId: null,
                    takeawayCompletedAt: null,
                  },
                ],
              },
            ],
          },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            customerName: true,
            updatedAt: true,
            table: { select: { id: true, name: true } },
            taxInvoice: {
              select: {
                id: true,
                invoiceCode: true,
                status: true,
                grandTotal: true,
                customerPayableAmount: true,
              },
            },
            _count: { select: { items: true } },
          },
          orderBy: { updatedAt: "desc" },
        }),
        db.order.findMany({
          where: {
            businessId,
            businessDayId,
            status: OrderStatus.BILLED,
          },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            customerName: true,
            updatedAt: true,
            table: { select: { id: true, name: true } },
            taxInvoice: {
              select: {
                id: true,
                invoiceCode: true,
                status: true,
                grandTotal: true,
                customerPayableAmount: true,
              },
            },
            _count: { select: { items: true } },
          },
          orderBy: { updatedAt: "desc" },
        }),
        db.taxInvoice.findMany({
          where: {
            businessId,
            businessDayId,
            status: TaxInvoiceStatus.FINALIZED,
          },
          select: {
            id: true,
            invoiceCode: true,
            grandTotal: true,
            customerPayableAmount: true,
            finalizedAt: true,
            orderId: true,
            order: {
              select: {
                id: true,
                orderNumber: true,
                status: true,
                customerName: true,
                table: { select: { id: true, name: true } },
              },
            },
          },
          orderBy: { finalizedAt: "desc" },
        }),
        db.paymentReceipt.findMany({
          where: {
            businessId,
            businessDayId,
            status: {
              notIn: [
                PaymentStatus.Voided,
                PaymentStatus.Refunded,
                PaymentStatus.Failed,
              ],
            },
            parts: {
              some: {
                method: {
                  in: [
                    PaymentMethod.Card,
                    PaymentMethod.DigitalPayment,
                    PaymentMethod.Cheque,
                  ],
                },
                settlementStatus: { in: unresolvedSettlementStatuses },
              },
            },
          },
          select: {
            id: true,
            receiptNumber: true,
            orderId: true,
            taxInvoiceId: true,
            method: true,
            amount: true,
            status: true,
            settlementStatus: true,
            referenceNumber: true,
            provider: true,
            bankName: true,
            receivedAt: true,
          },
          orderBy: { receivedAt: "desc" },
        }),
        db.cashSession.findMany({
          where: {
            businessId,
            businessDayId,
            ...(context.outletId ? { outletId: context.outletId } : {}),
            status: CashSessionStatus.Open,
          },
          select: {
            id: true,
            sessionNumber: true,
            terminalId: true,
            openedAt: true,
            openedByName: true,
            openingCash: true,
            expectedCash: true,
          },
          orderBy: { openedAt: "desc" },
        }),
      ]);

    const invoiceIds = finalizedInvoices.map((invoice) => invoice.id);
    const activePaymentGroups = invoiceIds.length
      ? await db.paymentReceipt.groupBy({
          by: ["taxInvoiceId"],
          where: {
            businessId,
            businessDayId,
            taxInvoiceId: { in: invoiceIds },
            status: {
              in: [
                PaymentStatus.Completed,
                PaymentStatus.Settled,
                PaymentStatus.PartiallySettled,
              ],
            },
          },
          _sum: { amount: true },
        })
      : [];
    const paidByInvoiceId = new Map<string, number>(
      activePaymentGroups
        .filter((row) => Boolean(row.taxInvoiceId))
        .map((row) => [
          String(row.taxInvoiceId),
          this.toMinorUnits(row._sum.amount ?? 0),
        ]),
    );
    const candidateOpenOrderIds = new Set(
      candidateOpenOrders.map((order) => order.id),
    );

    const integrityIssues: CloseCheckIntegrityIssue[] = [];
    const integrityKeys = new Set<string>();
    const addIntegrityIssue = (issue: CloseCheckIntegrityIssue) => {
      if (integrityKeys.has(issue.key)) return;
      integrityKeys.add(issue.key);
      integrityIssues.push(issue);
    };

    const openOrderDetails = candidateOpenOrders
      .filter((order) => {
        // SETTLED is financial truth, not necessarily operational completion.
        // A settled table order with live production, or a settled Take-away
        // still awaiting governed completion, remains a legitimate Day Out blocker.
        if (order.status === OrderStatus.SETTLED) return true;
        if (!order.taxInvoice) return true;
        addIntegrityIssue({
          key: `OPEN_ORDER_WITH_FINAL_INVOICE:${order.id}`,
          code: "OPEN_ORDER_WITH_FINAL_INVOICE",
          message: `Order #${order.orderNumber} is ${order.status} but already has finalized invoice ${order.taxInvoice.invoiceCode}.`,
          orderId: order.id,
          orderNumber: order.orderNumber,
          invoiceId: order.taxInvoice.id,
          invoiceCode: order.taxInvoice.invoiceCode,
        });
        return false;
      })
      .map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        customerName: order.customerName,
        tableId: order.table?.id ?? null,
        tableName: order.table?.name ?? null,
        itemCount: order._count.items,
        updatedAt: order.updatedAt,
        operationalReason:
          order.status === OrderStatus.SETTLED
            ? order.table
              ? "PRODUCTION_PENDING_AFTER_SETTLEMENT"
              : "TAKEAWAY_FULFILLMENT_PENDING_AFTER_SETTLEMENT"
            : null,
      }));

    const billedUnsettledDetails: Array<Record<string, unknown>> = [];
    for (const order of billedOrders) {
      const invoice = order.taxInvoice;
      if (!invoice) {
        addIntegrityIssue({
          key: `BILLED_ORDER_WITHOUT_INVOICE:${order.id}`,
          code: "BILLED_ORDER_WITHOUT_INVOICE",
          message: `Order #${order.orderNumber} is billed but has no finalized tax invoice.`,
          orderId: order.id,
          orderNumber: order.orderNumber,
        });
        continue;
      }
      const fiscalTotalMinor = this.toMinorUnits(invoice.grandTotal);
      const payableMinor = this.toMinorUnits(
        invoice.customerPayableAmount ?? invoice.grandTotal,
      );
      const paidMinor = paidByInvoiceId.get(invoice.id) ?? 0;
      const balanceMinor = Math.max(0, payableMinor - paidMinor);
      if (balanceMinor <= 0) {
        addIntegrityIssue({
          key: `PAID_ORDER_STILL_BILLED:${order.id}`,
          code: "PAID_ORDER_STILL_BILLED",
          message: `Order #${order.orderNumber} is still BILLED although invoice ${invoice.invoiceCode} has no remaining balance.`,
          orderId: order.id,
          orderNumber: order.orderNumber,
          invoiceId: invoice.id,
          invoiceCode: invoice.invoiceCode,
          balance: 0,
        });
        continue;
      }
      billedUnsettledDetails.push({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        customerName: order.customerName,
        tableId: order.table?.id ?? null,
        tableName: order.table?.name ?? null,
        itemCount: order._count.items,
        invoiceId: invoice.id,
        invoiceCode: invoice.invoiceCode,
        grandTotal: this.fromMinorUnits(fiscalTotalMinor),
        customerPayable: this.fromMinorUnits(payableMinor),
        paidAmount: this.fromMinorUnits(paidMinor),
        balance: this.fromMinorUnits(balanceMinor),
        updatedAt: order.updatedAt,
      });
    }

    const legacyUnpaidInvoiceDetails: Array<Record<string, unknown>> = [];
    for (const invoice of finalizedInvoices) {
      const fiscalTotalMinor = this.toMinorUnits(invoice.grandTotal);
      const payableMinor = this.toMinorUnits(
        invoice.customerPayableAmount ?? invoice.grandTotal,
      );
      const paidMinor = paidByInvoiceId.get(invoice.id) ?? 0;
      const balanceMinor = Math.max(0, payableMinor - paidMinor);
      const orderStatus = invoice.order.status;
      if (orderStatus === OrderStatus.BILLED) continue;
      if (
        orderStatus === OrderStatus.OPEN ||
        orderStatus === OrderStatus.SENT_TO_KITCHEN
      ) {
        if (!candidateOpenOrderIds.has(invoice.orderId)) {
          addIntegrityIssue({
            key: `FINAL_INVOICE_ON_EMPTY_OPEN_ORDER:${invoice.orderId}`,
            code: "FINAL_INVOICE_ON_EMPTY_OPEN_ORDER",
            message: `Invoice ${invoice.invoiceCode} belongs to an ${orderStatus} order with no active items.`,
            orderId: invoice.orderId,
            orderNumber: invoice.order.orderNumber,
            invoiceId: invoice.id,
            invoiceCode: invoice.invoiceCode,
            balance: this.fromMinorUnits(balanceMinor),
          });
        }
        continue;
      }
      if (
        orderStatus === OrderStatus.SETTLED ||
        orderStatus === OrderStatus.COMPLETED
      ) {
        if (balanceMinor > 0) {
          addIntegrityIssue({
            key: `SETTLED_ORDER_WITH_BALANCE:${invoice.orderId}`,
            code: "SETTLED_ORDER_WITH_BALANCE",
            message: `Order #${invoice.order.orderNumber} is ${orderStatus} but invoice ${invoice.invoiceCode} still has Rs. ${this.fromMinorUnits(balanceMinor).toFixed(2)} due.`,
            orderId: invoice.orderId,
            orderNumber: invoice.order.orderNumber,
            invoiceId: invoice.id,
            invoiceCode: invoice.invoiceCode,
            balance: this.fromMinorUnits(balanceMinor),
          });
        }
        continue;
      }
      if (orderStatus === OrderStatus.CANCELLED) {
        if (balanceMinor > 0) {
          legacyUnpaidInvoiceDetails.push({
            invoiceId: invoice.id,
            invoiceCode: invoice.invoiceCode,
            orderId: invoice.orderId,
            orderNumber: invoice.order.orderNumber,
            orderStatus,
            customerName: invoice.order.customerName,
            tableId: invoice.order.table?.id ?? null,
            tableName: invoice.order.table?.name ?? null,
            grandTotal: this.fromMinorUnits(fiscalTotalMinor),
            customerPayable: this.fromMinorUnits(payableMinor),
            paidAmount: this.fromMinorUnits(paidMinor),
            balance: this.fromMinorUnits(balanceMinor),
            finalizedAt: invoice.finalizedAt,
          });
        } else {
          addIntegrityIssue({
            key: `CANCELLED_ORDER_WITH_FINAL_INVOICE:${invoice.orderId}`,
            code: "CANCELLED_ORDER_WITH_FINAL_INVOICE",
            message: `Cancelled order #${invoice.order.orderNumber} still has finalized invoice ${invoice.invoiceCode}.`,
            orderId: invoice.orderId,
            orderNumber: invoice.order.orderNumber,
            invoiceId: invoice.id,
            invoiceCode: invoice.invoiceCode,
            balance: 0,
          });
        }
      }
    }

    const terminalIds = [
      ...new Set(
        openCashSessions
          .map((session) => session.terminalId)
          .filter((terminalId): terminalId is string => Boolean(terminalId)),
      ),
    ];
    const terminals = terminalIds.length
      ? await db.terminal.findMany({
          where: {
            businessId,
            id: { in: terminalIds },
          },
          select: {
            id: true,
            name: true,
            code: true,
          },
        })
      : [];
    const terminalById = new Map(
      terminals.map((terminal) => [terminal.id, terminal]),
    );
    const openCashSessionDetails = openCashSessions.map((session) => ({
      ...session,
      terminalName: session.terminalId
        ? terminalById.get(session.terminalId)?.name || "Operational Station"
        : "Operational Station",
      terminalCode: session.terminalId
        ? terminalById.get(session.terminalId)?.code || null
        : null,
      openingCash: this.toNumber(session.openingCash),
      expectedCash: this.toNumber(session.expectedCash),
    }));

    const pendingClearingReceipts = digitalReceipts.length;
    const unresolved = {
      openOrders: openOrderDetails.length,
      billedUnsettledOrders: billedUnsettledDetails.length,
      finalizedUnpaidInvoices: legacyUnpaidInvoiceDetails.length,
      // Compatibility alias retained for older clients. This is clearing
      // exposure, not a Day Out blocker.
      pendingDigitalReceipts: pendingClearingReceipts,
      pendingClearingReceipts,
      openCashSessions: openCashSessions.length,
      extraOpenCashSessions: openCashSessions.length,
      integrityIssues: integrityIssues.length,
    };
    const unresolvedCount =
      unresolved.openOrders +
      unresolved.billedUnsettledOrders +
      unresolved.finalizedUnpaidInvoices +
      unresolved.openCashSessions +
      unresolved.integrityIssues;
    const rawUnresolvedCount =
      unresolvedCount + unresolved.pendingClearingReceipts;

    return {
      canClose: unresolvedCount === 0,
      unresolvedCount,
      rawUnresolvedCount,
      blockersExceptCurrentCashSession: unresolvedCount,
      currentCashSessionCanCloseWithDayOut: false,
      currentCashSession: null,
      unresolved,
      details: {
        openOrders: openOrderDetails.slice(0, MAX_DETAILS),
        billedUnsettledOrders: billedUnsettledDetails.slice(0, MAX_DETAILS),
        finalizedUnpaidInvoices: legacyUnpaidInvoiceDetails.slice(
          0,
          MAX_DETAILS,
        ),
        pendingDigitalReceipts: digitalReceipts
          .slice(0, MAX_DETAILS)
          .map((receipt) => ({
            ...receipt,
            amount: this.toNumber(receipt.amount),
          })),
        pendingClearingReceipts: digitalReceipts
          .slice(0, MAX_DETAILS)
          .map((receipt) => ({
            ...receipt,
            amount: this.toNumber(receipt.amount),
          })),
        extraOpenCashSessions: openCashSessionDetails.slice(0, MAX_DETAILS),
        integrityIssues: integrityIssues.slice(0, MAX_DETAILS),
      },
      detailsTruncated: {
        openOrders: openOrderDetails.length > MAX_DETAILS,
        billedUnsettledOrders:
          billedUnsettledDetails.length > MAX_DETAILS,
        finalizedUnpaidInvoices:
          legacyUnpaidInvoiceDetails.length > MAX_DETAILS,
        pendingDigitalReceipts: digitalReceipts.length > MAX_DETAILS,
        pendingClearingReceipts: digitalReceipts.length > MAX_DETAILS,
        extraOpenCashSessions:
          openCashSessionDetails.length > MAX_DETAILS,
        integrityIssues: integrityIssues.length > MAX_DETAILS,
      },
      recommendedActions: [
        unresolved.openOrders > 0
          ? "Complete or cancel the listed open orders"
          : null,
        unresolved.billedUnsettledOrders > 0
          ? "Settle the listed billed orders from Payments"
          : null,
        unresolved.finalizedUnpaidInvoices > 0
          ? "Review the listed legacy unpaid invoices"
          : null,
        unresolved.pendingClearingReceipts > 0
          ? "Review carry-forward E-Wallet, Card and Cheque clearing exposure in Operations Settlement"
          : null,
        unresolved.openCashSessions > 0
          ? "Close and reconcile every listed station drawer in Payments → Cash Drawer"
          : null,
        unresolved.integrityIssues > 0
          ? "Resolve the listed data integrity issues before Day Out"
          : null,
      ].filter((action): action is string => Boolean(action)),
    };
  }

  private decimalFromNumber(value: number) {
    return roundFinancialCurrency(value);
  }

  private toNumber(value: unknown) {
    if (value instanceof Prisma.Decimal) return Number(value);
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private toMinorUnits(value: unknown) {
    return financialCurrencyToMinorUnits(this.toNumber(value));
  }

  private fromMinorUnits(value: number) {
    return financialMinorUnitsToNumber(value);
  }

  private async calculateAccountableSessionExpected(
    db: PrismaService | Prisma.TransactionClient,
    businessDayId: string,
    cashSessionId: string,
    physicalExpectedCash: number,
  ) {
    const businessDay = await db.businessDay.findUnique({
      where: { id: businessDayId },
      select: {
        businessId: true,
        openingCash: true,
      },
    });
    if (!businessDay) {
      throw new NotFoundException({
        code: "BUSINESS_DAY_NOT_FOUND",
        message: "Business day was not found.",
      });
    }

    const [cashPayments, movements] = await Promise.all([
      db.paymentReceipt.findMany({
        where: {
          businessId: businessDay.businessId,
          businessDayId,
          method: { in: [PaymentMethod.Cash, PaymentMethod.Mixed] },
        },
        include: { parts: true },
      }),
      db.cashMovement.findMany({
        where: {
          businessId: businessDay.businessId,
          businessDayId,
        },
        select: {
          direction: true,
          amount: true,
          note: true,
        },
      }),
    ]);

    const calculation = calculateCanonicalCashTotals({
      openingCash: businessDay.openingCash,
      payments: cashPayments,
      movements,
    });
    const cumulativePhysicalDifference =
      Math.round(
        (physicalExpectedCash - calculation.expectedCash) * 100,
      ) / 100;

    return {
      physicalExpectedCash,
      accountableExpectedCash: calculation.expectedCash,
      carriedOpeningDifference: cumulativePhysicalDifference,
      initialOpeningCash: calculation.openingCash,
      paymentCashIn: calculation.paymentCashIn,
      paymentCashOut: calculation.paymentCashOut,
      refundCashIn: calculation.refundCashIn,
      refundCashOut: calculation.refundCashOut,
      movementCashIn: calculation.movementCashIn,
      movementCashOut: calculation.movementCashOut,
      cashSessionId,
    };
  }

  private async calculateCashSessionExpected(
    tx: PrismaService | Prisma.TransactionClient,
    businessId: string,
    sessionId: string,
  ) {
    const session = await tx.cashSession.findFirst({
      where: { id: sessionId, businessId },
      select: { openingCash: true },
    });
    if (!session) {
      throw new NotFoundException({
        code: "CASH_SESSION_NOT_FOUND",
        message: "Cash drawer session not found.",
      });
    }
    const [cashPayments, movements] = await Promise.all([
      tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId: sessionId,
          method: { in: [PaymentMethod.Cash, PaymentMethod.Mixed] },
        },
        include: { parts: true },
      }),
      tx.cashMovement.findMany({
        where: { businessId, cashSessionId: sessionId },
        select: { direction: true, amount: true, note: true },
      }),
    ]);
    return calculateCanonicalCashTotals({
      openingCash: session.openingCash,
      payments: cashPayments,
      movements,
    });
  }

  // B11 outlet boundary: Business ownership is not employee outlet permission.
  // Keep this in the service so a client-provided outlet header cannot authorize
  // an unrelated outletId in the query, body, or business-day record.
  private isUnrestrictedOutletOperator(context: BusinessDayContext): boolean {
    const role = String(context.role || "").trim().toUpperCase();
    return [
      "OWNER", "SUPPORT_ADMIN", "SALES_ADMIN", "SUPER_ADMIN",
      "SOFTZENO_ADMIN", "SOFTZENO_STAFF",
    ].includes(role);
  }

  private async getAccessibleOutletIds(
    context: BusinessDayContext,
  ): Promise<string[] | null> {
    if (this.isUnrestrictedOutletOperator(context)) return null;
    if (!context.userId) {
      throw new ForbiddenException("Authenticated outlet access is required.");
    }
    const accesses = await this.prisma.userOutletAccess.findMany({
      where: {
        userId: context.userId,
        businessId: context.businessId,
        isActive: true,
        outlet: { status: OutletStatus.ACTIVE },
      },
      select: { outletId: true },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
    const ids = [...new Set(accesses.map((row) => row.outletId))];
    if (!ids.length) {
      throw new ForbiddenException("Active outlet assignment is required.");
    }
    return ids;
  }

  private async requireAuthorizedOutletId(
    context: BusinessDayContext,
    outletId: string | null,
  ): Promise<void> {
    const allowedIds = await this.getAccessibleOutletIds(context);
    // Legacy BusinessDay records may have no outletId. Never infer an outlet
    // from the request header, default outlet, or a staff assignment for them.
    // Only users already entitled to Business-wide access may read such rows.
    if (!outletId) {
      if (allowedIds !== null) {
        throw new ForbiddenException("Outlet access is required for this business day.");
      }
      return;
    }
    if (allowedIds !== null && !allowedIds.includes(outletId)) {
      throw new ForbiddenException("Outlet access is required.");
    }
  }

  private async resolveAuthorizedOutlet(
    context: BusinessDayContext,
    outletId?: string,
  ) {
    const allowedIds = await this.getAccessibleOutletIds(context);
    const requestedOutletId = this.cleanText(outletId, 80);
    if (
      allowedIds !== null &&
      requestedOutletId &&
      !allowedIds.includes(requestedOutletId)
    ) {
      throw new ForbiddenException("Outlet access is required.");
    }
    // An omitted outlet must not silently select the Business-wide default
    // when a restricted employee is assigned to a different outlet.
    const authorizedOutletId = requestedOutletId || allowedIds?.[0];
    return this.resolveOutlet(context.businessId, authorizedOutletId);
  }

  private async resolveOutlet(businessId: string, outletId?: string) {
    const cleanOutletId = this.cleanText(outletId, 80);
    if (cleanOutletId) {
      const outlet = await this.prisma.outlet.findFirst({
        where: {
          id: cleanOutletId,
          businessId,
          status: OutletStatus.ACTIVE,
        },
      });
      if (!outlet) {
        throw new NotFoundException({
          code: "OUTLET_NOT_FOUND",
          message: "The selected outlet was not found or is inactive.",
          outletId: cleanOutletId,
        });
      }
      return outlet;
    }
    const defaultOutlet = await this.prisma.outlet.findFirst({
      where: {
        businessId,
        status: OutletStatus.ACTIVE,
        isDefault: true,
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    if (defaultOutlet) {
      return defaultOutlet;
    }
    const firstActiveOutlet = await this.prisma.outlet.findFirst({
      where: {
        businessId,
        status: OutletStatus.ACTIVE,
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    if (!firstActiveOutlet) {
      throw new NotFoundException({
        code: "OUTLET_NOT_FOUND",
        message: "No active outlet exists for this business.",
      });
    }
    return firstActiveOutlet;
  }

  private requireBusinessContext(
    user: AuthenticatedUser | undefined,
  ): BusinessDayContext {
    if (!user?.businessId) {
      throw new ForbiddenException("Business context is required.");
    }
    return {
      businessId: user.businessId,
      userId: user.id,
      role: user.role,
      operatorName: this.operatorName(user),
    };
  }
  private requireManagerRole(context: BusinessDayContext, action: "close" | "resume" = "close") {
    if (context.role !== "OWNER" && context.role !== "MANAGER") {
      throw new ForbiddenException({
        code: action === "resume" ? "RESUME_PERMISSION_REQUIRED" : "BUSINESS_DAY_CLOSE_PERMISSION_REQUIRED",
        message: `Only OWNER or MANAGER can ${action} a business day.`,
      });
    }
  }
  private operatorName(user: AuthenticatedUser) {
    const email = this.cleanText(user.email, 120);
    if (!email) return "System";
    if (email.includes("@")) return email.split("@")[0] || "System";
    return email;
  }
  private cleanText(value: unknown, maxLength = 180) {
    if (value === undefined || value === null) return "";
    return String(value).trim().slice(0, maxLength);
  }
  private normalizeTime(value: unknown) {
    const raw = this.cleanText(value, 5) || DEFAULT_CUTOFF_TIME;
    const match = raw.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    if (!match) {
      throw new BadRequestException({
        code: "INVALID_BUSINESS_DAY_TIME",
        message: "Business day time must be in HH:mm format.",
        value: raw,
      });
    }
    return raw;
  }
  private normalizeBusinessDate(value: unknown) {
    const raw = this.cleanText(value, 10);
    if (!raw) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      throw new BadRequestException({
        code: "INVALID_BUSINESS_DATE",
        message: "Business date must be in YYYY-MM-DD format.",
      });
    }
    const parsed = new Date(`${raw}T00:00:00.000Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== raw
    ) {
      throw new BadRequestException({
        code: "INVALID_BUSINESS_DATE",
        message: "Business date is not a valid calendar date.",
      });
    }
    return raw;
  }
  private businessDateToDate(dateKey: string) {
    return new Date(`${dateKey}T00:00:00.000Z`);
  }
  private businessDateDifference(openDateKey: string, currentDateKey: string) {
    const openTime = this.businessDateToDate(openDateKey).getTime();
    const currentTime = this.businessDateToDate(currentDateKey).getTime();
    if (!Number.isFinite(openTime) || !Number.isFinite(currentTime)) return 0;
    return Math.max(
      0,
      Math.floor((currentTime - openTime) / 86_400_000),
    );
  }
  private timeToMinutes(value: string) {
    const [hour, minute] = value.split(":").map((part) => Number(part));
    return hour * 60 + minute;
  }
  private getZonedDateParts(date: Date, timezone: string) {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter
      .formatToParts(date)
      .reduce<Record<string, string>>((current, part) => {
        current[part.type] = part.value;
        return current;
      }, {});
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      hour: Number(parts.hour),
      minute: Number(parts.minute),
    };
  }
  private addDaysToDateKey(dateKey: string, days: number) {
    const date = this.businessDateToDate(dateKey);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  private toMoney(value: unknown, fallback = 0) {
    const raw =
      value === undefined || value === null || value === "" ? fallback : value;
    const numberValue = Number(raw);
    if (!Number.isFinite(numberValue) || numberValue < 0) {
      throw new BadRequestException({
        code: "INVALID_MONEY_AMOUNT",
        message: "Amount must be a positive number.",
      });
    }
    return new Prisma.Decimal(Math.round(numberValue * 100) / 100);
  }
}
