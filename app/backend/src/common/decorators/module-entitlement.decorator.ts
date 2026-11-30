import { SetMetadata } from "@nestjs/common";
import { PlatformModuleKey } from "@prisma/client";

export const MODULE_ENTITLEMENT_KEY = "softzeno:module-entitlement";

export const ModuleEntitlement = (moduleKey: PlatformModuleKey) =>
  SetMetadata(MODULE_ENTITLEMENT_KEY, moduleKey);
