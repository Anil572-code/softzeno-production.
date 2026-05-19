export type UserRole =
  | "SUPER_ADMIN"
  | "SUPPORT_ADMIN"
  | "SALES_ADMIN"
  | "OWNER"
  | "MANAGER"
  | "CASHIER"
  | "WAITER"
  | "KITCHEN"
  | "BAR"
  | "ACCOUNTANT";
export type AuthUser = {
  userId: string;
  email: string;
  role: UserRole;
  businessId: string;
};
export type LoginResponse = {
  accessToken: string;
  user?: AuthUser;
  mustChangePassword?: boolean;
};
export type ApiErrorResponse = {
  message?: string | string[];
  error?: string;
  statusCode?: number;
};
