import {
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceCashFlowClass,
  FinanceDimensionStatus,
  FinanceDimensionType,
  FinanceNormalBalance,
} from "@prisma/client";
import { FinanceAccountRoleKey } from "../constants/finance-foundation.constants";

export interface FinanceMasterDataActorContext {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
}

export interface CreateFinanceAccountInput {
  code: string;
  name: string;
  accountClass: FinanceAccountClass;
  normalBalance: FinanceNormalBalance;
  cashFlowClass?: FinanceCashFlowClass;
  parentId?: string;
  isPostingAccount?: boolean;
  allowManualPosting?: boolean;
  description?: string;
}

export interface UpdateFinanceAccountInput {
  expectedVersion: number;
  code?: string;
  name?: string;
  accountClass?: FinanceAccountClass;
  normalBalance?: FinanceNormalBalance;
  cashFlowClass?: FinanceCashFlowClass | null;
  parentId?: string | null;
  isPostingAccount?: boolean;
  allowManualPosting?: boolean;
  description?: string | null;
}

export interface FinanceAccountQuery {
  accountClass?: FinanceAccountClass;
  status?: FinanceAccountStatus;
  parentId?: string | null;
  search?: string;
}

export interface AssignFinanceAccountRoleInput {
  roleKey: FinanceAccountRoleKey;
  accountId: string;
  expectedVersion?: number;
  description?: string;
}

export interface CreateFinanceDimensionInput {
  type: FinanceDimensionType;
  code: string;
  name: string;
  sourceEntityId?: string;
  parentId?: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateFinanceDimensionInput {
  expectedVersion: number;
  code?: string;
  name?: string;
  sourceEntityId?: string | null;
  parentId?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface FinanceDimensionQuery {
  type?: FinanceDimensionType;
  status?: FinanceDimensionStatus;
  parentId?: string | null;
  search?: string;
}

export interface HospitalityTemplateProvisionResult {
  businessId: string;
  accountCount: number;
  roleMappingCount: number;
  roleKeys: FinanceAccountRoleKey[];
}
