import { SetMetadata } from "@nestjs/common";
export const PERMISSIONS_KEY = "softzeno:permissions";
export const ANY_PERMISSIONS_KEY = "softzeno:any-permissions";
export const Permissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
export const AnyPermissions = (...permissions: string[]) =>
  SetMetadata(ANY_PERMISSIONS_KEY, permissions);
