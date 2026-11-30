import { BadRequestException, Injectable } from "@nestjs/common";
import {
  ACCOUNTING_EVENT_TYPES,
  AccountingEventTypeDefinition,
  RegisteredAccountingEventType,
} from "../constants/accounting-event-authority.constants";
import { AccountingEventSourceModule } from "../constants/finance-foundation.constants";

@Injectable()
export class AccountingEventRegistryService {
  definition(eventType: string): AccountingEventTypeDefinition {
    const key = eventType.trim().toUpperCase() as RegisteredAccountingEventType;
    const definition = ACCOUNTING_EVENT_TYPES[key];
    if (!definition) {
      throw new BadRequestException(`Unregistered accounting event type: ${eventType}`);
    }
    return definition;
  }

  assertSourceAllowed(eventType: string, sourceModule: AccountingEventSourceModule): void {
    const definition = this.definition(eventType);
    if (!(definition.allowedSourceModules as readonly string[]).includes(sourceModule)) {
      throw new BadRequestException(
        `Accounting event ${eventType} cannot be emitted by ${sourceModule}.`,
      );
    }
  }

  list(): Readonly<typeof ACCOUNTING_EVENT_TYPES> {
    return ACCOUNTING_EVENT_TYPES;
  }
}
