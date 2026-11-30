import { Module } from "@nestjs/common";
import { ReferralFoundationController } from "./controllers/referral-foundation.controller";
import { ReferralFoundationService } from "./services/referral-foundation.service";

@Module({
  controllers: [ReferralFoundationController],
  providers: [ReferralFoundationService],
  exports: [ReferralFoundationService],
})
export class ReferralsModule {}
