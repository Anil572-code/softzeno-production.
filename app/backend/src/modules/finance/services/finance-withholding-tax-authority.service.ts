import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { FinanceAccountClass, FinanceAccountStatus, FinanceAccountingPeriodStatus, FinanceBankAccountStatus, FinanceJournalStatus, FinanceJournalType, FinanceWithholdingTaxDirection, FinanceWithholdingTaxEntryStatus, FinanceWithholdingTaxSettlementStatus, Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_WITHHOLDING_TAX_ACTIONS, FINANCE_WITHHOLDING_TAX_RULES, FINANCE_WITHHOLDING_TAX_SOURCE_TYPES } from "../constants/finance-withholding-tax.constants";
import { FinanceWithholdingActor, FinanceWithholdingEntryInput, FinanceWithholdingProfileInput, FinanceWithholdingSettlementActionInput, FinanceWithholdingSettlementInput, FinanceWithholdingVersionInput } from "../contracts/finance-withholding-tax.contract";
import { FinanceJournalSequenceService } from "./finance-journal-sequence.service";

type Tx = Prisma.TransactionClient | PrismaService;

@Injectable()
export class FinanceWithholdingTaxAuthorityService {
  constructor(private readonly prisma: PrismaService, private readonly sequence: FinanceJournalSequenceService) {}

  profile(businessId: string) { return this.prisma.financeWithholdingTaxProfile.findUnique({ where: { businessId } }); }

  async eligibleAccounts(businessId: string) {
    const [roles, banks, accounts] = await Promise.all([
      this.prisma.financeAccountRoleMap.findMany({ where: { businessId, isActive: true }, select: { accountId: true } }),
      this.prisma.financeBankAccount.findMany({ where: { businessId, status: FinanceBankAccountStatus.ACTIVE }, select: { id: true, code: true, bankName: true, accountName: true, financeControlAccountId: true }, orderBy: [{ isPrimary: "desc" }, { code: "asc" }] }),
      this.prisma.financeAccount.findMany({ where: { businessId, status: FinanceAccountStatus.ACTIVE, isPostingAccount: true, class: { in: [FinanceAccountClass.ASSET, FinanceAccountClass.LIABILITY] } }, select: { id: true, code: true, name: true, class: true }, orderBy: [{ class: "asc" }, { code: "asc" }] }),
    ]);
    const reserved = new Set(roles.map((x) => x.accountId));
    banks.forEach((b) => reserved.add(b.financeControlAccountId));
    return { withholdingAccounts: accounts.filter((a) => !reserved.has(a.id)), bankAccounts: banks, reservedControlAccountsExcluded: true };
  }

  async updateProfile(businessId: string, input: FinanceWithholdingProfileInput, actor: FinanceWithholdingActor = {}) {
    const current = await this.prisma.financeWithholdingTaxProfile.findUnique({ where: { businessId } });
    if (current && current.version !== this.ver(input.expectedVersion)) throw new ConflictException("Withholding profile changed concurrently. Refresh and retry.");
    const payable = this.optId(input.payableAccountId), receivable = this.optId(input.receivableAccountId);
    if (!payable && !receivable) throw new BadRequestException("Configure at least one dedicated withholding payable or receivable account.");
    if (payable && receivable && payable === receivable) throw new BadRequestException("Payable and receivable accounts must be different.");
    if (payable) await this.assertDedicated(this.prisma, businessId, payable, FinanceAccountClass.LIABILITY);
    if (receivable) await this.assertDedicated(this.prisma, businessId, receivable, FinanceAccountClass.ASSET);
    return this.prisma.$transaction(async (tx) => {
      const result = current
        ? await tx.financeWithholdingTaxProfile.update({ where: { businessId }, data: { payableAccountId: payable, receivableAccountId: receivable, isActive: true, version: { increment: 1 }, updatedById: actor.actorUserId, updatedByName: actor.actorName } })
        : await tx.financeWithholdingTaxProfile.create({ data: { businessId, payableAccountId: payable, receivableAccountId: receivable, isActive: true, updatedById: actor.actorUserId, updatedByName: actor.actorName } });
      await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_PROFILE", result.id, FINANCE_WITHHOLDING_TAX_ACTIONS.PROFILE_UPDATED, actor, { reservedControlAccountsExcluded: true, scope: "WITHHOLDING_ONLY_VAT_IRD_AP_AR_UNCHANGED" });
      return result;
    }, this.serializable());
  }

  async sourceLines(businessId: string, rawDirection: unknown) {
    const direction = this.dir(rawDirection), profile = await this.needProfile(this.prisma, businessId);
    const accountId = direction === FinanceWithholdingTaxDirection.PAYABLE ? profile.payableAccountId : profile.receivableAccountId;
    if (!accountId) throw new ConflictException(`${direction} withholding account is not configured.`);
    const lines = await this.prisma.financeJournalLine.findMany({ where: { accountId, journal: { businessId, status: FinanceJournalStatus.POSTED }, ...(direction === FinanceWithholdingTaxDirection.PAYABLE ? { creditAmount: { gt: 0 } } : { debitAmount: { gt: 0 } }) }, include: { journal: { select: { id: true, journalNumber: true, postingDate: true, sourceDocumentNumber: true, description: true } } }, orderBy: { createdAt: "desc" }, take: 250 });
    const ids = lines.map((l) => l.id);
    const allocations = ids.length ? await this.prisma.financeWithholdingTaxEntry.groupBy({ by: ["sourceJournalLineId"], where: { businessId, sourceJournalLineId: { in: ids }, status: { not: FinanceWithholdingTaxEntryStatus.CANCELLED } }, _sum: { withholdingAmount: true } }) : [];
    const used = new Map(allocations.map((x) => [x.sourceJournalLineId, x._sum.withholdingAmount ?? this.zero()]));
    return lines.map((l) => { const authority = direction === FinanceWithholdingTaxDirection.PAYABLE ? l.creditAmount : l.debitAmount; const u = used.get(l.id) ?? this.zero(); const available = Prisma.Decimal.max(this.zero(), authority.minus(u)).toDecimalPlaces(2); return { id: l.id, journalNumber: l.journal.journalNumber, postingDate: l.journal.postingDate.toISOString(), sourceDocumentNumber: l.journal.sourceDocumentNumber, description: l.description || l.journal.description, authorityAmount: authority.toFixed(2), allocatedAmount: u.toFixed(2), availableAmount: available.toFixed(2) }; }).filter((x) => new Prisma.Decimal(x.availableAmount).greaterThan(0));
  }

  async listEntries(businessId: string) {
    const rows = await this.prisma.financeWithholdingTaxEntry.findMany({ where: { businessId }, orderBy: [{ sourcePostingDate: "desc" }, { entryNumber: "desc" }], take: 500 });
    const ids = rows.map((x) => x.id);
    const posted = ids.length ? await this.prisma.financeWithholdingTaxSettlement.groupBy({ by: ["entryId"], where: { businessId, entryId: { in: ids }, status: FinanceWithholdingTaxSettlementStatus.POSTED }, _sum: { amount: true } }) : [];
    const settled = new Map(posted.map((x) => [x.entryId, x._sum.amount ?? this.zero()]));
    return rows.map((x) => { const s = settled.get(x.id) ?? this.zero(); return { ...x, taxableBase: x.taxableBase.toFixed(2), ratePercent: x.ratePercent.toFixed(4), withholdingAmount: x.withholdingAmount.toFixed(2), settledAmount: s.toFixed(2), remainingAmount: Prisma.Decimal.max(this.zero(), x.withholdingAmount.minus(s)).toDecimalPlaces(2).toFixed(2) }; });
  }

  listSettlements(businessId: string) { return this.prisma.financeWithholdingTaxSettlement.findMany({ where: { businessId }, orderBy: [{ postingDate: "desc" }, { settlementNumber: "desc" }], take: 500 }); }

  async createEntry(businessId: string, input: FinanceWithholdingEntryInput, actor: FinanceWithholdingActor = {}) {
    const direction = this.dir(input.direction), sourceLineId = this.text(input.sourceJournalLineId, "sourceJournalLineId", 100), taxCode = this.text(input.taxCode, "Tax code", 40).toUpperCase();
    const base = this.money(input.taxableBase, "Taxable base"), rate = this.dec(input.ratePercent, "Rate percent").toDecimalPlaces(4);
    if (!base.greaterThan(0) || !rate.greaterThan(0) || rate.greaterThan(100)) throw new BadRequestException("Taxable base and withholding rate must be positive; rate cannot exceed 100 percent.");
    const amount = base.mul(rate).div(100).toDecimalPlaces(2);
    return this.prisma.$transaction(async (tx) => {
      const profile = await this.needProfile(tx, businessId), accountId = direction === FinanceWithholdingTaxDirection.PAYABLE ? profile.payableAccountId : profile.receivableAccountId;
      if (!accountId) throw new ConflictException(`${direction} withholding account is not configured.`);
      const source = await this.validateSource(tx, businessId, sourceLineId, direction, accountId, amount);
      const account = await tx.financeAccount.findUniqueOrThrow({ where: { id: accountId }, select: { id: true, code: true, name: true } });
      const seq = await tx.financeWithholdingTaxEntry.count({ where: { businessId } });
      const entry = await tx.financeWithholdingTaxEntry.create({ data: { businessId, entryNumber: `TDS-${String(seq + 1).padStart(6, "0")}`, direction, sourceJournalId: source.journal.id, sourceJournalLineId: source.id, sourceJournalNumber: source.journal.journalNumber, sourceDocumentNumber: source.journal.sourceDocumentNumber, sourcePostingDate: source.journal.postingDate, taxCode, taxableBase: base, ratePercent: rate, withholdingAmount: amount, withholdingAccountId: account.id, withholdingAccountCode: account.code, withholdingAccountName: account.name, counterpartyName: this.opt(input.counterpartyName, 180), counterpartyPanOrVat: this.opt(input.counterpartyPanOrVat, 40), certificateReference: this.opt(input.certificateReference, 120), note: this.opt(input.note, 500), createdById: actor.actorUserId, createdByName: actor.actorName } });
      await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_ENTRY", entry.id, FINANCE_WITHHOLDING_TAX_ACTIONS.ENTRY_CREATED, actor, { calculation: `${base.toFixed(2)} x ${rate.toFixed(4)}% = ${amount.toFixed(2)}`, recognition: "LINK_EXISTING_POSTED_GL_NO_DUPLICATE_AP_AR_VAT_IRD_POSTING" });
      return entry;
    }, this.serializable());
  }

  async activateEntry(businessId: string, id: string, input: FinanceWithholdingVersionInput, actor: FinanceWithholdingActor = {}) {
    const v = this.ver(input.expectedVersion), reason = this.reason(input.reason ?? actor.reason, "Activation reason");
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.financeWithholdingTaxEntry.findFirst({ where: { id, businessId } }); if (!e) throw new NotFoundException("Withholding entry not found.");
      if (e.status === FinanceWithholdingTaxEntryStatus.ACTIVE) return e; if (e.status !== FinanceWithholdingTaxEntryStatus.DRAFT || e.version !== v) throw new ConflictException("Only the current DRAFT withholding entry can be activated.");
      await this.validateSource(tx, businessId, e.sourceJournalLineId, e.direction, e.withholdingAccountId, e.withholdingAmount, e.id);
      const changed = await tx.financeWithholdingTaxEntry.updateMany({ where: { id, businessId, status: FinanceWithholdingTaxEntryStatus.DRAFT, version: v }, data: { status: FinanceWithholdingTaxEntryStatus.ACTIVE, activatedAt: new Date(), activatedById: actor.actorUserId, activatedByName: actor.actorName, version: { increment: 1 } } }); if (changed.count !== 1) throw new ConflictException("Withholding entry changed concurrently.");
      await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_ENTRY", id, FINANCE_WITHHOLDING_TAX_ACTIONS.ENTRY_ACTIVATED, { ...actor, reason }, { authoritativeGlSideEffect: "NONE_REGISTER_ACTIVATION_ONLY" });
      return tx.financeWithholdingTaxEntry.findUniqueOrThrow({ where: { id } });
    }, this.serializable());
  }

  async cancelEntry(businessId: string, id: string, input: FinanceWithholdingVersionInput, actor: FinanceWithholdingActor = {}) {
    const v = this.ver(input.expectedVersion), reason = this.reason(input.reason ?? actor.reason, "Cancellation reason");
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.financeWithholdingTaxEntry.findFirst({ where: { id, businessId } }); if (!e) throw new NotFoundException("Withholding entry not found.");
      if (e.status === FinanceWithholdingTaxEntryStatus.CANCELLED) return e; if ((e.status !== FinanceWithholdingTaxEntryStatus.DRAFT && e.status !== FinanceWithholdingTaxEntryStatus.ACTIVE) || e.version !== v) throw new ConflictException("Settled or stale withholding history cannot be cancelled.");
      const blocking = await tx.financeWithholdingTaxSettlement.findFirst({ where: { businessId, entryId: id, status: { in: [FinanceWithholdingTaxSettlementStatus.APPROVED, FinanceWithholdingTaxSettlementStatus.POSTED] } } }); if (blocking) throw new ConflictException("Cancel or reverse active settlements first.");
      await tx.financeWithholdingTaxEntry.update({ where: { id }, data: { status: FinanceWithholdingTaxEntryStatus.CANCELLED, cancelledAt: new Date(), cancelledById: actor.actorUserId, cancelledByName: actor.actorName, cancelReason: reason, version: { increment: 1 } } });
      await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_ENTRY", id, FINANCE_WITHHOLDING_TAX_ACTIONS.ENTRY_CANCELLED, { ...actor, reason });
      return tx.financeWithholdingTaxEntry.findUniqueOrThrow({ where: { id } });
    }, this.serializable());
  }

  async createSettlement(businessId: string, entryId: string, input: FinanceWithholdingSettlementInput, actor: FinanceWithholdingActor = {}) {
    const amount = this.money(input.amount, "Settlement amount"), bankAccountId = this.text(input.bankAccountId, "bankAccountId", 100), postingDate = this.date(input.postingDate, "postingDate"); if (!amount.greaterThan(0)) throw new BadRequestException("Settlement amount must be greater than zero.");
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.financeWithholdingTaxEntry.findFirst({ where: { id: entryId, businessId } }); if (!e || e.status !== FinanceWithholdingTaxEntryStatus.ACTIVE) throw new ConflictException("Only an ACTIVE withholding entry can be settled.");
      const remaining = await this.remaining(tx, businessId, e); if (amount.greaterThan(remaining)) throw new ConflictException(`Settlement exceeds remaining withholding amount ${remaining.toFixed(2)}.`);
      const period = await this.openPeriod(tx, businessId, postingDate);
      const bank = await tx.financeBankAccount.findFirst({ where: { id: bankAccountId, businessId, status: FinanceBankAccountStatus.ACTIVE }, include: { financeControlAccount: true } }); if (!bank || bank.financeControlAccount.status !== FinanceAccountStatus.ACTIVE || !bank.financeControlAccount.isPostingAccount) throw new BadRequestException("Active Finance bank account not found.");
      const latest = await tx.financeWithholdingTaxSettlement.findFirst({ where: { businessId, entryId }, orderBy: { revision: "desc" }, select: { revision: true } }); const revision = (latest?.revision ?? 0) + 1;
      const fingerprint = createHash("sha256").update(JSON.stringify({ entryId, amount: amount.toFixed(2), bankAccountId, postingDate: postingDate.toISOString(), accountingPeriodId: period.id })).digest("hex");
      const s = await tx.financeWithholdingTaxSettlement.create({ data: { businessId, entryId, revision, settlementNumber: `${e.entryNumber}-S${String(revision).padStart(2, "0")}`, amount, bankAccountId: bank.id, bankControlAccountId: bank.financeControlAccountId, bankCodeSnapshot: bank.code, bankNameSnapshot: bank.bankName, bankAccountNameSnapshot: bank.accountName, postingDate, accountingPeriodId: period.id, calculationFingerprint: fingerprint, createdById: actor.actorUserId, createdByName: actor.actorName } });
      await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_SETTLEMENT", s.id, FINANCE_WITHHOLDING_TAX_ACTIONS.SETTLEMENT_CREATED, actor, { amount: amount.toFixed(2) }); return s;
    }, this.serializable());
  }

  async approveSettlement(businessId: string, id: string, input: FinanceWithholdingSettlementActionInput, actor: FinanceWithholdingActor = {}) {
    const v = this.ver(input.expectedVersion), reason = this.reason(input.reason ?? actor.reason, "Approval reason"); return this.prisma.$transaction(async (tx) => { const s = await tx.financeWithholdingTaxSettlement.findFirst({ where: { id, businessId } }); if (!s) throw new NotFoundException("Withholding settlement not found."); if (s.status === FinanceWithholdingTaxSettlementStatus.APPROVED) return s; if (s.status !== FinanceWithholdingTaxSettlementStatus.DRAFT || s.version !== v) throw new ConflictException("Only the current DRAFT settlement can be approved."); this.makerChecker(s.createdById, actor); await tx.financeWithholdingTaxSettlement.update({ where: { id }, data: { status: FinanceWithholdingTaxSettlementStatus.APPROVED, approvedAt: new Date(), approvedById: actor.actorUserId, approvedByName: actor.actorName, version: { increment: 1 } } }); await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_SETTLEMENT", id, FINANCE_WITHHOLDING_TAX_ACTIONS.SETTLEMENT_APPROVED, { ...actor, reason }); return tx.financeWithholdingTaxSettlement.findUniqueOrThrow({ where: { id } }); }, this.serializable());
  }

  async cancelSettlement(businessId: string, id: string, input: FinanceWithholdingSettlementActionInput, actor: FinanceWithholdingActor = {}) {
    const v = this.ver(input.expectedVersion), reason = this.reason(input.reason ?? actor.reason, "Cancellation reason"); return this.prisma.$transaction(async (tx) => { const s = await tx.financeWithholdingTaxSettlement.findFirst({ where: { id, businessId } }); if (!s) throw new NotFoundException("Withholding settlement not found."); if (s.status === FinanceWithholdingTaxSettlementStatus.CANCELLED) return s; if ((s.status !== FinanceWithholdingTaxSettlementStatus.DRAFT && s.status !== FinanceWithholdingTaxSettlementStatus.APPROVED) || s.version !== v) throw new ConflictException("Cancel is available only before statutory settlement posting. Posted settlement requires governed reversal."); await tx.financeWithholdingTaxSettlement.update({ where: { id }, data: { status: FinanceWithholdingTaxSettlementStatus.CANCELLED, cancelledAt: new Date(), cancelledById: actor.actorUserId, cancelledByName: actor.actorName, cancelReason: reason, version: { increment: 1 } } }); await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_SETTLEMENT", id, FINANCE_WITHHOLDING_TAX_ACTIONS.SETTLEMENT_CANCELLED, { ...actor, reason }); return tx.financeWithholdingTaxSettlement.findUniqueOrThrow({ where: { id } }); }, this.serializable());
  }

  async postSettlement(businessId: string, id: string, input: FinanceWithholdingSettlementActionInput, actor: FinanceWithholdingActor = {}) {
    const v = this.ver(input.expectedVersion), reason = this.reason(input.reason ?? actor.reason, "Posting reason");
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.financeWithholdingTaxSettlement.findFirst({ where: { id, businessId } }); if (!s) throw new NotFoundException("Withholding settlement not found."); if (s.status === FinanceWithholdingTaxSettlementStatus.POSTED) return s; if (s.status !== FinanceWithholdingTaxSettlementStatus.APPROVED || s.version !== v) throw new ConflictException("Only the current APPROVED settlement can be posted.");
      const e = await tx.financeWithholdingTaxEntry.findFirst({ where: { id: s.entryId, businessId } }); if (!e) throw new ConflictException("Withholding entry unavailable."); const remaining = await this.remaining(tx, businessId, e); if (s.amount.greaterThan(remaining)) throw new ConflictException("Settlement exceeds remaining registered withholding.");
      const period = await this.openPeriod(tx, businessId, s.postingDate); if (period.id !== s.accountingPeriodId) throw new ConflictException("Accounting period changed after settlement preparation.");
      const bank = await tx.financeBankAccount.findFirst({ where: { id: s.bankAccountId, businessId, status: FinanceBankAccountStatus.ACTIVE, financeControlAccountId: s.bankControlAccountId } }); if (!bank) throw new ConflictException("Settlement bank is no longer active.");
      const n = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name), payable = e.direction === FinanceWithholdingTaxDirection.PAYABLE;
      const j = await tx.financeJournal.create({ data: { businessId, accountingPeriodId: period.id, journalNumber: n.journalNumber, sequenceNumber: n.sequenceNumber, type: FinanceJournalType.AUTOMATIC, status: FinanceJournalStatus.POSTED, businessDate: s.postingDate, postingDate: s.postingDate, currency: "NPR", sourceModule: "STATUTORY_TAX", sourceDocumentType: FINANCE_WITHHOLDING_TAX_SOURCE_TYPES.SETTLEMENT, sourceDocumentId: s.id, sourceDocumentNumber: s.settlementNumber, postingRuleKey: FINANCE_WITHHOLDING_TAX_RULES.SETTLEMENT, postingRuleVersion: 1, description: `Withholding tax settlement ${s.settlementNumber}`, totalDebit: s.amount, totalCredit: s.amount, postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName, createdById: s.createdById, createdByName: s.createdByName } });
      await tx.financeJournalLine.create({ data: { journalId: j.id, lineNumber: 1, accountId: payable ? e.withholdingAccountId : s.bankControlAccountId, description: payable ? `Settle ${e.taxCode} payable` : `Receive ${e.taxCode} withholding`, debitAmount: s.amount, creditAmount: this.zero(), counterpartyName: e.counterpartyName, taxCode: e.taxCode, taxRate: e.ratePercent, taxAmount: s.amount, metadata: { authority: "C-W4E", statutoryScope: "WITHHOLDING_TDS_ONLY", entryId: e.id } as Prisma.InputJsonValue } });
      await tx.financeJournalLine.create({ data: { journalId: j.id, lineNumber: 2, accountId: payable ? s.bankControlAccountId : e.withholdingAccountId, description: payable ? `Bank payment ${s.bankCodeSnapshot}` : `Clear ${e.taxCode} receivable`, debitAmount: this.zero(), creditAmount: s.amount, counterpartyName: e.counterpartyName, taxCode: e.taxCode, taxRate: e.ratePercent, taxAmount: s.amount, metadata: { authority: "C-W4E", statutoryScope: "WITHHOLDING_TDS_ONLY", entryId: e.id } as Prisma.InputJsonValue } });
      await tx.financeWithholdingTaxSettlement.update({ where: { id }, data: { status: FinanceWithholdingTaxSettlementStatus.POSTED, postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName, postedJournalId: j.id, postedJournalNumber: j.journalNumber, version: { increment: 1 } } });
      if (remaining.minus(s.amount).toDecimalPlaces(2).equals(0)) await tx.financeWithholdingTaxEntry.update({ where: { id: e.id }, data: { status: FinanceWithholdingTaxEntryStatus.SETTLED, version: { increment: 1 } } });
      await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_SETTLEMENT", id, FINANCE_WITHHOLDING_TAX_ACTIONS.SETTLEMENT_POSTED, { ...actor, reason }, { journalNumber: j.journalNumber, accounting: payable ? "DR_WITHHOLDING_PAYABLE_CR_BANK" : "DR_BANK_CR_WITHHOLDING_RECEIVABLE" }); return tx.financeWithholdingTaxSettlement.findUniqueOrThrow({ where: { id } });
    }, this.serializable());
  }

  async reverseSettlement(businessId: string, id: string, input: FinanceWithholdingSettlementActionInput, actor: FinanceWithholdingActor = {}) {
    const v = this.ver(input.expectedVersion), reason = this.reason(input.reason ?? actor.reason, "Reversal reason"), postingDate = this.date(input.postingDate, "postingDate");
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.financeWithholdingTaxSettlement.findFirst({ where: { id, businessId } }); if (!s) throw new NotFoundException("Withholding settlement not found."); if (s.status === FinanceWithholdingTaxSettlementStatus.REVERSED) return s; if (s.status !== FinanceWithholdingTaxSettlementStatus.POSTED || !s.postedJournalId || s.version !== v) throw new ConflictException("Only the current POSTED settlement can be reversed.");
      const original = await tx.financeJournal.findFirst({ where: { id: s.postedJournalId, businessId, status: FinanceJournalStatus.POSTED }, include: { lines: { orderBy: { lineNumber: "asc" }, include: { dimensions: true } }, reversalJournal: true } }); if (!original || original.reversalJournal) throw new ConflictException("Original settlement journal is unavailable or already reversed.");
      const period = await this.openPeriod(tx, businessId, postingDate), n = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
      const rev = await tx.financeJournal.create({ data: { businessId, accountingPeriodId: period.id, journalNumber: n.journalNumber, sequenceNumber: n.sequenceNumber, type: FinanceJournalType.REVERSAL, status: FinanceJournalStatus.POSTED, businessDate: postingDate, postingDate, currency: original.currency, sourceModule: "STATUTORY_TAX", sourceDocumentType: FINANCE_WITHHOLDING_TAX_SOURCE_TYPES.REVERSAL, sourceDocumentId: s.id, sourceDocumentNumber: s.settlementNumber, postingRuleKey: FINANCE_WITHHOLDING_TAX_RULES.REVERSAL, postingRuleVersion: 1, description: `Reversal of ${original.journalNumber}: ${reason}`, totalDebit: original.totalCredit, totalCredit: original.totalDebit, postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName, reversalOfJournalId: original.id, createdById: actor.actorUserId, createdByName: actor.actorName } });
      for (const l of original.lines) { const nl = await tx.financeJournalLine.create({ data: { journalId: rev.id, lineNumber: l.lineNumber, accountId: l.accountId, description: `Reversal: ${l.description}`, debitAmount: l.creditAmount, creditAmount: l.debitAmount, counterpartyKind: l.counterpartyKind, counterpartyId: l.counterpartyId, counterpartyName: l.counterpartyName, sourceLineRef: l.sourceLineRef, taxCode: l.taxCode, taxRate: l.taxRate, taxAmount: l.taxAmount ? l.taxAmount.negated() : null, metadata: l.metadata as Prisma.InputJsonValue } }); for (const d of l.dimensions) await tx.financeJournalLineDimension.create({ data: { journalLineId: nl.id, dimensionId: d.dimensionId, dimensionType: d.dimensionType } }); }
      await tx.financeJournal.update({ where: { id: original.id }, data: { status: FinanceJournalStatus.REVERSED, reversedAt: new Date(), reversedById: actor.actorUserId, reversedByName: actor.actorName, reversalReason: reason, version: { increment: 1 } } });
      await tx.financeWithholdingTaxSettlement.update({ where: { id }, data: { status: FinanceWithholdingTaxSettlementStatus.REVERSED, reversedAt: new Date(), reversedById: actor.actorUserId, reversedByName: actor.actorName, reversalReason: reason, reversalJournalId: rev.id, reversalJournalNumber: rev.journalNumber, version: { increment: 1 } } });
      const e = await tx.financeWithholdingTaxEntry.findUnique({ where: { id: s.entryId } }); if (e?.status === FinanceWithholdingTaxEntryStatus.SETTLED) await tx.financeWithholdingTaxEntry.update({ where: { id: e.id }, data: { status: FinanceWithholdingTaxEntryStatus.ACTIVE, version: { increment: 1 } } });
      await this.audit(tx, businessId, "FINANCE_WITHHOLDING_TAX_SETTLEMENT", id, FINANCE_WITHHOLDING_TAX_ACTIONS.SETTLEMENT_REVERSED, { ...actor, reason }, { reversalJournalNumber: rev.journalNumber }); return tx.financeWithholdingTaxSettlement.findUniqueOrThrow({ where: { id } });
    }, this.serializable());
  }

  async periodCloseReadiness(tx: Prisma.TransactionClient, businessId: string, accountingPeriodId: string) {
    const period = await tx.financeAccountingPeriod.findFirst({ where: { id: accountingPeriodId, businessId } }); if (!period) throw new NotFoundException("Finance accounting period not found.");
    const profile = await tx.financeWithholdingTaxProfile.findUnique({ where: { businessId } }); if (!profile?.isActive) return this.ready(false, 0, 0, 0);
    const draftEntryCount = await tx.financeWithholdingTaxEntry.count({ where: { businessId, status: FinanceWithholdingTaxEntryStatus.DRAFT, sourcePostingDate: { gte: period.startsAt, lte: period.endsAt } } });
    const pendingSettlementCount = await tx.financeWithholdingTaxSettlement.count({ where: { businessId, status: { in: [FinanceWithholdingTaxSettlementStatus.DRAFT, FinanceWithholdingTaxSettlementStatus.APPROVED] }, postingDate: { gte: period.startsAt, lte: period.endsAt } } });
    const accountIds = [profile.payableAccountId, profile.receivableAccountId].filter((x): x is string => Boolean(x)); let unregistered = 0;
    if (accountIds.length) { const tagged = await tx.financeJournalLine.findMany({ where: { accountId: { in: accountIds }, taxCode: { not: null }, journal: { businessId, status: FinanceJournalStatus.POSTED, postingDate: { gte: period.startsAt, lte: period.endsAt } } }, select: { id: true, taxCode: true } }); const ids = tagged.filter((l) => /^(TDS|WHT)/i.test(String(l.taxCode ?? ""))).map((l) => l.id); if (ids.length) { const regs = await tx.financeWithholdingTaxEntry.findMany({ where: { businessId, sourceJournalLineId: { in: ids }, status: { not: FinanceWithholdingTaxEntryStatus.CANCELLED } }, select: { sourceJournalLineId: true } }); const set = new Set(regs.map((x) => x.sourceJournalLineId)); unregistered = ids.filter((id) => !set.has(id)).length; } }
    return this.ready(true, unregistered, draftEntryCount, pendingSettlementCount);
  }

  private ready(configured: boolean, unregisteredSourceLineCount: number, draftEntryCount: number, pendingSettlementCount: number) { const base = { configured, unregisteredSourceLineCount, draftEntryCount, pendingSettlementCount }; return { ...base, fingerprint: createHash("sha256").update(JSON.stringify(base)).digest("hex") }; }
  private async validateSource(tx: Tx, businessId: string, sourceJournalLineId: string, direction: FinanceWithholdingTaxDirection, accountId: string, amount: Prisma.Decimal, excludeId?: string) { const source = await tx.financeJournalLine.findFirst({ where: { id: sourceJournalLineId, accountId, journal: { businessId, status: FinanceJournalStatus.POSTED }, ...(direction === FinanceWithholdingTaxDirection.PAYABLE ? { creditAmount: { gt: 0 } } : { debitAmount: { gt: 0 } }) }, include: { journal: true } }); if (!source) throw new ConflictException("Withholding/TDS registration must link to existing POSTED Finance GL evidence in the configured dedicated withholding account."); const agg = await tx.financeWithholdingTaxEntry.aggregate({ where: { businessId, sourceJournalLineId, status: { not: FinanceWithholdingTaxEntryStatus.CANCELLED }, ...(excludeId ? { id: { not: excludeId } } : {}) }, _sum: { withholdingAmount: true } }); const used = agg._sum.withholdingAmount ?? this.zero(), authority = direction === FinanceWithholdingTaxDirection.PAYABLE ? source.creditAmount : source.debitAmount; if (used.add(amount).greaterThan(authority)) throw new ConflictException("Withholding allocation exceeds linked GL authority."); return source; }
  private async assertDedicated(tx: Tx, businessId: string, accountId: string, cls: FinanceAccountClass) { const a = await tx.financeAccount.findFirst({ where: { id: accountId, businessId, class: cls, status: FinanceAccountStatus.ACTIVE, isPostingAccount: true } }); if (!a) throw new BadRequestException("Withholding account must be an active posting account of the correct class."); const [role, bank] = await Promise.all([tx.financeAccountRoleMap.findFirst({ where: { businessId, accountId, isActive: true } }), tx.financeBankAccount.findFirst({ where: { businessId, financeControlAccountId: accountId, status: FinanceBankAccountStatus.ACTIVE } })]); if (role || bank) throw new BadRequestException("Withholding account must be dedicated. AP/AR/Bank/VAT/Payroll/Inventory/Fixed-Asset and other canonical control accounts are reserved and cannot be reused."); }
  private async needProfile(tx: Tx, businessId: string) { const p = await tx.financeWithholdingTaxProfile.findUnique({ where: { businessId } }); if (!p?.isActive) throw new ConflictException("Configure the Finance withholding/TDS profile first."); return p; }
  private async remaining(tx: Tx, businessId: string, e: { id: string; withholdingAmount: Prisma.Decimal }) { const a = await tx.financeWithholdingTaxSettlement.aggregate({ where: { businessId, entryId: e.id, status: FinanceWithholdingTaxSettlementStatus.POSTED }, _sum: { amount: true } }); return Prisma.Decimal.max(this.zero(), e.withholdingAmount.minus(a._sum.amount ?? this.zero())).toDecimalPlaces(2); }
  private async openPeriod(tx: Tx, businessId: string, postingDate: Date) { const p = await tx.financeAccountingPeriod.findFirst({ where: { businessId, startsAt: { lte: postingDate }, endsAt: { gte: postingDate } }, include: { fiscalYear: { select: { id: true, name: true } } }, orderBy: { startsAt: "desc" } }); if (!p) throw new ConflictException("No Finance accounting period covers the requested posting date."); if (p.status !== FinanceAccountingPeriodStatus.OPEN) throw new ConflictException(`Finance accounting period ${p.periodKey} is ${p.status}. Statutory settlement requires an OPEN period.`); return p; }
  private makerChecker(createdById: string | null, actor: FinanceWithholdingActor) { if (createdById && createdById === actor.actorUserId && String(actor.actorRole ?? "").toUpperCase() !== "OWNER") throw new ConflictException("Maker-checker control requires another authorized user to approve this statutory Finance action."); }
  private async audit(tx: Prisma.TransactionClient, businessId: string, entityType: string, entityId: string, action: string, actor: FinanceWithholdingActor, metadata?: unknown) { await tx.financeAuditEvent.create({ data: { businessId, entityType, entityId, action, actorUserId: actor.actorUserId, actorName: actor.actorName, reason: actor.reason, metadata: metadata == null ? undefined : metadata as Prisma.InputJsonValue } }); }
  private dir(v: unknown) { const x = this.text(v, "direction", 20).toUpperCase(); if (x === FinanceWithholdingTaxDirection.PAYABLE) return FinanceWithholdingTaxDirection.PAYABLE; if (x === FinanceWithholdingTaxDirection.RECEIVABLE) return FinanceWithholdingTaxDirection.RECEIVABLE; throw new BadRequestException("Direction must be PAYABLE or RECEIVABLE."); }
  private ver(v: unknown) { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new BadRequestException("expectedVersion must be a positive integer."); return n; }
  private date(v: unknown, label: string) { const d = new Date(this.text(v, label, 80)); if (Number.isNaN(d.getTime())) throw new BadRequestException(`${label} must be a valid date.`); return d; }
  private dec(v: unknown, label: string) { try { const d = new Prisma.Decimal(String(v ?? "").trim()); if (!d.isFinite()) throw new Error(); return d; } catch { throw new BadRequestException(`${label} must be a valid number.`); } }
  private money(v: unknown, label: string) { return this.dec(v, label).toDecimalPlaces(2); }
  private text(v: unknown, label: string, max: number) { const x = String(v ?? "").trim(); if (!x) throw new BadRequestException(`${label} is required.`); if (x.length > max) throw new BadRequestException(`${label} is too long.`); return x; }
  private opt(v: unknown, max: number) { const x = String(v ?? "").trim(); return x ? x.slice(0, max) : undefined; }
  private optId(v: unknown) { const x = String(v ?? "").trim(); return x || null; }
  private reason(v: unknown, label: string) { const x = this.text(v, label, 1000); if (x.length < 3) throw new BadRequestException(`${label} must contain at least 3 characters.`); return x; }
  private zero() { return new Prisma.Decimal(0); }
  private serializable() { return { maxWait: 10000, timeout: 60000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const; }
}
