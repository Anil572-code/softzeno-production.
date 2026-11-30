import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

export type PayOrderPaymentMethodDto =
  | "Cash"
  | "QR"
  | "Card"
  | "DigitalPayment"
  | "BankTransfer"
  | "Cheque"
  | "Credit";

export type PayOrderPaymentChannelDto =
  | "CashDrawer"
  | "CardTerminal"
  | "QR"
  | "Wallet"
  | "MobileBanking"
  | "InternetBanking"
  | "ConnectIPS"
  | "ManualBankTransfer"
  | "Cheque"
  | "OtherElectronic"
  | "Legacy";

export type PayOrderPartDto = {
  method?: PayOrderPaymentMethodDto;
  channel?: PayOrderPaymentChannelDto;
  amount?: number | string;
  referenceNumber?: string;
  provider?: string;
  acceptanceProfileId?: string;
  merchantReference?: string;
  terminalReference?: string;
  bankName?: string;
  bankAccountId?: string;
  chequeDate?: string;
  chequeBranchName?: string;
  // Production credit support
  ledgerAccountId?: string;
  accountId?: string;
  note?: string;
  legacyFinalizedInvoiceCollection?: boolean;
};

export type PayOrderDto = {
  outletId?: string;
  terminalId?: string;
  parts?: PayOrderPartDto[];
  note?: string;
};


/**
 * PAY1-F2 atomic final-settlement request.
 *
 * Payment-part semantics remain governed by PaymentsService and PAY1-D.
 * These decorators keep the new endpoint's top-level fiscal/settlement
 * contract explicit when Nest validation/whitelisting is enabled.
 */
export class FinalizeAndSettleOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(191)
  outletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(191)
  terminalId?: string;

  @IsArray()
  @ArrayMinSize(1)
  parts!: PayOrderPartDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsNumber()
  discountPercent?: number;

  @IsOptional()
  @IsNumber()
  discountAmount?: number;

  @IsOptional()
  @IsIn(["WALK_IN", "INDIVIDUAL", "BUSINESS"])
  customerType?: "WALK_IN" | "INDIVIDUAL" | "BUSINESS";

  @IsOptional()
  @IsString()
  @MaxLength(160)
  customerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  customerPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(220)
  customerAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  customerPanOrVat?: string;
}
