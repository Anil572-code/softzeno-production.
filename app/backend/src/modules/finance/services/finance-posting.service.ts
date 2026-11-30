import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AccountingEventStatus,
  FinanceAccountStatus,
  FinanceDimensionStatus,
  FinanceJournalStatus,
  FinanceJournalType,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { AccountingEventGateway } from "./accounting-event-gateway.service";
import { AccountingEventIdentityService } from "./accounting-event-identity.service";
import { AccountingEventV1 } from "../contracts/accounting-event-v1.contract";
import { FINANCE_ACCOUNT_ROLES, FinanceAccountRoleKey } from "../constants/finance-foundation.constants";
import { FINANCE_JOURNAL_ACTIONS } from "../constants/finance-journal.constants";
import {
  FinanceJournalActorContext,
  FinanceJournalPostingResult,
  FinancePostingPlan,
} from "../contracts/finance-journal.contract";
import { FinanceJournalSequenceService } from "./finance-journal-sequence.service";
import { FinancePostingRuleRegistryService } from "./finance-posting-rule-registry.service";

@Injectable()
export class FinancePostingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: FinancePostingRuleRegistryService,
    private readonly sequence: FinanceJournalSequenceService,
  ) {}

  /**
   * Canonical automatic-posting boundary. It accepts an already-ingested
   * AccountingEvent record id, never caller-supplied debit/credit rows.
   */
  async postAccountingEvent(
    businessId: string,
    accountingEventRecordId: string,
    actor: FinanceJournalActorContext = {},
  ): Promise<FinanceJournalPostingResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
      const event = await tx.accountingEvent.findFirst({
        where: { id: accountingEventRecordId, businessId },
        include: {
          journal: true,
          reversesEvent: { include: { journal: { include: { lines: { include: { dimensions: true }, orderBy: { lineNumber: "asc" } } } } } },
          correctsEvent: { include: { journal: true } },
        },
      });
      if (!event) throw new NotFoundException("Accounting event not found.");
      if (event.journal) {
        if (event.status !== AccountingEventStatus.POSTED && event.status !== AccountingEventStatus.REVERSED) {
          throw new ConflictException("Accounting event already has a journal but its lifecycle status is inconsistent.");
        }
        return {
          journalId: event.journal.id,
          journalNumber: event.journal.journalNumber,
          status: event.journal.status,
          accountingEventId: event.id,
          idempotentReplay: true,
        };
      }
      if (event.status !== AccountingEventStatus.RECEIVED) {
        throw new ConflictException(`Only RECEIVED accounting events can be posted (current: ${event.status}).`);
      }
      if (event.correctsEvent && event.correctsEvent.status !== AccountingEventStatus.REVERSED) {
        throw new ConflictException("A correction event can post only after the corrected accounting event has been reversed.");
      }

      try {
        if (event.reversesEventId) {
          return await this.postEventReversal(tx, event, actor);
        }
        const plan = this.rules.resolve(event);
        return await this.postPlan(tx, event, plan, actor);
      } catch (error) {
        // Transaction will roll back, including any partial journal work. The
        // failed lifecycle is recorded separately after rollback by caller via
        // postAccountingEventWithFailureCapture.
        throw error;
      }
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const replay = await this.prisma.accountingEvent.findFirst({
          where: { id: accountingEventRecordId, businessId },
          include: { journal: true },
        });
        if (replay?.journal && (replay.status === AccountingEventStatus.POSTED || replay.status === AccountingEventStatus.REVERSED)) {
          return {
            journalId: replay.journal.id,
            journalNumber: replay.journal.journalNumber,
            status: replay.journal.status,
            accountingEventId: replay.id,
            idempotentReplay: true,
          };
        }
      }
      throw error;
    }
  }

  async postAccountingEventWithFailureCapture(
    businessId: string,
    accountingEventRecordId: string,
    actor: FinanceJournalActorContext = {},
  ): Promise<FinanceJournalPostingResult> {
    try {
      return await this.postAccountingEvent(businessId, accountingEventRecordId, actor);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown Finance posting failure.";
      await this.prisma.$transaction(async (tx) => {
        const event = await tx.accountingEvent.findFirst({ where: { id: accountingEventRecordId, businessId }, select: { id: true, status: true } });
        if (event?.status === AccountingEventStatus.RECEIVED) {
          await tx.accountingEvent.update({
            where: { id: event.id },
            data: { status: AccountingEventStatus.FAILED, failureCode: "FINANCE_POSTING_FAILED", failureMessage: message.slice(0, 2000) },
          });
          await tx.financeAuditEvent.create({
            data: {
              businessId,
              entityType: "ACCOUNTING_EVENT",
              entityId: event.id,
              action: FINANCE_JOURNAL_ACTIONS.EVENT_POSTING_FAILED,
              actorUserId: actor.actorUserId,
              actorName: actor.actorName,
              reason: actor.reason,
              metadata: { failureCode: "FINANCE_POSTING_FAILED", failureMessage: message.slice(0, 2000) },
            },
          });
        }
      });
      throw error;
    }
  }

  /** Transaction-only posting contract. Inventory submits a persisted source document,
   * not accounting instructions. Only one original COGS component and two journal
   * lines are supported; current mappings and dimensions must still match history. */
  async postSalesReturnRestorationTx(tx: Prisma.TransactionClient, gateway: AccountingEventGateway, businessId: string, outletId: string, documentId: string, originalDocumentId: string, actor: FinanceJournalActorContext) {
    const fail = (message: string): never => { throw new ConflictException(message); };
    const d = await tx.inventoryStockDocument.findFirst({ where: { id: documentId, businessId, outletId, status: 'POSTED', documentType: 'RECEIPT', referenceType: 'GOVERNED_SALES_RETURN_RESTORATION' }, include: { lines: { include: { postedMovements: true } } } });
    const orig = await tx.inventoryStockDocument.findFirst({ where: { id: originalDocumentId, businessId, status: 'POSTED', documentType: 'CONSUMPTION', referenceType: 'FINAL_TAX_INVOICE', reversalDocument: null }, include: { lines: { include: { postedMovements: true } }, financeHandoff: true } });
    if (!d || !orig || d.lines.length !== 1 || orig.lines.length !== 1 || !d.referenceId || !orig.financeHandoff?.acceptedAccountingEventId || orig.financeHandoff.status !== 'POSTED') return fail('Original single-line posted consumption and receiving evidence required.');
    const activation = await tx.financeAuditEvent.findFirst({where:{businessId,entityType:'FINANCE_PRODUCTION',action:'FINANCE_PRODUCTION_ACTIVATED'},select:{id:true}});
    if(!activation) return fail('Canonical Finance production authority is not active.');
    const line = d.lines[0], old = orig.lines[0];
    const originalLocation=old.sourceLocationId?await tx.inventoryLocation.findFirst({where:{id:old.sourceLocationId,businessId,outletId},select:{id:true}}):null;
    if(!originalLocation || (orig.outletId!==null && orig.outletId!==outletId)) return fail('Original Finance inventory outlet is not established.');
    const amount = line.totalCost, originalAmount = old.totalCost;
    const movement=line.postedMovements[0];
    if(!movement || movement.businessId!==businessId || movement.itemId!==line.itemId || movement.locationId!==line.destinationLocationId || movement.referenceType!=='GOVERNED_SALES_RETURN_RESTORATION' || movement.referenceId!==d.referenceId || movement.movementKind!=='RECEIPT' || !movement.quantity.eq(line.stockQuantity) || !movement.totalCost.eq(amount))return fail('Canonical physical receipt movement is inconsistent.');
    if (line.postedMovements.length !== 1 || old.postedMovements.length !== 1 || line.itemId !== old.itemId || line.destinationLocationId !== old.sourceLocationId || line.stockUnitId !== old.stockUnitId || !line.stockQuantity.gt(0) || line.stockQuantity.gt(old.stockQuantity) || !line.unitCost.eq(old.unitCost) || !amount.gt(0) || !amount.eq(amount.toDecimalPlaces(2)) || !originalAmount.eq(originalAmount.toDecimalPlaces(2)) || !amount.eq(line.stockQuantity.mul(line.unitCost)) || !originalAmount.eq(old.stockQuantity.mul(old.unitCost))) return fail('Historical quantity/cost cannot be posted exactly in NPR paisa.');
    const eventRecordId = orig.financeHandoff.acceptedAccountingEventId;
    await tx.$queryRaw`SELECT id FROM "AccountingEvent" WHERE id=${eventRecordId} AND "businessId"=${businessId} FOR UPDATE`;
    const original = await tx.accountingEvent.findFirst({ where: { id: eventRecordId, businessId, sourceModule: 'INVENTORY', sourceDocumentType: 'INVENTORYSTOCKDOCUMENT', sourceDocumentId: orig.id, eventType: 'INVENTORY_CONSUMPTION', status: 'POSTED', currency: 'NPR', OR:[{outletId},{outletId:null}], reversalEvent: null, reversesEventId: null }, include: { journal: { include: { lines: { include: { account: true, dimensions: true } }, reversalJournal: true } } } });
    if (!original?.journal || original.journal.id !== orig.financeHandoff.postedJournalId || original.eventId !== orig.financeHandoff.eventId || original.journal.businessId!==businessId || original.journal.currency!=='NPR' || original.journal.status !== 'POSTED' || original.journal.reversalOfJournalId || original.journal.reversalJournal || original.journal.postingRuleKey !== 'INVENTORY_CONSUMPTION@1' || original.journal.lines.length !== 2 || !original.grossAmount.eq(originalAmount) || !original.journal.totalDebit.eq(originalAmount) || !original.journal.totalCredit.eq(originalAmount)) return fail('Original canonical Finance posting is not eligible.');
    const components = original.components;
    const roles: Record<string, FinanceAccountRoleKey> = { INVENTORY_COGS_FOOD: FINANCE_ACCOUNT_ROLES.FOOD_COGS, INVENTORY_COGS_BEVERAGE: FINANCE_ACCOUNT_ROLES.BEVERAGE_COGS, INVENTORY_COGS_OTHER: FINANCE_ACCOUNT_ROLES.OTHER_COGS };
    if (!Array.isArray(components) || components.length !== 1) return fail('Mixed historical COGS classes require review.');
    const component = components[0] as {code?: string; amount?: string}; const role = roles[component.code || ''];
    if (!role || typeof component.amount !== 'string' || !new Prisma.Decimal(component.amount).eq(originalAmount)) return fail('Original COGS component is not attributable.');
    const debit = original.journal.lines.find(l => l.debitAmount.eq(originalAmount) && l.creditAmount.eq(0));
    const credit = original.journal.lines.find(l => l.creditAmount.eq(originalAmount) && l.debitAmount.eq(0));
    await tx.$queryRaw`SELECT id FROM "FinanceAccountRoleMap" WHERE "businessId"=${businessId} AND "roleKey" IN (${role}, ${FINANCE_ACCOUNT_ROLES.INVENTORY}) FOR SHARE`;
    const mapping = await this.resolveAccounts(tx,businessId,[role,FINANCE_ACCOUNT_ROLES.INVENTORY]);
    if (!debit || !credit || debit.accountId === credit.accountId || debit.account.businessId !== businessId || credit.account.businessId !== businessId || debit.account.class !== 'EXPENSE' || credit.account.class !== 'ASSET' || mapping.get(role)?.id !== debit.accountId || mapping.get(FINANCE_ACCOUNT_ROLES.INVENTORY)?.id !== credit.accountId) return fail('Historical Finance role mapping changed or is invalid.');
    const dimensions = await this.resolveEventDimensions(tx,original); const signature = (rows: Array<{dimensionId:string; dimensionType:string}>) => rows.map(r=>r.dimensionType+':'+r.dimensionId).sort().join('|');
    const expected = signature(dimensions.map(r=>({dimensionId:r.id,dimensionType:r.type})));
    if (signature(debit.dimensions)!==expected || signature(credit.dimensions)!==expected) return fail('Historical Finance dimensions changed.');
    // Original document id is a non-GL provenance fact. Multiple partial returns are
    // independently posted, never represented as a full reversal relationship.
    const past = await tx.accountingEvent.findMany({ where: { businessId, eventType: 'INVENTORY_SALES_RETURN_RESTORATION', metadataSnapshot: {path:['originalDocumentId'], equals: originalDocumentId} }, take: 2001 });
    if (past.length > 2000 || past.some(e=>e.status!=='POSTED') || past.reduce((n,e)=>n.plus(e.grossAmount),amount).gt(originalAmount)) return fail('Historical Finance return allowance exceeded or requires review.');
    const date = new Date(Date.now()+345*60000).toISOString().slice(0,10);
    const postingDate = new Date(date+'T00:00:00.000Z');
    await tx.$queryRaw`SELECT id FROM "FinanceAccountingPeriod" WHERE "businessId"=${businessId} AND "startsAt"<=${postingDate} AND "endsAt">=${postingDate} FOR SHARE`;
    const source: AccountingEventV1['source']={module:'INVENTORY',documentType:'INVENTORYSTOCKDOCUMENT',documentId:d.id,documentNumber:d.documentNo,sourceRevision:1};
    const event: AccountingEventV1={schemaVersion:'1.0',eventId:'SRREST:'+d.id,businessId,idempotencyKey:new AccountingEventIdentityService().buildIdempotencyKey({businessId,eventType:'INVENTORY_SALES_RETURN_RESTORATION',source}),eventType:'INVENTORY_SALES_RETURN_RESTORATION',source,dates:{businessDate:date,postingDate:date,occurredAt:new Date().toISOString()},currency:'NPR',dimensions:{outletId:original.outletId??undefined,propertyRef:original.propertyRef??undefined,departmentRef:original.departmentRef??undefined,costCenterRef:original.costCenterRef??undefined,revenueCenterRef:original.revenueCenterRef??undefined},totals:{grossAmount:amount.toFixed(2)},components:[{code:'HISTORICAL_RETURN_COST',amount:amount.toFixed(2)}],metadataSnapshot:{originalDocumentId,physicalReceivingOutletId:outletId,originalEventIdentity:original.eventId,originalJournalReference:original.journal.id,dispositionEventId:d.referenceId}};
    await gateway.acceptInTransaction(tx,event,actor);
    const accepted=await tx.accountingEvent.findUnique({where:{businessId_eventId:{businessId,eventId:event.eventId}}});
    if(!accepted || accepted.status!=='RECEIVED')return fail('New Finance event was not accepted.');
    const result=await this.postPlan(tx,accepted,{postingRuleKey:'INVENTORY_SALES_RETURN_RESTORATION@1',postingRuleVersion:1,description:'Historical sealed merchandise return '+d.documentNo,lines:[{accountRoleKey:FINANCE_ACCOUNT_ROLES.INVENTORY,side:'DEBIT',amount:amount.toFixed(2),description:'Return of sellable inventory'},{accountRoleKey:role,side:'CREDIT',amount:amount.toFixed(2),description:'Historical cost of sales reduction'}]},actor);
    const j=await tx.financeJournal.findUnique({where:{id:result.journalId},include:{lines:{include:{dimensions:true}}}});
    if(!j || j.lines.length!==2 || !j.lines.some(l=>l.accountId===credit.accountId&&l.debitAmount.eq(amount)&&l.creditAmount.eq(0)&&signature(l.dimensions)===expected) || !j.lines.some(l=>l.accountId===debit.accountId&&l.creditAmount.eq(amount)&&l.debitAmount.eq(0)&&signature(l.dimensions)===expected))return fail('Posted return does not match historical Finance authority.');
    await tx.inventoryFinanceHandoff.create({data:{businessId,inventoryStockDocumentId:d.id,eventType:event.eventType,eventId:event.eventId,idempotencyKey:event.idempotencyKey,acceptedAccountingEventId:accepted.id,postedJournalId:result.journalId,status:'POSTED'}});
    return {journalId:result.journalId,accountingEventId:accepted.id};
  }

  private async postPlan(
    tx: Prisma.TransactionClient,
    event: any,
    plan: FinancePostingPlan,
    actor: FinanceJournalActorContext,
  ): Promise<FinanceJournalPostingResult> {
    const period = await this.resolveOpenPeriod(tx, event.businessId, event.postingDate);
    const roleKeys = [...new Set(plan.lines.map((line) => line.accountRoleKey))];
    const roleMap = await this.resolveAccounts(tx, event.businessId, roleKeys);
    const dimensions = await this.resolveEventDimensions(tx, event);

    let totalDebit = new Prisma.Decimal(0);
    let totalCredit = new Prisma.Decimal(0);
    const prepared = plan.lines.map((line, index) => {
      const amount = this.money(line.amount, `posting rule line ${index + 1}`);
      if (!amount.greaterThan(0)) throw new BadRequestException(`Posting rule line ${index + 1} amount must be positive.`);
      const account = roleMap.get(line.accountRoleKey);
      if (!account) throw new ConflictException(`Finance account role ${line.accountRoleKey} is not mapped.`);
      const debit = line.side === "DEBIT" ? amount : new Prisma.Decimal(0);
      const credit = line.side === "CREDIT" ? amount : new Prisma.Decimal(0);
      totalDebit = totalDebit.add(debit);
      totalCredit = totalCredit.add(credit);
      return { line, accountId: account.id, debit, credit, lineNumber: index + 1 };
    });
    if (!totalDebit.equals(totalCredit) || !totalDebit.greaterThan(0)) {
      throw new ConflictException(`Finance posting rule ${plan.postingRuleKey} produced an unbalanced journal.`);
    }

    const number = await this.sequence.next(tx, event.businessId, period.fiscalYearId, period.fiscalYear.name);
    const journal = await tx.financeJournal.create({
      data: {
        businessId: event.businessId,
        accountingPeriodId: period.id,
        accountingEventId: event.id,
        journalNumber: number.journalNumber,
        sequenceNumber: number.sequenceNumber,
        type: event.correctsEventId ? FinanceJournalType.CORRECTION : FinanceJournalType.AUTOMATIC,
        status: FinanceJournalStatus.POSTED,
        businessDate: event.businessDate,
        postingDate: event.postingDate,
        currency: event.currency,
        sourceModule: event.sourceModule,
        sourceDocumentType: event.sourceDocumentType,
        sourceDocumentId: event.sourceDocumentId,
        sourceDocumentNumber: event.sourceDocumentNumber,
        postingRuleKey: plan.postingRuleKey,
        postingRuleVersion: plan.postingRuleVersion,
        description: plan.description,
        totalDebit,
        totalCredit,
        postedAt: new Date(),
        postedById: actor.actorUserId,
        postedByName: actor.actorName,
        createdById: actor.actorUserId,
        createdByName: actor.actorName,
      },
    });

    for (const preparedLine of prepared) {
      const line = await tx.financeJournalLine.create({
        data: {
          journalId: journal.id,
          lineNumber: preparedLine.lineNumber,
          accountId: preparedLine.accountId,
          description: preparedLine.line.description.slice(0, 500),
          debitAmount: preparedLine.debit,
          creditAmount: preparedLine.credit,
          counterpartyKind: preparedLine.line.counterpartyKind ?? event.counterpartyKind,
          counterpartyId: preparedLine.line.counterpartyId ?? event.counterpartyEntityId,
          counterpartyName: preparedLine.line.counterpartyName ?? event.counterpartyName,
          sourceLineRef: preparedLine.line.sourceLineRef,
          taxCode: preparedLine.line.taxCode,
          taxRate: preparedLine.line.taxRate ? this.money(preparedLine.line.taxRate, "taxRate") : null,
          taxAmount: preparedLine.line.taxAmount ? this.money(preparedLine.line.taxAmount, "taxAmount") : null,
          metadata: preparedLine.line.metadata as Prisma.InputJsonObject | undefined,
        },
      });
      for (const dimension of dimensions) {
        await tx.financeJournalLineDimension.create({
          data: { journalLineId: line.id, dimensionId: dimension.id, dimensionType: dimension.type },
        });
      }
    }

    const eventUpdated = await tx.accountingEvent.updateMany({
      where: { id: event.id, businessId: event.businessId, status: AccountingEventStatus.RECEIVED },
      data: { status: AccountingEventStatus.POSTED, postedAt: new Date(), failureCode: null, failureMessage: null },
    });
    if (eventUpdated.count !== 1) throw new ConflictException("Accounting event changed concurrently during posting.");
    await this.audit(tx, event.businessId, journal.id, FINANCE_JOURNAL_ACTIONS.AUTOMATIC_POSTED, actor, {
      accountingEventId: event.id,
      eventId: event.eventId,
      postingRuleKey: plan.postingRuleKey,
      postingRuleVersion: plan.postingRuleVersion,
      journalNumber: journal.journalNumber,
      totalDebit: totalDebit.toString(),
      totalCredit: totalCredit.toString(),
    });
    return { journalId: journal.id, journalNumber: journal.journalNumber, status: journal.status, accountingEventId: event.id, idempotentReplay: false };
  }

  private async postEventReversal(tx: Prisma.TransactionClient, event: any, actor: FinanceJournalActorContext): Promise<FinanceJournalPostingResult> {
    const targetEvent = event.reversesEvent;
    const original = targetEvent?.journal;
    if (targetEvent?.eventType === 'INVENTORY_SALES_RETURN_RESTORATION') throw new ConflictException('Physical-return Finance posting must be corrected through governed Inventory reconciliation.');
    if (targetEvent?.eventType === 'INVENTORY_CONSUMPTION' && targetEvent?.sourceModule === 'INVENTORY') {
      const doc=await tx.inventoryStockDocument.findFirst({where:{id:targetEvent.sourceDocumentId,businessId:event.businessId,referenceType:'FINAL_TAX_INVOICE'},select:{id:true}});
      if(doc) throw new ConflictException('Fiscal consumption Finance posting requires governed Inventory reconciliation.');
    }
    if (!targetEvent || !original) throw new ConflictException("Reversal accounting event target has no posted Finance journal.");
    if (targetEvent.status !== AccountingEventStatus.POSTED || original.status !== FinanceJournalStatus.POSTED) {
      throw new ConflictException("Only a POSTED accounting event/journal can be reversed.");
    }
    const period = await this.resolveOpenPeriod(tx, event.businessId, event.postingDate);
    const number = await this.sequence.next(tx, event.businessId, period.fiscalYearId, period.fiscalYear.name);
    const reversal = await tx.financeJournal.create({
      data: {
        businessId: event.businessId,
        accountingPeriodId: period.id,
        accountingEventId: event.id,
        journalNumber: number.journalNumber,
        sequenceNumber: number.sequenceNumber,
        type: FinanceJournalType.REVERSAL,
        status: FinanceJournalStatus.POSTED,
        businessDate: event.businessDate,
        postingDate: event.postingDate,
        currency: original.currency,
        sourceModule: event.sourceModule,
        sourceDocumentType: event.sourceDocumentType,
        sourceDocumentId: event.sourceDocumentId,
        sourceDocumentNumber: event.sourceDocumentNumber,
        postingRuleKey: `${original.postingRuleKey ?? "EVENT"}:REVERSAL`,
        postingRuleVersion: original.postingRuleVersion ?? 1,
        description: `Reversal of ${original.journalNumber}`,
        totalDebit: original.totalCredit,
        totalCredit: original.totalDebit,
        postedAt: new Date(),
        postedById: actor.actorUserId,
        postedByName: actor.actorName,
        reversalOfJournalId: original.id,
        createdById: actor.actorUserId,
        createdByName: actor.actorName,
      },
    });
    for (const originalLine of original.lines) {
      const line = await tx.financeJournalLine.create({
        data: {
          journalId: reversal.id,
          lineNumber: originalLine.lineNumber,
          accountId: originalLine.accountId,
          description: `Reversal: ${originalLine.description}`,
          debitAmount: originalLine.creditAmount,
          creditAmount: originalLine.debitAmount,
          counterpartyKind: originalLine.counterpartyKind,
          counterpartyId: originalLine.counterpartyId,
          counterpartyName: originalLine.counterpartyName,
          sourceLineRef: originalLine.sourceLineRef,
          taxCode: originalLine.taxCode,
          taxRate: originalLine.taxRate,
          taxAmount: originalLine.taxAmount ? originalLine.taxAmount.negated() : null,
          metadata: originalLine.metadata as Prisma.InputJsonValue,
        },
      });
      for (const binding of originalLine.dimensions) {
        await tx.financeJournalLineDimension.create({
          data: { journalLineId: line.id, dimensionId: binding.dimensionId, dimensionType: binding.dimensionType },
        });
      }
    }
    await tx.financeJournal.update({
      where: { id: original.id },
      data: {
        status: FinanceJournalStatus.REVERSED,
        reversedAt: new Date(),
        reversedById: actor.actorUserId,
        reversedByName: actor.actorName,
        reversalReason: actor.reason ?? `Accounting event ${event.eventId} reversal`,
        version: { increment: 1 },
      },
    });
    await tx.accountingEvent.update({
      where: { id: targetEvent.id },
      data: { status: AccountingEventStatus.REVERSED, reversedAt: new Date() },
    });
    await tx.accountingEvent.update({
      where: { id: event.id },
      data: { status: AccountingEventStatus.POSTED, postedAt: new Date(), failureCode: null, failureMessage: null },
    });
    await this.audit(tx, event.businessId, reversal.id, FINANCE_JOURNAL_ACTIONS.AUTOMATIC_POSTED, actor, {
      accountingEventId: event.id,
      reversesAccountingEventId: targetEvent.id,
      reversalOfJournalId: original.id,
      journalNumber: reversal.journalNumber,
    });
    return { journalId: reversal.id, journalNumber: reversal.journalNumber, status: reversal.status, accountingEventId: event.id, idempotentReplay: false };
  }

  private async resolveAccounts(tx: Prisma.TransactionClient, businessId: string, roleKeys: FinanceAccountRoleKey[]) {
    const mappings = await tx.financeAccountRoleMap.findMany({
      where: { businessId, roleKey: { in: roleKeys }, isActive: true },
      include: { account: { select: { id: true, status: true, isPostingAccount: true } } },
    });
    const result = new Map<FinanceAccountRoleKey, { id: string }>();
    for (const mapping of mappings) {
      if (mapping.account.status !== FinanceAccountStatus.ACTIVE || !mapping.account.isPostingAccount) {
        throw new ConflictException(`Finance account role ${mapping.roleKey} is mapped to an inactive/non-posting account.`);
      }
      result.set(mapping.roleKey as FinanceAccountRoleKey, { id: mapping.account.id });
    }
    for (const roleKey of roleKeys) {
      if (!result.has(roleKey)) throw new ConflictException(`Finance account role ${roleKey} is not configured for this business.`);
    }
    return result;
  }

  private async resolveEventDimensions(tx: Prisma.TransactionClient, event: any) {
    const requests = [
      event.outletId ? { type: "OUTLET", ref: event.outletId, sourceOnly: true } : null,
      event.departmentRef ? { type: "DEPARTMENT", ref: event.departmentRef } : null,
      event.costCenterRef ? { type: "COST_CENTER", ref: event.costCenterRef } : null,
      event.revenueCenterRef ? { type: "REVENUE_CENTER", ref: event.revenueCenterRef } : null,
      event.propertyRef ? { type: "PROPERTY", ref: event.propertyRef } : null,
    ].filter(Boolean) as Array<{ type: any; ref: string; sourceOnly?: boolean }>;
    const resolved: Array<{ id: string; type: any }> = [];
    for (const request of requests) {
      const dimension = await tx.financeDimension.findFirst({
        where: {
          businessId: event.businessId,
          type: request.type,
          status: FinanceDimensionStatus.ACTIVE,
          ...(request.sourceOnly
            ? { sourceEntityId: request.ref }
            : { OR: [{ sourceEntityId: request.ref }, { code: request.ref }] }),
        },
        select: { id: true, type: true },
      });
      if (!dimension) throw new ConflictException(`Finance ${request.type} dimension is not configured for event reference ${request.ref}.`);
      resolved.push(dimension);
    }
    return resolved;
  }

  private async resolveOpenPeriod(tx: Prisma.TransactionClient, businessId: string, postingDate: Date) {
    const periods = await tx.financeAccountingPeriod.findMany({
      where: { businessId, startsAt: { lte: postingDate }, endsAt: { gte: postingDate } },
      take: 2,
      include: { fiscalYear: { select: { id: true, name: true } } },
      orderBy: { startsAt: "asc" },
    });
    if (periods.length !== 1) throw new ConflictException(periods.length === 0 ? "No Finance accounting period covers the event posting date." : "Finance accounting period integrity error: event posting date matches multiple periods.");
    if (periods[0].status !== "OPEN") throw new ConflictException(`Finance accounting period ${periods[0].periodKey} is ${periods[0].status}; posting is blocked.`);
    return periods[0];
  }

  private money(value: string | number | Prisma.Decimal, label: string) {
    try { return new Prisma.Decimal(value as any); }
    catch { throw new BadRequestException(`${label} is not a valid decimal amount.`); }
  }

  private async audit(tx: Prisma.TransactionClient, businessId: string, entityId: string, action: string, actor: FinanceJournalActorContext, metadata: Prisma.InputJsonObject) {
    await tx.financeAuditEvent.create({
      data: { businessId, entityType: "FINANCE_JOURNAL", entityId, action, actorUserId: actor.actorUserId, actorName: actor.actorName, reason: actor.reason, metadata },
    });
  }
}
