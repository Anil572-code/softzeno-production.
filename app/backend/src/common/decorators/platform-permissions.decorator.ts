import { SetMetadata } from "@nestjs/common";
import { PlatformPermission } from "../platform-permissions/platform-permission.registry";

export const PLATFORM_PERMISSIONS_KEY = "platform_permissions";

export const PlatformPermissions = (...permissions: PlatformPermission[]) =>
  SetMetadata(PLATFORM_PERMISSIONS_KEY, permissions);
