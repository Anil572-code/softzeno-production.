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
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-ledger-hardening-safe-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
function replaceBetween(startNeedle, endNeedle, replacement) {
  const start = text.indexOf(startNeedle);
  if (start === -1) throw new Error("Missing start: " + startNeedle);
  const end = text.indexOf(endNeedle, start + startNeedle.length);
  if (end === -1) throw new Error("Missing end: " + endNeedle);
  text = text.slice(0, start) + replacement + text.slice(end);
}
replaceBetween(
  "  async blockAccount(",
  "  async unblockAccount(",
`  async blockAccount(businessId: string, accountId: string, reason?: string) {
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
`
);
replaceBetween(
  "  async unblockAccount(",
  "  async archiveAccount(",
`  async unblockAccount(businessId: string, accountId: string) {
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
`
);
const supplierStart = text.indexOf("  async supplierPayment(");
if (supplierStart === -1) throw new Error("Missing supplierPayment method.");
const supplierEnd = text.indexOf("\n}", supplierStart);
if (supplierEnd === -1) throw new Error("Could not locate supplierPayment end.");
let supplierBlock = text.slice(supplierStart, supplierEnd);
if (!supplierBlock.includes("voucherNumber")) {
  const oldResultStart =
`      const result = await this.createLedgerEntry(tx, {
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
      });`;
  const newResultStart =
`      const voucherCount = await tx.ledgerEntry.count({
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
      });`;
  if (!supplierBlock.includes(oldResultStart)) {
    throw new Error("Could not find supplier createLedgerEntry block.");
  }
  supplierBlock = supplierBlock.replace(oldResultStart, newResultStart);
  supplierBlock = supplierBlock.replace(
    "note: note || 'Supplier payment',",
    "note: (note || 'Supplier payment') + ' - ' + voucherNumber,"
  );
  supplierBlock = supplierBlock.replace(
`      return {
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };`,
`      return {
        voucherNumber,
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };`
  );
  text = text.slice(0, supplierStart) + supplierBlock + text.slice(supplierEnd);
}
fs.writeFileSync(file, text, "utf8");
console.log("Ledger hardening applied safely.");
console.log("Backup created:");
console.log(backup);
