import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwtStrategy } from "./jwt.strategy";
import { PlatformSessionService } from "./platform-session.service";
import { PlatformMfaService } from "./platform-mfa.service";
import { getRuntimeEnvironment } from "../config/environment";
import { SubscriptionsModule } from "../modules/subscriptions/subscriptions.module";

const environment = getRuntimeEnvironment();

@Module({
  imports: [
    SubscriptionsModule,
    PassportModule,
    JwtModule.register({
      secret: environment.jwtSecret,
      signOptions: {
        expiresIn: environment.jwtExpiresInSeconds,
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtStrategy,
    PlatformSessionService,
    PlatformMfaService,
  ],
  exports: [PlatformSessionService, PlatformMfaService],
})
export class AuthModule {}
