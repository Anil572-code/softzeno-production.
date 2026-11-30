import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerLoyaltyAccount,
  CustomerLoyaltyProgram,
  CustomerStatus,
  LoyaltyAccountStatus,
  LoyaltyRedemptionStatus,
  LoyaltySourceType,
  LoyaltyTransactionType,
  OrderItemStatus,
  OrderStatus,
  Prisma,
  TaxInvoiceStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  AdjustLoyaltyPointsDto,
  ReserveLoyaltyRedemptionDto,
} from '../dto/loyalty-action.dto';
import type { CrmCheckoutAuthorize } from '../guards/crm-business-wide-scope.guard';
import { UpdateLoyaltyProgramDto } from '../dto/update-loyalty-program.dto';

@Injectable()
export class CustomerLoyaltyService {
  constructor(private readonly prisma: PrismaService) {}

  private cleanText(value: unknown) {
    return String(value ?? '').trim();
  }

  private jsonSnapshot(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private async acquireLocks(
    tx: Prisma.TransactionClient,
    keys: string[],
  ) {
    for (const key of [...new Set(keys.filter(Boolean))].sort()) {
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH advisory_lock AS (
          SELECT pg_advisory_xact_lock(hashtext(${key}))
        )
        SELECT 1::int AS "acquired"
        FROM advisory_lock
      `);
    }
  }

  private accountLockKey(businessId: string, customerId: string) {
    return `loyalty:account:${businessId}:${customerId}`;
  }

  private async createAudit(
    tx: Prisma.TransactionClient,
    args: {
      businessId: string;
      customerId?: string | null;
      accountId?: string | null;
      redemptionId?: string | null;
      actorUserId?: string | null;
      action: string;
      reason?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.loyaltyAuditEvent.create({
      data: {
        businessId: args.businessId,
        customerId: args.customerId || null,
        accountId: args.accountId || null,
        redemptionId: args.redemptionId || null,
        actorUserId: args.actorUserId || null,
        action: args.action,
        reason: args.reason || null,
        beforeState:
          args.beforeState === undefined
            ? undefined
            : this.jsonSnapshot(args.beforeState),
        afterState:
          args.afterState === undefined
            ? undefined
            : this.jsonSnapshot(args.afterState),
        metadata:
          args.metadata === undefined
            ? undefined
            : this.jsonSnapshot(args.metadata),
      },
    });
  }

  private serializeProgram(program: CustomerLoyaltyProgram) {
    return {
      ...program,
      currencyAmountPerPoint: program.currencyAmountPerPoint.toFixed(2),
      redemptionValuePerPoint: program.redemptionValuePerPoint.toFixed(2),
      maximumRedeemPercent: program.maximumRedeemPercent.toFixed(2),
    };
  }

  private serializeAccount(account: CustomerLoyaltyAccount) {
    return {
      ...account,
      availablePoints: account.pointsBalance - account.reservedPoints,
    };
  }

  private async getOrCreateProgramInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId?: string | null,
  ) {
    await this.acquireLocks(tx, [`loyalty:program:${businessId}`]);

    const existing = await tx.customerLoyaltyProgram.findUnique({
      where: { businessId },
    });

    if (existing) return existing;

    const created = await tx.customerLoyaltyProgram.create({
      data: {
        businessId,
        createdByUserId: actorUserId || null,
        updatedByUserId: actorUserId || null,
      },
    });

    await this.createAudit(tx, {
      businessId,
      actorUserId,
      action: 'LOYALTY_PROGRAM_CREATED',
      afterState: created,
      metadata: { defaultState: 'DISABLED' },
    });

    return created;
  }

  private async requireCustomer(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
    requireActive = true,
  ) {
    const customer = await tx.customer.findFirst({
      where: { id: customerId, businessId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    if (requireActive && customer.status !== CustomerStatus.ACTIVE) {
      throw new ConflictException({
        code: 'LOYALTY_CUSTOMER_NOT_ACTIVE',
        customerStatus: customer.status,
        mergedIntoCustomerId: customer.mergedIntoCustomerId,
        message: 'Loyalty actions require an active canonical customer.',
      });
    }

    return customer;
  }

  private async getOrCreateAccountInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
  ) {
    await this.acquireLocks(tx, [
      this.accountLockKey(businessId, customerId),
    ]);

    await this.requireCustomer(tx, businessId, customerId);

    const existing = await tx.customerLoyaltyAccount.findUnique({
      where: { customerId },
    });

    if (existing) {
      if (
        existing.businessId !== businessId ||
        existing.status !== LoyaltyAccountStatus.ACTIVE
      ) {
        throw new ConflictException({
          code: 'LOYALTY_ACCOUNT_NOT_ACTIVE',
          message: 'This customer loyalty account is not active.',
        });
      }
      return existing;
    }

    const created = await tx.customerLoyaltyAccount.create({
      data: { businessId, customerId },
    });

    await this.createAudit(tx, {
      businessId,
      customerId,
      accountId: created.id,
      action: 'LOYALTY_ACCOUNT_CREATED',
      afterState: created,
    });

    return created;
  }

  async getProgram(businessId: string, actorUserId?: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const program = await this.getOrCreateProgramInTransaction(
        tx,
        businessId,
        actorUserId,
      );
      return this.serializeProgram(program);
    });
  }

  async updateProgram(
    businessId: string,
    actorUserId: string,
    dto: UpdateLoyaltyProgramDto,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const current = await this.getOrCreateProgramInTransaction(
        tx,
        businessId,
        actorUserId,
      );

      const name =
        dto.name === undefined ? current.name : this.cleanText(dto.name);

      if (!name) {
        throw new BadRequestException('Loyalty programme name is required.');
      }

      const updated = await tx.customerLoyaltyProgram.update({
        where: { id: current.id },
        data: {
          name,
          ...(dto.isActive !== undefined
            ? { isActive: dto.isActive }
            : {}),
          ...(dto.currencyAmountPerPoint !== undefined
            ? {
                currencyAmountPerPoint: new Prisma.Decimal(
                  dto.currencyAmountPerPoint,
                ),
              }
            : {}),
          ...(dto.redemptionValuePerPoint !== undefined
            ? {
                redemptionValuePerPoint: new Prisma.Decimal(
                  dto.redemptionValuePerPoint,
                ),
              }
            : {}),
          ...(dto.minimumRedeemPoints !== undefined
            ? { minimumRedeemPoints: dto.minimumRedeemPoints }
            : {}),
          ...(dto.maximumRedeemPercent !== undefined
            ? {
                maximumRedeemPercent: new Prisma.Decimal(
                  dto.maximumRedeemPercent,
                ),
              }
            : {}),
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        actorUserId,
        action: 'LOYALTY_PROGRAM_UPDATED',
        beforeState: current,
        afterState: updated,
      });

      return this.serializeProgram(updated);
    });
  }

  async getCustomerSummary(businessId: string, customerId: string, orderId?: string, authorize?: CrmCheckoutAuthorize) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (authorize) await authorize(tx, orderId || '', customerId);
      const account = await this.getOrCreateAccountInTransaction(
        tx,
        businessId,
        customerId,
      );

      const [program, recentTransactions, activeRedemptions] =
        await Promise.all([
          this.getOrCreateProgramInTransaction(tx, businessId),
          authorize ? Promise.resolve([]) : tx.customerLoyaltyTransaction.findMany({
            where: { businessId, accountId: account.id },
            orderBy: { createdAt: 'desc' },
            take: 20,
          }),
          tx.customerLoyaltyRedemption.findMany({
            where: {
              businessId,
              accountId: account.id,
              status: LoyaltyRedemptionStatus.RESERVED,
              ...(authorize ? { orderId } : {}),
            },
            orderBy: { reservedAt: 'desc' },
          }),
        ]);

      return {
        account: authorize ? { availablePoints: account.pointsBalance - account.reservedPoints } : this.serializeAccount(account),
        program: this.serializeProgram(program),
        recentTransactions,
        activeRedemptions: activeRedemptions.map((redemption) => ({
          ...redemption,
          monetaryValue: redemption.monetaryValue.toFixed(2),
          pointValueSnapshot: redemption.pointValueSnapshot.toFixed(2),
        })),
      };
    });
  }

  async getTransactions(businessId: string, customerId: string) {
    const account = await this.prisma.customerLoyaltyAccount.findFirst({
      where: { businessId, customerId },
    });

    if (!account) return [];

    return this.prisma.customerLoyaltyTransaction.findMany({
      where: { businessId, accountId: account.id },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  async awardInvoice(
    businessId: string,
    actorUserId: string,
    taxInvoiceId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireLocks(tx, [
        `loyalty:invoice-earn:${businessId}:${taxInvoiceId}`,
      ]);

      const referenceKey = `invoice-earn:${taxInvoiceId}`;

      const existing = await tx.customerLoyaltyTransaction.findUnique({
        where: {
          businessId_referenceKey: { businessId, referenceKey },
        },
      });

      if (existing) {
        return { posted: false, idempotent: true, transaction: existing };
      }

      const invoice = await tx.taxInvoice.findFirst({
        where: { id: taxInvoiceId, businessId },
        include: { order: true },
      });

      if (!invoice) {
        throw new NotFoundException('Tax invoice not found.');
      }

      if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
        throw new ConflictException({
          code: 'LOYALTY_INVOICE_NOT_FINALIZED',
          message: 'Only a finalized tax invoice can earn loyalty points.',
        });
      }

      if (
        invoice.order.status !== OrderStatus.SETTLED &&
        invoice.order.status !== OrderStatus.COMPLETED
      ) {
        throw new ConflictException({
          code: 'LOYALTY_ORDER_NOT_SETTLED',
          orderStatus: invoice.order.status,
          message:
            'Loyalty earning is posted only after the finalized order is settled.',
        });
      }

      if (!invoice.order.customerId) {
        throw new ConflictException({
          code: 'LOYALTY_CANONICAL_CUSTOMER_REQUIRED',
          message:
            'The order must be linked to a canonical customer before loyalty earning can be posted.',
        });
      }

      const program = await this.getOrCreateProgramInTransaction(
        tx,
        businessId,
        actorUserId,
      );

      if (!program.isActive) {
        throw new ConflictException({
          code: 'LOYALTY_PROGRAM_INACTIVE',
          message: 'The loyalty programme is currently disabled.',
        });
      }

      const account = await this.getOrCreateAccountInTransaction(
        tx,
        businessId,
        invoice.order.customerId,
      );

      const amountPerPoint = new Prisma.Decimal(
        program.currencyAmountPerPoint,
      );

      if (amountPerPoint.lessThanOrEqualTo(0)) {
        throw new ConflictException('Loyalty earning rule is invalid.');
      }

      const eligibleAmount = new Prisma.Decimal(
        invoice.customerPayableAmount ?? invoice.grandTotal,
      );
      const points = eligibleAmount
        .dividedBy(amountPerPoint)
        .floor()
        .toNumber();

      if (points <= 0) {
        return {
          posted: false,
          idempotent: false,
          points: 0,
          reason:
            'Invoice amount does not reach the configured earning threshold.',
        };
      }

      const balanceAfter = account.pointsBalance + points;

      const transaction = await tx.customerLoyaltyTransaction.create({
        data: {
          businessId,
          customerId: account.customerId,
          accountId: account.id,
          taxInvoiceId: invoice.id,
          type: LoyaltyTransactionType.EARN,
          pointsDelta: points,
          balanceAfter,
          reservedAfter: account.reservedPoints,
          sourceType: LoyaltySourceType.TAX_INVOICE,
          sourceId: invoice.id,
          referenceKey,
          moneyAmount: eligibleAmount,
          pointValueAmount: program.redemptionValuePerPoint,
          actorUserId,
          reason: 'Points earned from settled finalized invoice.',
          metadata: {
            invoiceCode: invoice.invoiceCode,
            invoiceNumber: invoice.invoiceNumber,
            fiscalYearId: invoice.fiscalYearId,
            fiscalTotal: new Prisma.Decimal(invoice.grandTotal).toFixed(2),
            customerRelief: new Prisma.Decimal(
              invoice.customerReliefAmount ?? 0,
            ).toFixed(2),
            customerPayable: eligibleAmount.toFixed(2),
            earningRule: program.currencyAmountPerPoint.toFixed(2),
          },
        },
      });

      const updatedAccount = await tx.customerLoyaltyAccount.update({
        where: { id: account.id },
        data: {
          pointsBalance: balanceAfter,
          lifetimeEarned: { increment: points },
        },
      });

      await this.createAudit(tx, {
        businessId,
        customerId: account.customerId,
        accountId: account.id,
        actorUserId,
        action: 'LOYALTY_INVOICE_EARN_POSTED',
        afterState: transaction,
        metadata: { taxInvoiceId: invoice.id, points },
      });

      return {
        posted: true,
        idempotent: false,
        points,
        transaction,
        account: this.serializeAccount(updatedAccount),
      };
    });
  }

  // Standalone external purchases use the shared account ledger, never a synthetic invoice.
  // The caller holds the customer lifecycle lock and owns the enclosing activity transaction.
  async awardStandalonePurchaseInTransaction(
    tx: Prisma.TransactionClient,
    entry: { id: string; businessId: string; customerId: string; originalCustomerId: string; kind: string; amount: Prisma.Decimal | null; sourceReference: string | null; outletId: string | null; loyaltyRequested: boolean; actorUserId: string },
  ) {
    if (!entry.loyaltyRequested || entry.kind !== 'PURCHASE' || !entry.amount || !entry.sourceReference) return;
    const { businessId, customerId, actorUserId } = entry;
    const referenceKey = `standalone-earn:${entry.id}`;
    await this.acquireLocks(tx, [this.accountLockKey(businessId, customerId)]);
    const existing = await tx.customerLoyaltyTransaction.findUnique({ where: { businessId_referenceKey: { businessId, referenceKey } } });
    if (existing) throw new ConflictException('Loyalty earning already exists for this purchase.');
    // Read a single rule snapshot. Do not acquire a program lock after the account lock.
    const program = await tx.customerLoyaltyProgram.findUnique({ where: { businessId } });
    if (!program?.isActive) throw new ConflictException('Enable base points before awarding purchase points, or save without points.');
    const rate = program.currencyAmountPerPoint;
    if (rate.lte(0)) throw new ConflictException('Invalid loyalty earning rule.');
    const points = entry.amount.dividedBy(rate).floor().toNumber();
    if (points === 0) return;
    if (!Number.isSafeInteger(points) || points < 0 || points > 2147483647) throw new ConflictException('Purchase exceeds the supported points limit.');
    const account = await this.getOrCreateAccountInTransaction(tx, businessId, customerId);
    const balanceAfter = account.pointsBalance + points;
    this.assertStandalonePointInteger(balanceAfter);
    this.assertStandalonePointInteger(account.lifetimeEarned + points);
    const transaction = await tx.customerLoyaltyTransaction.create({ data: {
      businessId, customerId, accountId: account.id, type: LoyaltyTransactionType.EARN,
      pointsDelta: points, balanceAfter, reservedAfter: account.reservedPoints,
      sourceType: LoyaltySourceType.CRM_STANDALONE, sourceId: entry.id, referenceKey,
      moneyAmount: entry.amount, pointValueAmount: program.redemptionValuePerPoint, actorUserId,
      reason: 'Owner-confirmed external purchase points.',
      metadata: { originalCustomerId: entry.originalCustomerId, outletId: entry.outletId, receiptReference: entry.sourceReference, earningRule: rate.toFixed(2), externalPurchaseConfirmed: true },
    } });
    await tx.customerLoyaltyAccount.update({ where: { id: account.id }, data: { pointsBalance: balanceAfter, lifetimeEarned: { increment: points } } });
    await this.createAudit(tx, { businessId, customerId, accountId: account.id, actorUserId, action: 'LOYALTY_STANDALONE_EARN_POSTED', afterState: transaction });
  }

  // One external benefit per recorded purchase; use the same account lock as POS.
  async redeemStandalonePurchaseInTransaction(
    tx: Prisma.TransactionClient,
    entry: { id: string; businessId: string; customerId: string; amount: Prisma.Decimal | null; outletId: string | null },
    actorUserId: string, points: number, expectedValue: Prisma.Decimal,
  ) {
    const { businessId, customerId } = entry;
    const referenceKey = `standalone-redeem:${entry.id}`;
    await this.acquireLocks(tx, [this.accountLockKey(businessId, customerId)]);
    const existing = await tx.customerLoyaltyTransaction.findUnique({ where: { businessId_referenceKey: { businessId, referenceKey } } });
    if (existing) {
      if (existing.sourceType !== LoyaltySourceType.CRM_STANDALONE || existing.sourceId !== entry.id || existing.type !== LoyaltyTransactionType.REDEEM || existing.pointsDelta !== -points || !existing.moneyAmount?.eq(expectedValue)) throw new ConflictException('This purchase already has a redemption.');
      return;
    }
    const program = await tx.customerLoyaltyProgram.findUnique({ where: { businessId } });
    if (!program?.isActive) throw new ConflictException('Enable base loyalty points before redeeming.');
    if (!Number.isSafeInteger(points) || points < 1 || points > 2147483647 || points < program.minimumRedeemPoints) throw new BadRequestException(`Minimum redemption is ${program.minimumRedeemPoints} points.`);
    const account = await this.getOrCreateAccountInTransaction(tx, businessId, customerId);
    if (points > account.pointsBalance - account.reservedPoints) throw new ConflictException('Not enough available points.');
    const rate = program.redemptionValuePerPoint;
    const value = rate.mul(points);
    if (!value.eq(expectedValue)) throw new ConflictException('The redemption value changed. Refresh the customer before trying again.');
    if (!entry.amount || rate.lte(0) || value.decimalPlaces() > 2 || program.maximumRedeemPercent.lte(0) || program.maximumRedeemPercent.gt(100) || value.gt(entry.amount.mul(program.maximumRedeemPercent).div(100))) throw new ConflictException('Redemption exceeds the allowed purchase value or the programme rule is invalid.');
    const balanceAfter = account.pointsBalance - points;
    this.assertStandalonePointInteger(balanceAfter);
    this.assertStandalonePointInteger(account.lifetimeRedeemed + points);
    const transaction = await tx.customerLoyaltyTransaction.create({ data: {
      businessId, customerId, accountId: account.id, type: LoyaltyTransactionType.REDEEM,
      pointsDelta: -points, balanceAfter, reservedAfter: account.reservedPoints,
      sourceType: LoyaltySourceType.CRM_STANDALONE, sourceId: entry.id, referenceKey,
      moneyAmount: value, pointValueAmount: rate, actorUserId,
      reason: 'Owner-confirmed external purchase benefit.',
      metadata: { outletId: entry.outletId, purchaseAmount: entry.amount.toFixed(2), maximumRedeemPercent: program.maximumRedeemPercent.toFixed(2) },
    } });
    await tx.customerLoyaltyAccount.update({ where: { id: account.id }, data: { pointsBalance: balanceAfter, lifetimeRedeemed: { increment: points } } });
    await this.createAudit(tx, { businessId, customerId, accountId: account.id, actorUserId, action: 'LOYALTY_STANDALONE_REDEEM_POSTED', afterState: transaction });
  }

  async reverseStandaloneRedemptionInTransaction(
    tx: Prisma.TransactionClient,
    entry: { id: string; businessId: string; customerId: string }, actorUserId: string, reason: string,
  ) {
    const { businessId, customerId } = entry;
    await this.acquireLocks(tx, [this.accountLockKey(businessId, customerId)]);
    const original = await tx.customerLoyaltyTransaction.findUnique({ where: { businessId_referenceKey: { businessId, referenceKey: `standalone-redeem:${entry.id}` } } });
    if (!original || original.type !== LoyaltyTransactionType.REDEEM || original.sourceType !== LoyaltySourceType.CRM_STANDALONE || original.sourceId !== entry.id || original.pointsDelta >= 0) throw new ConflictException('No standalone redemption to reverse.');
    const referenceKey = `standalone-redeem-reversal:${entry.id}`;
    const existing = await tx.customerLoyaltyTransaction.findUnique({ where: { businessId_referenceKey: { businessId, referenceKey } } });
    if (existing) {
      if (existing.reversesTransactionId !== original.id || existing.reason !== reason) throw new ConflictException('Redemption already reversed.');
      return;
    }
    // The activity follows the canonical customer on merge; the original ledger stays immutable.
    const account = await this.getOrCreateAccountInTransaction(tx, businessId, customerId);
    const points = -original.pointsDelta;
    const balanceAfter = account.pointsBalance + points;
    this.assertStandalonePointInteger(balanceAfter);
    if (account.lifetimeRedeemed < points) throw new ConflictException('Redemption totals require review.');
    const transaction = await tx.customerLoyaltyTransaction.create({ data: {
      businessId, customerId, accountId: account.id, type: LoyaltyTransactionType.REVERSAL,
      pointsDelta: points, balanceAfter, reservedAfter: account.reservedPoints,
      sourceType: LoyaltySourceType.CRM_STANDALONE, sourceId: entry.id, referenceKey,
      moneyAmount: original.moneyAmount, pointValueAmount: original.pointValueAmount,
      reversesTransactionId: original.id, actorUserId, reason,
    } });
    await tx.customerLoyaltyAccount.update({ where: { id: account.id }, data: { pointsBalance: balanceAfter, lifetimeRedeemed: { decrement: points } } });
    await this.createAudit(tx, { businessId, customerId, accountId: account.id, actorUserId, action: 'LOYALTY_STANDALONE_REDEEM_REVERSED', reason, beforeState: original, afterState: transaction });
  }

  private assertStandalonePointInteger(value: number) {
    if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) throw new ConflictException('Points balance exceeds the supported limit.');
  }

  async reverseStandalonePurchaseInTransaction(
    tx: Prisma.TransactionClient,
    entry: { id: string; businessId: string; customerId: string; originalCustomerId: string },
    actorUserId: string,
    reason: string,
  ) {
    const { businessId, customerId } = entry;
    await this.acquireLocks(tx, [this.accountLockKey(businessId, customerId)]);
    const earn = await tx.customerLoyaltyTransaction.findUnique({ where: { businessId_referenceKey: { businessId, referenceKey: `standalone-earn:${entry.id}` } } });
    if (!earn) return;
    if (earn.sourceType !== LoyaltySourceType.CRM_STANDALONE || earn.sourceId !== entry.id || earn.type !== LoyaltyTransactionType.EARN || earn.customerId !== entry.originalCustomerId || earn.pointsDelta <= 0) throw new ConflictException('Purchase points history requires review.');
    const referenceKey = `standalone-reversal:${entry.id}`;
    if (await tx.customerLoyaltyTransaction.findUnique({ where: { businessId_referenceKey: { businessId, referenceKey } } })) throw new ConflictException('Purchase points already reversed. Review the record.');
    // Customer merges transfer the balance and the standalone record atomically. Reverse against the current canonical account, not the merged account.
    const account = await tx.customerLoyaltyAccount.findFirst({ where: { businessId, customerId, status: LoyaltyAccountStatus.ACTIVE } });
    if (!account) throw new ConflictException('Current loyalty account is missing.');
    if (account.reservedPoints > 0 || await tx.customerLoyaltyRedemption.count({ where: { businessId, accountId: account.id, status: LoyaltyRedemptionStatus.RESERVED } })) throw new ConflictException('Cancel active points reservations before voiding this purchase.');
    // Match existing invoice reversal policy: previously spent points may produce a negative balance, not an invented credit.
    const points = earn.pointsDelta;
    const balanceAfter = account.pointsBalance - points;
    this.assertStandalonePointInteger(balanceAfter);
    this.assertStandalonePointInteger(account.lifetimeReversed + points);
    const reversal = await tx.customerLoyaltyTransaction.create({ data: {
      businessId, customerId, accountId: account.id, type: LoyaltyTransactionType.REVERSAL,
      pointsDelta: -points, balanceAfter, reservedAfter: account.reservedPoints,
      sourceType: LoyaltySourceType.CRM_STANDALONE, sourceId: entry.id, referenceKey,
      moneyAmount: earn.moneyAmount, pointValueAmount: earn.pointValueAmount, reversesTransactionId: earn.id, actorUserId, reason,
      metadata: { originalEarnTransactionId: earn.id, originalCustomerId: entry.originalCustomerId },
    } });
    await tx.customerLoyaltyAccount.update({ where: { id: account.id }, data: { pointsBalance: balanceAfter, lifetimeReversed: { increment: points } } });
    await this.createAudit(tx, { businessId, customerId, accountId: account.id, actorUserId, action: 'LOYALTY_STANDALONE_EARN_REVERSED', reason, beforeState: earn, afterState: reversal });
  }

  async reverseInvoiceAward(
    businessId: string,
    actorUserId: string,
    taxInvoiceId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (!cleanReason) {
      throw new BadRequestException('Loyalty reversal reason is required.');
    }

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireLocks(tx, [
        `loyalty:invoice-earn:${businessId}:${taxInvoiceId}`,
      ]);

      const earn = await tx.customerLoyaltyTransaction.findUnique({
        where: {
          businessId_referenceKey: {
            businessId,
            referenceKey: `invoice-earn:${taxInvoiceId}`,
          },
        },
      });

      if (!earn) {
        throw new NotFoundException(
          'No loyalty earning exists for this invoice.',
        );
      }

      const reversalKey = `invoice-earn-reversal:${taxInvoiceId}`;

      const existing = await tx.customerLoyaltyTransaction.findUnique({
        where: {
          businessId_referenceKey: {
            businessId,
            referenceKey: reversalKey,
          },
        },
      });

      if (existing) {
        return { posted: false, idempotent: true, transaction: existing };
      }

      await this.acquireLocks(tx, [
        this.accountLockKey(businessId, earn.customerId),
      ]);

      const account = await tx.customerLoyaltyAccount.findUnique({
        where: { id: earn.accountId },
      });

      if (!account) {
        throw new ConflictException('Loyalty account is missing.');
      }

      if (account.reservedPoints > 0) {
        throw new ConflictException({
          code: 'LOYALTY_ACTIVE_REDEMPTION_BLOCKS_REVERSAL',
          reservedPoints: account.reservedPoints,
          message:
            'Cancel active loyalty redemption reservations before reversing invoice earning.',
        });
      }

      const points = Math.abs(earn.pointsDelta);
      const balanceAfter = account.pointsBalance - points;

      const reversal = await tx.customerLoyaltyTransaction.create({
        data: {
          businessId,
          customerId: earn.customerId,
          accountId: earn.accountId,
          taxInvoiceId,
          type: LoyaltyTransactionType.REVERSAL,
          pointsDelta: -points,
          balanceAfter,
          reservedAfter: account.reservedPoints,
          sourceType: LoyaltySourceType.TAX_INVOICE,
          sourceId: taxInvoiceId,
          referenceKey: reversalKey,
          moneyAmount: earn.moneyAmount,
          pointValueAmount: earn.pointValueAmount,
          reversesTransactionId: earn.id,
          actorUserId,
          reason: cleanReason,
          metadata: { originalEarnTransactionId: earn.id },
        },
      });

      const updated = await tx.customerLoyaltyAccount.update({
        where: { id: account.id },
        data: {
          pointsBalance: balanceAfter,
          lifetimeReversed: { increment: points },
        },
      });

      await this.createAudit(tx, {
        businessId,
        customerId: account.customerId,
        accountId: account.id,
        actorUserId,
        action: 'LOYALTY_INVOICE_EARN_REVERSED',
        reason: cleanReason,
        beforeState: earn,
        afterState: reversal,
      });

      return {
        posted: true,
        idempotent: false,
        transaction: reversal,
        account: this.serializeAccount(updated),
      };
    });
  }

  async reserveRedemption(
    businessId: string,
    actorUserId: string,
    customerId: string,
    dto: ReserveLoyaltyRedemptionDto,
    authorize?: CrmCheckoutAuthorize,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (authorize) await authorize(tx, dto.orderId, customerId);
      // Use order-first locking before CRM account / entitlement advisory locks.
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Order"
        WHERE "id" = ${dto.orderId} AND "businessId" = ${businessId}
        FOR UPDATE
      `);
      if (authorize) await authorize(tx, dto.orderId, customerId);
      await tx.order.updateMany({ where: { id: dto.orderId, businessId }, data: { updatedAt: new Date() } });
      await this.acquireLocks(tx, [
        this.accountLockKey(businessId, customerId),
        `loyalty:redemption-order:${businessId}:${dto.orderId}`,
      ]);

      const program = await this.getOrCreateProgramInTransaction(
        tx,
        businessId,
        actorUserId,
      );

      if (!program.isActive) {
        throw new ConflictException({
          code: 'LOYALTY_PROGRAM_INACTIVE',
          message: 'The loyalty programme is currently disabled.',
        });
      }

      const account = await this.getOrCreateAccountInTransaction(
        tx,
        businessId,
        customerId,
      );

      const order = await tx.order.findFirst({
        where: { id: dto.orderId, businessId },
        include: { items: true, taxInvoice: true },
      });

      if (!order) {
        throw new NotFoundException('Order not found.');
      }

      if (order.customerId !== customerId) {
        throw new ConflictException({
          code: 'LOYALTY_ORDER_CUSTOMER_MISMATCH',
          message: 'The order is not linked to this canonical customer.',
        });
      }

      if (
        order.status !== OrderStatus.OPEN &&
        order.status !== OrderStatus.SENT_TO_KITCHEN
      ) {
        throw new ConflictException({
          code: 'LOYALTY_REDEMPTION_ORDER_LOCKED',
          orderStatus: order.status,
          message:
            'Loyalty redemption must be reserved before bill finalization.',
        });
      }

      if (order.taxInvoice) {
        throw new ConflictException({
          code: 'LOYALTY_REDEMPTION_INVOICE_ALREADY_EXISTS',
          message:
            'Loyalty redemption cannot be newly reserved after a fiscal invoice exists.',
        });
      }

      const advancedRewardReservation =
        await tx.customerRewardEntitlement.findFirst({
          where: {
            businessId,
            reservedOrderId: order.id,
            status: 'RESERVED',
          },
          select: { id: true },
        });

      if (advancedRewardReservation) {
        throw new ConflictException({
          code: 'REWARD_STACKING_BLOCKED',
          message:
            'Cancel the reserved advanced reward before reserving loyalty points.',
        });
      }

      const existing = await tx.customerLoyaltyRedemption.findFirst({
        where: {
          businessId,
          orderId: order.id,
          status: LoyaltyRedemptionStatus.RESERVED,
        },
      });

      if (existing) {
        throw new ConflictException({
          code: 'LOYALTY_REDEMPTION_ALREADY_RESERVED',
          redemptionId: existing.id,
          message:
            'This order already has an active loyalty redemption reservation.',
        });
      }

      if (dto.points < program.minimumRedeemPoints) {
        throw new BadRequestException(
          `Minimum redemption is ${program.minimumRedeemPoints} point(s).`,
        );
      }

      const availablePoints =
        account.pointsBalance - account.reservedPoints;

      if (dto.points > availablePoints) {
        throw new ConflictException({
          code: 'LOYALTY_POINTS_INSUFFICIENT',
          availablePoints,
          requestedPoints: dto.points,
          message:
            'Customer does not have enough available loyalty points.',
        });
      }

      const pointValue = new Prisma.Decimal(
        program.redemptionValuePerPoint,
      );
      const monetaryValue = pointValue.mul(dto.points);

      const itemTotal = order.items
        .filter((item) => item.status !== OrderItemStatus.CANCELLED)
        .reduce(
          (sum, item) => sum.plus(item.totalPrice),
          new Prisma.Decimal(0),
        );

      let payable = itemTotal.minus(order.discountAmount);
      if (payable.lessThan(0)) {
        payable = new Prisma.Decimal(0);
      }

      const maximumValue = payable
        .mul(program.maximumRedeemPercent)
        .div(100);

      if (monetaryValue.greaterThan(maximumValue)) {
        throw new ConflictException({
          code: 'LOYALTY_REDEMPTION_LIMIT_EXCEEDED',
          requestedValue: monetaryValue.toFixed(2),
          maximumValue: maximumValue.toFixed(2),
          maximumRedeemPercent:
            program.maximumRedeemPercent.toFixed(2),
          message:
            'Requested loyalty redemption exceeds the programme limit for this order.',
        });
      }

      const redemption = await tx.customerLoyaltyRedemption.create({
        data: {
          businessId,
          customerId,
          accountId: account.id,
          orderId: order.id,
          status: LoyaltyRedemptionStatus.RESERVED,
          points: dto.points,
          monetaryValue,
          pointValueSnapshot: pointValue,
          reason: this.cleanText(dto.reason) || null,
          createdByUserId: actorUserId,
        },
      });

      const updated = await tx.customerLoyaltyAccount.update({
        where: { id: account.id },
        data: {
          reservedPoints: { increment: dto.points },
        },
      });

      await this.createAudit(tx, {
        businessId,
        customerId,
        accountId: account.id,
        redemptionId: redemption.id,
        actorUserId,
        action: 'LOYALTY_REDEMPTION_RESERVED',
        reason: this.cleanText(dto.reason) || null,
        afterState: redemption,
        metadata: { availablePointsBefore: availablePoints },
      });

      return {
        redemption: {
          ...redemption,
          monetaryValue: redemption.monetaryValue.toFixed(2),
          pointValueSnapshot: redemption.pointValueSnapshot.toFixed(2),
        },
        account: this.serializeAccount(updated),
      };
    });
  }

  async cancelRedemptionInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string | null | undefined,
    redemptionId: string,
    reason?: string,
  ) {
    await this.acquireLocks(tx, [
      `loyalty:redemption:${businessId}:${redemptionId}`,
    ]);

    const redemption = await tx.customerLoyaltyRedemption.findFirst({
      where: { id: redemptionId, businessId },
    });

    if (!redemption) {
      throw new NotFoundException('Loyalty redemption not found.');
    }

    if (redemption.status === LoyaltyRedemptionStatus.CANCELLED) {
      return { cancelled: false, idempotent: true, redemption };
    }

    if (redemption.status === LoyaltyRedemptionStatus.COMMITTED) {
      throw new ConflictException({
        code: 'LOYALTY_REDEMPTION_ALREADY_COMMITTED',
        message:
          'Committed loyalty redemption cannot be cancelled.',
      });
    }

    await this.acquireLocks(tx, [
      this.accountLockKey(businessId, redemption.customerId),
    ]);

    const account = await tx.customerLoyaltyAccount.findUnique({
      where: { id: redemption.accountId },
    });

    if (!account) {
      throw new ConflictException('Loyalty account is missing.');
    }

    const cleanReason =
      this.cleanText(reason) || 'Loyalty redemption cancelled.';

    const updatedRedemption =
      await tx.customerLoyaltyRedemption.update({
        where: { id: redemption.id },
        data: {
          status: LoyaltyRedemptionStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledByUserId: actorUserId || null,
          reason: redemption.reason
            ? `${redemption.reason} | ${cleanReason}`
            : cleanReason,
        },
      });

    const updatedAccount = await tx.customerLoyaltyAccount.update({
      where: { id: account.id },
      data: {
        reservedPoints: { decrement: redemption.points },
      },
    });

    await this.createAudit(tx, {
      businessId,
      customerId: redemption.customerId,
      accountId: account.id,
      redemptionId: redemption.id,
      actorUserId: actorUserId || null,
      action: 'LOYALTY_REDEMPTION_CANCELLED',
      reason: cleanReason,
      beforeState: redemption,
      afterState: updatedRedemption,
    });

    return {
      cancelled: true,
      idempotent: false,
      redemption: updatedRedemption,
      account: this.serializeAccount(updatedAccount),
    };
  }

  async cancelReservedRedemptionsForOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string | null | undefined,
    orderId: string,
    reason: string,
  ) {
    const activeRedemptions = await tx.customerLoyaltyRedemption.findMany({
      where: {
        businessId,
        orderId,
        status: LoyaltyRedemptionStatus.RESERVED,
      },
      orderBy: { reservedAt: 'asc' },
      select: { id: true },
    });

    const results = [];
    for (const redemption of activeRedemptions) {
      results.push(
        await this.cancelRedemptionInTransaction(
          tx,
          businessId,
          actorUserId,
          redemption.id,
          reason,
        ),
      );
    }

    return { cancelledCount: results.filter((row) => row.cancelled).length };
  }

  async cancelRedemption(
    businessId: string,
    actorUserId: string,
    redemptionId: string,
    reason?: string,
    authorize?: CrmCheckoutAuthorize,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const reservation = await tx.customerLoyaltyRedemption.findFirst({ where: { id: redemptionId, businessId }, select: { orderId: true, status: true } });
      if (!reservation) throw new NotFoundException('Loyalty redemption not found.');
      if (authorize) await authorize(tx, reservation.orderId);
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Order"
        WHERE "id" = ${reservation.orderId} AND "businessId" = ${businessId}
        FOR UPDATE
      `);
      if (authorize) await authorize(tx, reservation.orderId);
      const current = await tx.customerLoyaltyRedemption.findFirst({ where: { id: redemptionId, businessId }, select: { orderId: true, status: true } });
      if (!current || current.orderId !== reservation.orderId) throw new ConflictException('Loyalty reservation changed. Refresh checkout.');
      if (current.status === LoyaltyRedemptionStatus.RESERVED) {
        const order = await tx.order.findFirst({ where: { id: current.orderId, businessId }, select: { taxInvoice: { select: { id: true } } } });
        if (!order || order.taxInvoice) throw new ConflictException('Fiscal checkout locks this redemption. Use the governed settlement or correction workflow.');
      }
      return this.cancelRedemptionInTransaction(tx, businessId, actorUserId, redemptionId, reason);
    });
  }

  async getReservedRedemptionForOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    return tx.customerLoyaltyRedemption.findFirst({
      where: {
        businessId,
        orderId,
        status: LoyaltyRedemptionStatus.RESERVED,
      },
      orderBy: { reservedAt: 'desc' },
    });
  }

  async commitRedemptionInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string,
    redemptionId: string,
    taxInvoiceId: string,
  ) {
    await this.acquireLocks(tx, [
      `loyalty:redemption:${businessId}:${redemptionId}`,
      `loyalty:redemption-invoice:${businessId}:${taxInvoiceId}`,
    ]);

    const redemption = await tx.customerLoyaltyRedemption.findFirst({
      where: { id: redemptionId, businessId },
    });

    if (!redemption) {
      throw new NotFoundException('Loyalty redemption not found.');
    }

    if (redemption.status === LoyaltyRedemptionStatus.COMMITTED) {
      if (redemption.taxInvoiceId === taxInvoiceId) {
        return { committed: false, idempotent: true, redemption };
      }
      throw new ConflictException(
        'This redemption is already committed to another invoice.',
      );
    }

    if (redemption.status !== LoyaltyRedemptionStatus.RESERVED) {
      throw new ConflictException(
        'Only a reserved loyalty redemption can be committed.',
      );
    }

    const invoice = await tx.taxInvoice.findFirst({
      where: { id: taxInvoiceId, businessId },
      include: { order: true },
    });

    if (!invoice) {
      throw new NotFoundException('Tax invoice not found.');
    }

    if (invoice.order.status === OrderStatus.CANCELLED) throw new ConflictException('Cancelled orders cannot commit rewards.');
    if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
      throw new ConflictException(
        'Loyalty redemption can be committed only against a finalized invoice.',
      );
    }

    if (invoice.orderId !== redemption.orderId) {
      throw new ConflictException({
        code: 'LOYALTY_REDEMPTION_INVOICE_ORDER_MISMATCH',
        message:
          'The fiscal invoice does not belong to the redemption order.',
      });
    }

    if (invoice.order.customerId !== redemption.customerId) {
      throw new ConflictException({
        code: 'LOYALTY_REDEMPTION_CUSTOMER_MISMATCH',
        message:
          'The fiscal invoice order is not linked to the redemption customer.',
      });
    }

    await this.acquireLocks(tx, [
      this.accountLockKey(businessId, redemption.customerId),
    ]);

    const account = await tx.customerLoyaltyAccount.findUnique({
      where: { id: redemption.accountId },
    });

    if (!account) {
      throw new ConflictException('Loyalty account is missing.');
    }

    if (account.reservedPoints < redemption.points) {
      throw new ConflictException({
        code: 'LOYALTY_RESERVED_POINTS_INCONSISTENT',
        message:
          'Reserved loyalty point balance is inconsistent. Redemption was not committed.',
      });
    }

    if (account.pointsBalance < redemption.points) {
      throw new ConflictException({
        code: 'LOYALTY_POINTS_INSUFFICIENT_AT_COMMIT',
        message:
          'Customer no longer has enough loyalty points to commit this redemption.',
      });
    }

    const referenceKey = `redemption:${redemption.id}:commit`;

    const existingTransaction =
      await tx.customerLoyaltyTransaction.findUnique({
        where: {
          businessId_referenceKey: { businessId, referenceKey },
        },
      });

    if (existingTransaction) {
      return {
        committed: false,
        idempotent: true,
        redemption,
        transaction: existingTransaction,
      };
    }

    const balanceAfter = account.pointsBalance - redemption.points;
    const reservedAfter = account.reservedPoints - redemption.points;

    const transaction = await tx.customerLoyaltyTransaction.create({
      data: {
        businessId,
        customerId: redemption.customerId,
        accountId: account.id,
        taxInvoiceId,
        type: LoyaltyTransactionType.REDEEM,
        pointsDelta: -redemption.points,
        balanceAfter,
        reservedAfter,
        sourceType: LoyaltySourceType.REDEMPTION,
        sourceId: redemption.id,
        referenceKey,
        moneyAmount: redemption.monetaryValue,
        pointValueAmount: redemption.pointValueSnapshot,
        actorUserId,
        reason: redemption.reason || 'Loyalty points redeemed.',
        metadata: { orderId: redemption.orderId, taxInvoiceId },
      },
    });

    const updatedAccount = await tx.customerLoyaltyAccount.update({
      where: { id: account.id },
      data: {
        pointsBalance: balanceAfter,
        reservedPoints: reservedAfter,
        lifetimeRedeemed: { increment: redemption.points },
      },
    });

    const updatedRedemption =
      await tx.customerLoyaltyRedemption.update({
        where: { id: redemption.id },
        data: {
          taxInvoiceId,
          status: LoyaltyRedemptionStatus.COMMITTED,
          committedAt: new Date(),
          committedByUserId: actorUserId,
        },
      });

    await this.createAudit(tx, {
      businessId,
      customerId: redemption.customerId,
      accountId: account.id,
      redemptionId: redemption.id,
      actorUserId,
      action: 'LOYALTY_REDEMPTION_COMMITTED',
      beforeState: redemption,
      afterState: updatedRedemption,
      metadata: { transactionId: transaction.id },
    });

    return {
      committed: true,
      idempotent: false,
      redemption: updatedRedemption,
      transaction,
      account: this.serializeAccount(updatedAccount),
    };

  }

  async commitRedemption(
    businessId: string,
    actorUserId: string,
    redemptionId: string,
    taxInvoiceId: string,
    authorize?: CrmCheckoutAuthorize,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const reference = await tx.customerLoyaltyRedemption.findFirst({ where: { id: redemptionId, businessId }, select: { orderId: true } });
      if (!reference) throw new NotFoundException('Loyalty redemption not found.');
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Order"
        WHERE "id" = ${reference.orderId} AND "businessId" = ${businessId}
        FOR UPDATE
      `);
      if (authorize) {
        const reservation = await tx.customerLoyaltyRedemption.findFirst({ where: { id: redemptionId, businessId }, select: { orderId: true, customerId: true, status: true, taxInvoiceId: true } });
        if (!reservation) throw new NotFoundException('Loyalty redemption not found.');
        await authorize(tx, reservation.orderId, reservation.customerId, taxInvoiceId);
        // Only the settlement service can newly commit a discount after proving
        // the fiscal invoice's discount matches the reserved benefit.
        if (reservation.status !== LoyaltyRedemptionStatus.COMMITTED || reservation.taxInvoiceId !== taxInvoiceId) throw new ConflictException('Finalize the redemption through fiscal settlement.');
      }
      return this.commitRedemptionInTransaction(tx, businessId, actorUserId, redemptionId, taxInvoiceId);
    });
  }

  async creditRewardPointsInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
    points: number,
    referenceKey: string,
    taxInvoiceId: string,
    actorUserId: string | null | undefined,
    metadata?: Record<string, unknown>,
  ) {
    const safePoints = Math.floor(Number(points));
    if (!Number.isFinite(safePoints) || safePoints <= 0) {
      throw new BadRequestException('Reward points must be a positive whole number.');
    }

    await this.acquireLocks(tx, [
      this.accountLockKey(businessId, customerId),
      `loyalty:reward-points:${businessId}:${referenceKey}`,
    ]);

    const existing = await tx.customerLoyaltyTransaction.findUnique({
      where: {
        businessId_referenceKey: {
          businessId,
          referenceKey,
        },
      },
    });

    if (existing) {
      return {
        posted: false,
        idempotent: true,
        transaction: existing,
      };
    }

    const account = await this.getOrCreateAccountInTransaction(
      tx,
      businessId,
      customerId,
    );

    const balanceAfter = account.pointsBalance + safePoints;

    const transaction = await tx.customerLoyaltyTransaction.create({
      data: {
        businessId,
        customerId,
        accountId: account.id,
        type: LoyaltyTransactionType.EARN,
        pointsDelta: safePoints,
        balanceAfter,
        reservedAfter: account.reservedPoints,
        sourceType: LoyaltySourceType.TAX_INVOICE,
        sourceId: taxInvoiceId,
        taxInvoiceId,
        referenceKey,
        actorUserId: actorUserId || null,
        reason: 'Points awarded by an active reward programme.',
        metadata: metadata
          ? this.jsonSnapshot(metadata)
          : undefined,
      },
    });

    const updated = await tx.customerLoyaltyAccount.update({
      where: { id: account.id },
      data: {
        pointsBalance: balanceAfter,
        lifetimeEarned: { increment: safePoints },
      },
    });

    await this.createAudit(tx, {
      businessId,
      customerId,
      accountId: account.id,
      actorUserId: actorUserId || null,
      action: 'LOYALTY_REWARD_PROGRAMME_POINTS_POSTED',
      afterState: transaction,
      metadata,
    });

    return {
      posted: true,
      idempotent: false,
      transaction,
      account: this.serializeAccount(updated),
    };
  }

  async adjustPoints(
    businessId: string,
    actorUserId: string,
    customerId: string,
    dto: AdjustLoyaltyPointsDto,
  ) {
    const reason = this.cleanText(dto.reason);

    if (!reason) {
      throw new BadRequestException(
        'Manual loyalty adjustment reason is required.',
      );
    }

    if (!dto.pointsDelta) {
      throw new BadRequestException(
        'Manual loyalty adjustment cannot be zero.',
      );
    }

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const account = await this.getOrCreateAccountInTransaction(
        tx,
        businessId,
        customerId,
      );

      const balanceAfter = account.pointsBalance + dto.pointsDelta;

      if (balanceAfter < account.reservedPoints) {
        throw new ConflictException({
          code: 'LOYALTY_ADJUSTMENT_RESERVED_POINTS_BLOCK',
          reservedPoints: account.reservedPoints,
          balanceAfter,
          message:
            'Cancel active loyalty reservations before reducing the point balance below reserved points.',
        });
      }

      if (balanceAfter < 0) {
        throw new ConflictException({
          code: 'LOYALTY_MANUAL_NEGATIVE_BALANCE_BLOCKED',
          balanceAfter,
          message:
            'Manual loyalty adjustment cannot create a negative balance.',
        });
      }

      const referenceKey =
        `manual:${customerId}:${Date.now()}:${Math.random()
          .toString(36)
          .slice(2, 10)}`;

      const transaction = await tx.customerLoyaltyTransaction.create({
        data: {
          businessId,
          customerId,
          accountId: account.id,
          type: LoyaltyTransactionType.ADJUSTMENT,
          pointsDelta: dto.pointsDelta,
          balanceAfter,
          reservedAfter: account.reservedPoints,
          sourceType: LoyaltySourceType.MANUAL,
          referenceKey,
          actorUserId,
          reason,
          metadata: {
            adjustmentType: dto.pointsDelta > 0 ? 'CREDIT' : 'DEBIT',
          },
        },
      });

      const updated = await tx.customerLoyaltyAccount.update({
        where: { id: account.id },
        data: {
          pointsBalance: balanceAfter,
          manualAdjustmentNet: { increment: dto.pointsDelta },
        },
      });

      await this.createAudit(tx, {
        businessId,
        customerId,
        accountId: account.id,
        actorUserId,
        action: 'LOYALTY_MANUAL_ADJUSTMENT',
        reason,
        beforeState: account,
        afterState: updated,
        metadata: {
          pointsDelta: dto.pointsDelta,
          transactionId: transaction.id,
        },
      });

      return {
        transaction,
        account: this.serializeAccount(updated),
      };
    });
  }

  async getAudit(businessId: string, customerId?: string) {
    return this.prisma.loyaltyAuditEvent.findMany({
      where: {
        businessId,
        ...(customerId ? { customerId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  async assertCustomerLifecycleCanArchiveInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
  ) {
    const account = await tx.customerLoyaltyAccount.findFirst({
      where: {
        businessId,
        customerId,
        status: LoyaltyAccountStatus.ACTIVE,
      },
    });

    if (!account) return;

    const activeRedemptions =
      await tx.customerLoyaltyRedemption.count({
        where: {
          businessId,
          accountId: account.id,
          status: LoyaltyRedemptionStatus.RESERVED,
        },
      });

    if (account.reservedPoints > 0 || activeRedemptions > 0) {
      throw new ConflictException({
        code: 'CUSTOMER_LOYALTY_ACTIVE_REDEMPTION_BLOCKS_ARCHIVE',
        reservedPoints: account.reservedPoints,
        activeRedemptions,
        message:
          'Cancel active loyalty redemption reservations before archiving this customer.',
      });
    }
  }

  async mergeCustomerAccountsInTransaction(
    tx: Prisma.TransactionClient,
    args: {
      businessId: string;
      actorUserId: string;
      sourceCustomerId: string;
      targetCustomerId: string;
      reason: string;
    },
  ) {
    await this.acquireLocks(tx, [
      this.accountLockKey(args.businessId, args.sourceCustomerId),
      this.accountLockKey(args.businessId, args.targetCustomerId),
    ]);

    const sourceAccount = await tx.customerLoyaltyAccount.findFirst({
      where: {
        businessId: args.businessId,
        customerId: args.sourceCustomerId,
        status: LoyaltyAccountStatus.ACTIVE,
      },
    });

    if (!sourceAccount) {
      return { merged: false, pointsTransferred: 0 };
    }

    const activeSourceRedemptions =
      await tx.customerLoyaltyRedemption.count({
        where: {
          businessId: args.businessId,
          accountId: sourceAccount.id,
          status: LoyaltyRedemptionStatus.RESERVED,
        },
      });

    if (
      sourceAccount.reservedPoints > 0 ||
      activeSourceRedemptions > 0
    ) {
      throw new ConflictException({
        code: 'CUSTOMER_LOYALTY_ACTIVE_REDEMPTION_BLOCKS_MERGE',
        reservedPoints: sourceAccount.reservedPoints,
        activeRedemptions: activeSourceRedemptions,
        message:
          'Cancel source-customer loyalty redemption reservations before merging customer identities.',
      });
    }

    let targetAccount = await tx.customerLoyaltyAccount.findUnique({
      where: { customerId: args.targetCustomerId },
    });

    if (!targetAccount) {
      targetAccount = await tx.customerLoyaltyAccount.create({
        data: {
          businessId: args.businessId,
          customerId: args.targetCustomerId,
        },
      });
    }

    if (targetAccount.status !== LoyaltyAccountStatus.ACTIVE) {
      throw new ConflictException(
        'Merge target loyalty account is not active.',
      );
    }

    const transferPoints = sourceAccount.pointsBalance;

    if (transferPoints !== 0) {
      await tx.customerLoyaltyTransaction.create({
        data: {
          businessId: args.businessId,
          customerId: args.sourceCustomerId,
          accountId: sourceAccount.id,
          type: LoyaltyTransactionType.MERGE_OUT,
          pointsDelta: -transferPoints,
          balanceAfter: 0,
          reservedAfter: 0,
          sourceType: LoyaltySourceType.CUSTOMER_MERGE,
          sourceId: args.targetCustomerId,
          referenceKey:
            `merge-out:${args.sourceCustomerId}:${args.targetCustomerId}`,
          actorUserId: args.actorUserId,
          reason: args.reason,
        },
      });

      await tx.customerLoyaltyTransaction.create({
        data: {
          businessId: args.businessId,
          customerId: args.targetCustomerId,
          accountId: targetAccount.id,
          type: LoyaltyTransactionType.MERGE_IN,
          pointsDelta: transferPoints,
          balanceAfter: targetAccount.pointsBalance + transferPoints,
          reservedAfter: targetAccount.reservedPoints,
          sourceType: LoyaltySourceType.CUSTOMER_MERGE,
          sourceId: args.sourceCustomerId,
          referenceKey:
            `merge-in:${args.sourceCustomerId}:${args.targetCustomerId}`,
          actorUserId: args.actorUserId,
          reason: args.reason,
        },
      });
    }

    const updatedTarget = await tx.customerLoyaltyAccount.update({
      where: { id: targetAccount.id },
      data: {
        pointsBalance: targetAccount.pointsBalance + transferPoints,
        lifetimeEarned: { increment: sourceAccount.lifetimeEarned },
        lifetimeRedeemed: { increment: sourceAccount.lifetimeRedeemed },
        lifetimeReversed: { increment: sourceAccount.lifetimeReversed },
        manualAdjustmentNet: {
          increment: sourceAccount.manualAdjustmentNet,
        },
      },
    });

    const updatedSource = await tx.customerLoyaltyAccount.update({
      where: { id: sourceAccount.id },
      data: {
        status: LoyaltyAccountStatus.MERGED,
        pointsBalance: 0,
        reservedPoints: 0,
        mergedIntoAccountId: targetAccount.id,
      },
    });

    await this.createAudit(tx, {
      businessId: args.businessId,
      customerId: args.sourceCustomerId,
      accountId: sourceAccount.id,
      actorUserId: args.actorUserId,
      action: 'LOYALTY_ACCOUNT_MERGED_SOURCE',
      reason: args.reason,
      beforeState: sourceAccount,
      afterState: updatedSource,
      metadata: {
        targetCustomerId: args.targetCustomerId,
        targetAccountId: targetAccount.id,
        pointsTransferred: transferPoints,
      },
    });

    await this.createAudit(tx, {
      businessId: args.businessId,
      customerId: args.targetCustomerId,
      accountId: targetAccount.id,
      actorUserId: args.actorUserId,
      action: 'LOYALTY_ACCOUNT_MERGED_TARGET',
      reason: args.reason,
      beforeState: targetAccount,
      afterState: updatedTarget,
      metadata: {
        sourceCustomerId: args.sourceCustomerId,
        sourceAccountId: sourceAccount.id,
        pointsTransferred: transferPoints,
      },
    });

    return {
      merged: true,
      pointsTransferred: transferPoints,
      sourceAccountId: sourceAccount.id,
      targetAccountId: targetAccount.id,
    };
  }
}
