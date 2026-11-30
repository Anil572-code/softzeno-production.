import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { OutletPaymentConfigurationService } from "../services/outlet-payment-configuration.service";


function firstHeaderString(value: unknown) {
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === "string" && first.trim() ? first.trim() : undefined;
  }
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function requireCurrentOutlet(req: Request, outletId: string) {
  const selectedOutletId =
    firstHeaderString(req.headers?.["x-softzeno-outlet-id"]) ||
    firstHeaderString(req.headers?.["x-outlet-id"]);

  if (!selectedOutletId) {
    throw new BadRequestException({
      code: "OUTLET_CONTEXT_REQUIRED",
      message: "Select an outlet in Work Context before using this Settings workspace.",
    });
  }

  if (selectedOutletId !== String(outletId || "").trim()) {
    throw new BadRequestException({
      code: "OUTLET_CONTEXT_MISMATCH",
      message: "The requested outlet does not match the current Work Context.",
    });
  }

  return selectedOutletId;
}

type PaymentConfigurationRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller("outlets")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OutletPaymentConfigurationController {
  constructor(
    private readonly paymentConfiguration: OutletPaymentConfigurationService,
  ) {}

  @Get(":outletId/payment-configuration")
  @Permissions("settings.outlet.view")
  get(
    @Req() req: PaymentConfigurationRequest,
    @Param("outletId") outletId: string,
  ) {
    const selectedOutletId = requireCurrentOutlet(req, outletId);
    return this.paymentConfiguration.getConfiguration(
      req.user,
      selectedOutletId,
    );
  }

  @Patch(":outletId/payment-configuration")
  @Permissions("settings.outlet.manage")
  update(
    @Req() req: PaymentConfigurationRequest,
    @Param("outletId") outletId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const selectedOutletId = requireCurrentOutlet(req, outletId);
    return this.paymentConfiguration.updateConfiguration(
      req.user,
      selectedOutletId,
      body,
    );
  }
}
