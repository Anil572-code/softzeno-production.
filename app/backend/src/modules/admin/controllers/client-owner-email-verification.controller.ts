import { Body, Controller, Post } from "@nestjs/common";
import { ClientOwnerEmailChangeService } from "../services/client-owner-email-change.service";
import { VerifyClientOwnerEmailProofDto } from "../dto/client-owner-email-change.dto";

@Controller("owner-email-verification")
export class ClientOwnerEmailVerificationController {
  constructor(private readonly emailChanges: ClientOwnerEmailChangeService) {}

  @Post("verify")
  verify(@Body() dto: VerifyClientOwnerEmailProofDto) {
    return this.emailChanges.verifyProof(dto);
  }
}
