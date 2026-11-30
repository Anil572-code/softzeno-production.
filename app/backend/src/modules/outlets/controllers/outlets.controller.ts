import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { CreateOutletDto } from "../dto/create-outlet.dto";
import { UpdateOutletDto } from "../dto/update-outlet.dto";
import { OutletsService } from "../services/outlets.service";

@Controller("outlets")
@UseGuards(JwtAuthGuard)
export class OutletsController {
  constructor(private readonly outletsService: OutletsService) {}

  @Get("current-context")
  currentContext(
    @Req() req: Request,
    @Query("outletId") outletId?: string,
    @Query("terminalId") terminalId?: string,
  ) {
    return this.outletsService.getCurrentContext(req.user as any, {
      outletId,
      terminalId,
    });
  }

  @Get()
  list(@Req() req: Request) {
    return this.outletsService.listOutlets(req.user as any);
  }

  @Post()
  create(@Req() req: Request, @Body() dto: CreateOutletDto) {
    return this.outletsService.createOutlet(req.user as any, dto || {});
  }

  @Patch(":id")
  update(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() dto: UpdateOutletDto,
  ) {
    return this.outletsService.updateOutlet(req.user as any, id, dto || {});
  }

  @Get(":outletId/operational-stations")
  listOperationalStations(
    @Req() req: Request,
    @Param("outletId") outletId: string,
  ) {
    return this.outletsService.listOperationalStations(
      req.user as any,
      outletId,
    );
  }





}
