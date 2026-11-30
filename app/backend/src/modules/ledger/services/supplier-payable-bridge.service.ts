import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  LedgerAccountStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerEntryKind,
  LedgerSourceType,
  OutletStatus,
  PartyLedgerIdentityType,
  Prisma,
} from '@prisma/client';

export type SupplierPayableBridgeActor = {
  userId?: string;
  name?: string;
};

export type ApprovedSupplierBillPayableInput = {
  businessId: string;
  outletId: string;
  supplierId: string;
  supplierBillId: string;
  billNumber: string;
  vendorInvoiceNumber: string;
  totalAmount: Prisma.Decimal | string | number;
  dueDate?: Date | null;
  note?: string | null;
};

export type SupplierCreditAllocationInput = {
  supplierBillId: string;
  amount: Prisma.Decimal | string | number;
};

export type SupplierCreditNotePayableInput = {
  businessId: string;
  outletId: string;
  supplierId: string;
  supplierReturnId: string;
  returnNumber: string;
  creditNoteNumber: string;
  creditAmount: Prisma.Decimal | string | number;
  allocations: SupplierCreditAllocationInput[];
  note?: string | null;
};


@Injectable()
export class SupplierPayableBridgeService {
  private async requireOutletTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
  ) {
    const cleanOutletId = String(outletId || '').trim();
    if (!cleanOutletId) {
      throw new ConflictException(
        'Procurement payable requires an exact outlet authority.',
      );
    }
    const outlet = await tx.outlet.findFirst({
      where: {
        id: cleanOutletId,
        businessId,
        status: OutletStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!outlet) {
      throw new ConflictException(
        'Procurement payable outlet is not active for this business.',
      );
    }
    return outlet.id;
  }

  private async acquireBalanceLockTx(
    tx: Prisma.TransactionClient,
    lockKey: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ locked: boolean }>>(
      Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${lockKey})) AS "locked"`,
    );
    if (rows.length !== 1 || rows[0]?.locked !== true) {
      throw new ConflictException(
        'Another Ledger balance operation is already processing this account. Please retry.',
      );
    }
  }

  private async outletStateTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    accountId: string,
  ) {
    return tx.ledgerAccountOutletState.upsert({
      where: {
        businessId_outletId_accountId: {
          businessId,
          outletId,
          accountId,
        },
      },
      create: {
        businessId,
        outletId,
        accountId,
        currentBalance: new Prisma.Decimal(0),
      },
      update: {},
    });
  }
  /**
   * Canonical Procurement -> Party Ledger bridge.
   *
   * Procurement owns the Supplier identity and Supplier Bill lifecycle.
   * Ledger owns the operational supplier payable subledger.
   * Finance remains the canonical General Ledger and is not written here.
   */
  async postApprovedSupplierBillTx(
    tx: Prisma.TransactionClient,
    input: ApprovedSupplierBillPayableInput,
    actor: SupplierPayableBridgeActor = {},
  ) {
    const outletId = await this.requireOutletTx(
      tx,
      input.businessId,
      input.outletId,
    );
    const total = new Prisma.Decimal(input.totalAmount);
    if (!total.greaterThan(0)) {
      throw new ConflictException('Approved Supplier Bill payable must be greater than zero.');
    }

    const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>(
      Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${`supplier-payable:${input.businessId}:${input.supplierId}`})) AS "locked"`,
    );
    if (lockRows.length !== 1 || lockRows[0]?.locked !== true) {
      throw new ConflictException(
        'Another Supplier payable operation is already processing this Supplier. Please retry.',
      );
    }

    const account = await this.ensureSupplierAccountTx(
      tx,
      input.businessId,
      input.supplierId,
      actor,
    );

    const existing = await tx.ledgerEntry.findFirst({
      where: {
        businessId: input.businessId,
        outletId,
        accountId: account.id,
        kind: LedgerEntryKind.SupplierPurchase,
        sourceType: LedgerSourceType.SupplierBill,
        sourceId: input.supplierBillId,
        isVoided: false,
      },
      select: {
        id: true,
        debitAmount: true,
        creditAmount: true,
        balanceAfter: true,
        outletBalanceAfter: true,
      },
    });

    if (existing) {
      const recorded = new Prisma.Decimal(existing.debitAmount).minus(existing.creditAmount);
      if (!recorded.equals(total)) {
        throw new ConflictException(
          'Supplier Bill already reached Ledger with a different amount. Reversal/correction is required instead of rewriting the approved bill.',
        );
      }
      return {
        accountId: account.id,
        accountCode: account.code,
        ledgerEntryId: existing.id,
        idempotentReplay: true,
        balanceAfter: new Prisma.Decimal(existing.balanceAfter).toFixed(2),
        outletBalanceAfter: existing.outletBalanceAfter
          ? new Prisma.Decimal(existing.outletBalanceAfter).toFixed(2)
          : null,
      };
    }

    await this.acquireBalanceLockTx(
      tx,
      `ledger-account-balance:${input.businessId}:${account.id}`,
    );
    await this.acquireBalanceLockTx(
      tx,
      `ledger-outlet-balance:${input.businessId}:${outletId}:${account.id}`,
    );

    const locked = await tx.ledgerAccount.findUnique({ where: { id: account.id } });
    if (!locked) throw new NotFoundException('Supplier Ledger account disappeared during payable posting.');

    const outletState = await this.outletStateTx(
      tx,
      input.businessId,
      outletId,
      account.id,
    );
    const outletBalanceAfter = new Prisma.Decimal(outletState.currentBalance).add(total);
    const nextBalance = new Prisma.Decimal(locked.currentBalance).add(total);

    await tx.ledgerAccountOutletState.update({
      where: {
        businessId_outletId_accountId: {
          businessId: input.businessId,
          outletId,
          accountId: account.id,
        },
      },
      data: {
        currentBalance: outletBalanceAfter,
        version: { increment: 1 },
      },
    });

    const updatedAccount = await tx.ledgerAccount.update({
      where: { id: account.id },
      data: {
        currentBalance: nextBalance,
      },
    });

    const entry = await tx.ledgerEntry.create({
      data: {
        businessId: input.businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Debit,
        kind: LedgerEntryKind.SupplierPurchase,
        sourceType: LedgerSourceType.SupplierBill,
        sourceId: input.supplierBillId,
        sourceReference: input.vendorInvoiceNumber || input.billNumber,
        debitAmount: total,
        creditAmount: new Prisma.Decimal(0),
        balanceAfter: nextBalance,
        outletBalanceAfter,
        dueDate: input.dueDate ?? undefined,
        description: `Supplier Bill ${input.vendorInvoiceNumber || input.billNumber}`,
        note: input.note || undefined,
        createdById: actor.userId,
        createdByName: actor.name,
      },
    });

    await tx.partyLedgerAuditEvent.create({
      data: {
        businessId: input.businessId,
        outletId,
        ledgerAccountId: account.id,
        action: 'SUPPLIER_PAYABLE_RECOGNIZED_FROM_PROCUREMENT',
        actorUserId: actor.userId,
        actorName: actor.name,
        reason: 'Approved Procurement Supplier Bill',
        afterState: {
          supplierBillId: input.supplierBillId,
          billNumber: input.billNumber,
          vendorInvoiceNumber: input.vendorInvoiceNumber,
          amount: total.toFixed(2),
          ledgerEntryId: entry.id,
          balanceAfter: nextBalance.toFixed(2),
        } as Prisma.InputJsonValue,
        metadata: {
          canonicalSupplierId: input.supplierId,
          sourceAuthority: 'PROCUREMENT_SUPPLIER_BILL',
          financePostingPerformed: false,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      accountId: updatedAccount.id,
      accountCode: updatedAccount.code,
      ledgerEntryId: entry.id,
      idempotentReplay: false,
      balanceAfter: nextBalance.toFixed(2),
      outletBalanceAfter: outletBalanceAfter.toFixed(2),
    };
  }

  async postSupplierCreditTx(
    tx: Prisma.TransactionClient,
    input: SupplierCreditNotePayableInput,
    actor: SupplierPayableBridgeActor = {},
  ) {
    const outletId = await this.requireOutletTx(
      tx,
      input.businessId,
      input.outletId,
    );
    const total = new Prisma.Decimal(input.creditAmount).toDecimalPlaces(2);
    if (!total.greaterThan(0)) {
      throw new ConflictException('Supplier credit must be greater than zero.');
    }

    const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>(
      Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${`supplier-payable:${input.businessId}:${input.supplierId}`})) AS "locked"`,
    );
    if (lockRows.length !== 1 || lockRows[0]?.locked !== true) {
      throw new ConflictException(
        'Another Supplier payable operation is already processing this Supplier. Please retry.',
      );
    }

    const account = await this.ensureSupplierAccountTx(
      tx,
      input.businessId,
      input.supplierId,
      actor,
    );

    const existing = await tx.ledgerEntry.findFirst({
      where: {
        businessId: input.businessId,
        outletId,
        accountId: account.id,
        kind: LedgerEntryKind.CreditNote,
        sourceType: LedgerSourceType.CreditNote,
        sourceId: input.supplierReturnId,
        isVoided: false,
      },
      include: {
        allocationsAsSource: true,
      },
    });

    if (existing) {
      if (!new Prisma.Decimal(existing.creditAmount).toDecimalPlaces(2).equals(total)) {
        throw new ConflictException(
          'Supplier credit already reached Ledger with a different amount. Use a governed correction instead of rewriting it.',
        );
      }

      const allocatedAmount = existing.allocationsAsSource.reduce(
        (sum, allocation) => sum.add(allocation.amount),
        new Prisma.Decimal(0),
      );

      return {
        accountId: account.id,
        accountCode: account.code,
        ledgerEntryId: existing.id,
        idempotentReplay: true,
        allocatedAmount: allocatedAmount.toFixed(2),
        unallocatedAmount: total.sub(allocatedAmount).toFixed(2),
        balanceAfter: new Prisma.Decimal(existing.balanceAfter).toFixed(2),
        outletBalanceAfter: existing.outletBalanceAfter
          ? new Prisma.Decimal(existing.outletBalanceAfter).toFixed(2)
          : null,
      };
    }

    await this.acquireBalanceLockTx(
      tx,
      `ledger-account-balance:${input.businessId}:${account.id}`,
    );
    await this.acquireBalanceLockTx(
      tx,
      `ledger-outlet-balance:${input.businessId}:${outletId}:${account.id}`,
    );

    const locked = await tx.ledgerAccount.findUnique({ where: { id: account.id } });
    if (!locked) {
      throw new NotFoundException('Supplier Ledger account disappeared during credit posting.');
    }

    const outletState = await this.outletStateTx(
      tx,
      input.businessId,
      outletId,
      account.id,
    );
    const outletBalanceAfter = new Prisma.Decimal(outletState.currentBalance).sub(total);
    const nextBalance = new Prisma.Decimal(locked.currentBalance).sub(total);

    await tx.ledgerAccountOutletState.update({
      where: {
        businessId_outletId_accountId: {
          businessId: input.businessId,
          outletId,
          accountId: account.id,
        },
      },
      data: {
        currentBalance: outletBalanceAfter,
        version: { increment: 1 },
      },
    });

    const updatedAccount = await tx.ledgerAccount.update({
      where: { id: account.id },
      data: {
        currentBalance: nextBalance,
      },
    });

    const entry = await tx.ledgerEntry.create({
      data: {
        businessId: input.businessId,
        outletId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.CreditNote,
        sourceType: LedgerSourceType.CreditNote,
        sourceId: input.supplierReturnId,
        sourceReference: input.creditNoteNumber || input.returnNumber,
        debitAmount: new Prisma.Decimal(0),
        creditAmount: total,
        balanceAfter: nextBalance,
        outletBalanceAfter,
        description: `Supplier Credit Note ${input.creditNoteNumber || input.returnNumber}`,
        note: input.note || undefined,
        createdById: actor.userId,
        createdByName: actor.name,
      },
    });

    const requestedByBill = new Map<string, Prisma.Decimal>();
    for (const allocation of input.allocations || []) {
      const supplierBillId = String(allocation.supplierBillId || '').trim();
      const amount = new Prisma.Decimal(allocation.amount || 0).toDecimalPlaces(2);
      if (!supplierBillId || !amount.greaterThan(0)) continue;
      requestedByBill.set(
        supplierBillId,
        (requestedByBill.get(supplierBillId) ?? new Prisma.Decimal(0)).add(amount),
      );
    }

    const requestedTotal = Array.from(requestedByBill.values()).reduce(
      (sum, value) => sum.add(value),
      new Prisma.Decimal(0),
    );
    if (!requestedTotal.equals(total)) {
      throw new ConflictException(
        `Supplier credit allocation total must equal the credit amount. Allocations=${requestedTotal.toFixed(2)} Credit=${total.toFixed(2)}.`,
      );
    }

    let appliedAllocation = new Prisma.Decimal(0);
    for (const [supplierBillId, requested] of requestedByBill.entries()) {
      const target = await tx.ledgerEntry.findFirst({
        where: {
          businessId: input.businessId,
          outletId,
          accountId: account.id,
          kind: LedgerEntryKind.SupplierPurchase,
          sourceType: LedgerSourceType.SupplierBill,
          sourceId: supplierBillId,
          isVoided: false,
        },
        include: {
          allocationsAsTarget: {
            include: {
              sourceEntry: {
                select: {
                  isVoided: true,
                },
              },
            },
          },
        },
      });

      if (!target) {
        throw new ConflictException(
          `The Supplier Bill ${supplierBillId} does not have a canonical Supplier Ledger payable to receive this credit.`,
        );
      }

      const alreadyAllocated = target.allocationsAsTarget.reduce(
        (sum, allocation) =>
          allocation.sourceEntry?.isVoided
            ? sum
            : sum.add(allocation.amount),
        new Prisma.Decimal(0),
      );
      const remaining = Prisma.Decimal.max(
        new Prisma.Decimal(target.debitAmount).sub(alreadyAllocated),
        new Prisma.Decimal(0),
      );
      const applyAmount = Prisma.Decimal.min(requested, remaining).toDecimalPlaces(2);

      if (applyAmount.greaterThan(0)) {
        await tx.ledgerEntryAllocation.create({
          data: {
            businessId: input.businessId,
            outletId,
            accountId: account.id,
            sourceEntryId: entry.id,
            targetEntryId: target.id,
            amount: applyAmount,
            note: `Supplier Credit Note ${input.creditNoteNumber || input.returnNumber}`,
            createdById: actor.userId,
            createdByName: actor.name,
          },
        });
        appliedAllocation = appliedAllocation.add(applyAmount);
      }
    }

    await tx.partyLedgerAuditEvent.create({
      data: {
        businessId: input.businessId,
        outletId,
        ledgerAccountId: account.id,
        action: 'SUPPLIER_CREDIT_RECOGNIZED_FROM_PROCUREMENT_RETURN',
        actorUserId: actor.userId,
        actorName: actor.name,
        reason: 'Resolved Procurement Supplier Return with supplier credit note',
        afterState: {
          supplierReturnId: input.supplierReturnId,
          returnNumber: input.returnNumber,
          creditNoteNumber: input.creditNoteNumber,
          amount: total.toFixed(2),
          ledgerEntryId: entry.id,
          allocatedAmount: appliedAllocation.toFixed(2),
          unallocatedAmount: total.sub(appliedAllocation).toFixed(2),
          balanceAfter: nextBalance.toFixed(2),
        } as Prisma.InputJsonValue,
        metadata: {
          canonicalSupplierId: input.supplierId,
          sourceAuthority: 'PROCUREMENT_SUPPLIER_RETURN_CREDIT',
          financePostingPerformed: false,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      accountId: updatedAccount.id,
      accountCode: updatedAccount.code,
      ledgerEntryId: entry.id,
      idempotentReplay: false,
      allocatedAmount: appliedAllocation.toFixed(2),
      unallocatedAmount: total.sub(appliedAllocation).toFixed(2),
      balanceAfter: nextBalance.toFixed(2),
      outletBalanceAfter: outletBalanceAfter.toFixed(2),
    };
  }

  private async ensureSupplierAccountTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    supplierId: string,
    actor: SupplierPayableBridgeActor,
  ) {
    const supplier = await tx.inventorySupplier.findFirst({
      where: { id: supplierId, businessId },
      include: { procurementProfile: true },
    });
    if (!supplier) throw new NotFoundException('Canonical Procurement Supplier was not found.');

    const existingLink = await tx.partyLedgerIdentityLink.findFirst({
      where: {
        businessId,
        identityType: PartyLedgerIdentityType.SUPPLIER,
        sourceEntityId: supplierId,
      },
      include: { ledgerAccount: true },
    });

    const canonicalStatus =
      supplier.isActive && supplier.procurementProfile?.status !== 'INACTIVE'
        ? LedgerAccountStatus.Active
        : LedgerAccountStatus.Inactive;

    if (existingLink) {
      if (existingLink.ledgerAccount.type !== LedgerAccountType.Supplier) {
        throw new ConflictException(
          'Canonical Supplier identity is linked to a non-Supplier Ledger account.',
        );
      }
      return tx.ledgerAccount.update({
        where: { id: existingLink.ledgerAccountId },
        data: {
          name: supplier.name,
          phone: supplier.phone,
          email: supplier.email,
          panOrVat: supplier.procurementProfile?.taxRegistrationNumber || undefined,
          address: supplier.address,
          contactPerson: supplier.procurementProfile?.contactPerson || undefined,
          creditLimit: supplier.procurementProfile?.creditLimit ?? new Prisma.Decimal(0),
          creditDays: Math.max(0, supplier.procurementProfile?.paymentTermDays ?? 0),
          status:
            existingLink.ledgerAccount.status === LedgerAccountStatus.Archived
              ? LedgerAccountStatus.Archived
              : canonicalStatus,
        },
      });
    }

    const code = await this.uniqueSupplierCodeTx(
      tx,
      businessId,
      supplier.procurementProfile?.vendorCode || supplier.id,
    );
    const account = await tx.ledgerAccount.create({
      data: {
        businessId,
        type: LedgerAccountType.Supplier,
        status: canonicalStatus,
        code,
        name: supplier.name,
        phone: supplier.phone,
        email: supplier.email,
        panOrVat: supplier.procurementProfile?.taxRegistrationNumber || undefined,
        address: supplier.address,
        contactPerson: supplier.procurementProfile?.contactPerson || undefined,
        creditLimit: supplier.procurementProfile?.creditLimit ?? new Prisma.Decimal(0),
        creditDays: Math.max(0, supplier.procurementProfile?.paymentTermDays ?? 0),
        openingBalance: new Prisma.Decimal(0),
        currentBalance: new Prisma.Decimal(0),
        notes: 'Automatically opened from canonical Procurement Supplier when the first approved Supplier Bill reached Ledger.',
        createdById: actor.userId,
        createdByName: actor.name,
      },
    });

    const link = await tx.partyLedgerIdentityLink.create({
      data: {
        businessId,
        ledgerAccountId: account.id,
        identityType: PartyLedgerIdentityType.SUPPLIER,
        sourceEntityId: supplierId,
        linkedByUserId: actor.userId,
        linkedByName: actor.name,
        linkReason: 'Automatic exact canonical Supplier link from approved Procurement Supplier Bill',
      },
    });

    await tx.partyLedgerAuditEvent.create({
      data: {
        businessId,
        ledgerAccountId: account.id,
        action: 'SUPPLIER_LEDGER_ACCOUNT_AUTO_OPENED_FROM_PROCUREMENT',
        actorUserId: actor.userId,
        actorName: actor.name,
        reason: 'First approved Procurement Supplier Bill',
        afterState: {
          ledgerAccountId: account.id,
          code: account.code,
          canonicalSupplierId: supplierId,
          partyIdentityLinkId: link.id,
        } as Prisma.InputJsonValue,
        metadata: {
          supplierMasterAuthority: 'PROCUREMENT',
          automaticHeuristicLinking: false,
          exactSourceIdentityLink: true,
        } as Prisma.InputJsonValue,
      },
    });

    return account;
  }

  private async uniqueSupplierCodeTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    canonicalCode: string,
  ) {
    const safe = String(canonicalCode)
      .toUpperCase()
      .replace(/^VEN-/, '')
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(-24);
    const base = `SUP-${safe || 'AUTO'}`;
    for (let index = 0; index < 50; index += 1) {
      const candidate = index === 0 ? base : `${base}-${index + 1}`;
      const exists = await tx.ledgerAccount.findFirst({
        where: { businessId, code: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    throw new ConflictException('Could not allocate a unique Supplier Ledger account code.');
  }
}
