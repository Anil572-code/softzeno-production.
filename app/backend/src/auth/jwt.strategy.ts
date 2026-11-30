import { Injectable, UnauthorizedException } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import { AuthService } from "./auth.service";

function getRequiredJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error("JWT_SECRET is required for JwtStrategy.");
  }
  return secret;
}

type JwtPayload = {
  sub?: string;
  sid?: string | null;
  jti?: string | null;
  pmid?: string | null;
  sv?: number | null;
  mfa?: boolean | null;
  pwd?: boolean | null;
  tpv?: string | null;
  iat?: number | null;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly authService: AuthService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: getRequiredJwtSecret(),
    });
  }

  async validate(payload: JwtPayload) {
    const userId = String(payload?.sub || "").trim();
    if (!userId) {
      throw new UnauthorizedException("Session token is invalid");
    }

    const sessionUser = await this.authService.getSessionUser(userId, {
      sessionId: payload.sid,
      membershipId: payload.pmid,
      securityVersion: payload.sv,
      jwtId: payload.jti,
      mfaVerified: payload.mfa,
      issuedAt: payload.iat,
      tenantPasswordRevision: payload.tpv,
    }, true);

    return {
      ...sessionUser,
      tokenPasswordChangeRequired: Boolean(payload.pwd),
    };
  }
}
