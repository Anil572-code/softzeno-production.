import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { IrdQueryDto } from "../dto/ird-query.dto";
import { IrdService } from "../services/ird.service";
@Controller("ird")
@UseGuards(JwtAuthGuard)
export class IrdController {
  constructor(private readonly irdService: IrdService) {}
  @Get("overview")
  overview(@Req() req: Request, @Query() query: IrdQueryDto) {
    return this.irdService.overview(req.user as any, query);
  }
  @Get("tax-invoices")
  taxInvoices(@Req() req: Request, @Query() query: IrdQueryDto) {
    return this.irdService.taxInvoices(req.user as any, query);
  }
  @Get("cbms-queue")
  cbmsQueue(@Req() req: Request, @Query() query: IrdQueryDto) {
    return this.irdService.cbmsQueue(req.user as any, query);
  }
  @Get("void-review")
  voidReview(@Req() req: Request, @Query() query: IrdQueryDto) {
    return this.irdService.voidReview(req.user as any, query);
  }
}
