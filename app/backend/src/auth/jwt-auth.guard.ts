import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";

const PASSWORD_CHANGE_ALLOWED_PATHS = new Set([
  "/auth/me",
  "/auth/change-password",
  "/auth/logout",
]);

function normalizedRequestPath(request: {
  originalUrl?: string;
  url?: string;
}) {
  return String(request.originalUrl || request.url || "").split("?", 1)[0];
}

@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") {
  handleRequest(
    err: unknown,
    user: any,
    info: unknown,
    context: ExecutionContext,
    status?: unknown,
  ) {
    const authenticatedUser = super.handleRequest(
      err,
      user,
      info,
      context,
      status,
    );

    if (
      authenticatedUser?.mustChangePassword ||
      authenticatedUser?.tokenPasswordChangeRequired
    ) {
      const request = context.switchToHttp().getRequest<{
        originalUrl?: string;
        url?: string;
      }>();
      const path = normalizedRequestPath(request);

      const allowed = Array.from(PASSWORD_CHANGE_ALLOWED_PATHS).some(
        (allowedPath) => path === allowedPath || path.endsWith(allowedPath),
      );

      if (!allowed) {
        throw new ForbiddenException({
          code: "PASSWORD_CHANGE_REQUIRED",
          message:
            "Change your temporary password before continuing to the workspace.",
        });
      }
    }

    return authenticatedUser;
  }
}
