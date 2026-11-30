-- SoftZeno Lane-B RC-3 R1
-- Post-commit index-name governance recovery.
--
-- RC-3 v1.0.1 migration is already committed and MUST remain immutable.
-- PostgreSQL truncates identifiers longer than 63 bytes. The two original
-- non-unique index identifiers exceeded that limit, so PostgreSQL stored
-- truncated names. Rename them to compact, explicit, stable names.

ALTER INDEX "RecipeCostingManualCostOverride_businessId_inventoryItemId_isAc"
  RENAME TO "RCMCO_business_item_active_idx";

ALTER INDEX "RecipeCostingManualCostOverride_businessId_outletId_isActive_id"
  RENAME TO "RCMCO_business_outlet_active_idx";
