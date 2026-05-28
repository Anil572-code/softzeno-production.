const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "backend",
  "src",
  "modules",
  "ledger",
  "services",
  "ledger.service.ts"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find ledger.service.ts");
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-ledger-hardening-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
const oldBlockUnblockArchive = `  async blockAccount(businessId: string, accountId: string, reason?: string) {
    const cleanReason = this.clean(reason);
    if (!cleanReason) {
      throw new BadRequestException('Block reason is required');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: accountId },
      data: {
        status: LedgerAccountStatus.Blocked,
        blockedReason: cleanReason,
      },
    });
    if (updated.businessId !== businessId) {
      throw new NotFoundException('Ledger account not found');
    }
    return this.serializeAccount(updated);
  }
  async unblockAccount(businessId: string, accountId: string) {
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: accountId },
      data: {
        status: LedgerAccountStatus.Active,
        blockedReason: null,
      },
    });
    if (updated.businessId !== businessId) {
      throw new NotFoundException('Ledger account not found');
    }
    return this.serializeAccount(updated);
  }
  async archiveAccount(businessId: string, accountId: string) {`;
const newBlockUnblockArchive = `  async blockAccount(businessId: string, accountId: string, reason?: string) {
    const cleanReason = this.clean(reason);
    if (!cleanReason) {
      throw new BadRequestException('Block reason is required');
    }
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account cannot be blocked');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Blocked,
        blockedReason: cleanReason,
      },
    });
    return this.serializeAccount(updated);
  }
  async unblockAccount(businessId: string, accountId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account cannot be unblocked');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Active,
        blockedReason: null,
      },
    });
    return this.serializeAccount(updated);
  }
  async archiveAccount(businessId: string, accountId: string) {`;
if (!text.includes(oldBlockUnblockArchive)) {
  throw new Error("Could not find block/unblock block. Send lines 420-455 of ledger.service.ts");
}
text = text.replace(oldBlockUnblockArchive, newBlockUnblockArchive);
const oldSupplierResult = `      const result = await this.createLedgerEntry(tx, {
        businessId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.SupplierPayment,
        sourceType: LedgerSourceType.Manual,
        amount,
        description: 'Supplier payment',
        note: note || undefined,
        createdById: userId,
        createdByName: userName,
      });
      if (cashSession) {
        await tx.cashMovement.create({
          data: {
            businessId,
            cashSessionId: cashSession.id,
            direction: CashMovementDirection.CashOut,
            amount: this.toDecimal(amount),
            note: note || 'Supplier payment',
            userId,
            userName,
          },
        });
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }
      return {
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };`;
const newSupplierResult = `      const voucherCount = await tx.ledgerEntry.count({
        where: {
          businessId,
          kind: LedgerEntryKind.SupplierPayment,
        },
      });
      const voucherNumber =
        'SPV-' +
        new Date().toISOString().slice(0, 10).replace(/-/g, '') +
        '-' +
        String(voucherCount + 1).padStart(5, '0');
      const result = await this.createLedgerEntry(tx, {
        businessId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.SupplierPayment,
        sourceType: LedgerSourceType.Manual,
        sourceReference: voucherNumber,
        amount,
        description: 'Supplier payment ' + voucherNumber,
        note: note || undefined,
        createdById: userId,
        createdByName: userName,
      });
      if (cashSession) {
        await tx.cashMovement.create({
          data: {
            businessId,
            cashSessionId: cashSession.id,
            direction: CashMovementDirection.CashOut,
            amount: this.toDecimal(amount),
            note: (note || 'Supplier payment') + ' - ' + voucherNumber,
            userId,
            userName,
          },
        });
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }
      return {
        voucherNumber,
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };`;
if (!text.includes(oldSupplierResult)) {
  throw new Error("Could not find supplier payment result block. Send supplierPayment full method.");
}
text = text.replace(oldSupplierResult, newSupplierResult);
fs.writeFileSync(file, text, "utf8");
console.log("Ledger hardening patch applied.");
console.log("Backup created:");
console.log(backup);
