import { IsBoolean } from 'class-validator';

export class UpdateCustomerDocumentPolicyDto {
  @IsBoolean()
  allowCustomerReceipt!: boolean;

  @IsBoolean()
  offerCustomerReceiptWhenFiscalCopyUnavailable!: boolean;

  @IsBoolean()
  allowProvisionalBillBeforeFinalization!: boolean;
}
