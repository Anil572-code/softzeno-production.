import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { OutletsService } from "../services/outlets.service";
@Controller("modules")
@UseGuards(JwtAuthGuard)
export class ModulesController {
  constructor(private readonly outletsService: OutletsService) {}
  @Get("enabled")
  enabled(@Req() req: Request, @Query("outletId") outletId?: string) {
    return this.outletsService.getEnabledModules(req.user as any, outletId);
  }
}