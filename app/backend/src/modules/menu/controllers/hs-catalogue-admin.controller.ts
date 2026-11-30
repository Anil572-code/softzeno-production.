import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Roles } from "../../../common/decorators/roles.decorator";
import { RolesGuard } from "../../../common/guards/roles.guard";
import {
  FinalizePlatformHsCatalogueImportDto,
  PlatformHsCatalogueEntriesQueryDto,
  StartPlatformHsCatalogueImportDto,
  UploadPlatformHsCatalogueChunkDto,
} from "../dto/hs-platform-catalogue.dto";
import { HsPlatformCatalogueService } from "../services/hs-platform-catalogue.service";

type PlatformRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string | null;
    platformMembership?: {
      role?: string | null;
      status?: string | null;
    } | null;
  };
};

@Controller("admin/hs-catalogue")
@UseGuards(JwtAuthGuard, RolesGuard)
export class HsCatalogueAdminController {
  constructor(
    private readonly catalogue: HsPlatformCatalogueService,
  ) {}

  @Get("summary")
  @Roles("SUPER_ADMIN")
  summary(@Req() req: PlatformRequest) {
    return this.catalogue.summary(req.user);
  }

  @Get("entries")
  @Roles("SUPER_ADMIN")
  entries(
    @Req() req: PlatformRequest,
    @Query() query: PlatformHsCatalogueEntriesQueryDto,
  ) {
    return this.catalogue.entries(req.user, query);
  }

  @Post("imports")
  @Roles("SUPER_ADMIN")
  startImport(
    @Req() req: PlatformRequest,
    @Body() dto: StartPlatformHsCatalogueImportDto,
  ) {
    return this.catalogue.startImport(req.user, dto);
  }

  @Post("imports/:importId/chunks")
  @Roles("SUPER_ADMIN")
  uploadChunk(
    @Req() req: PlatformRequest,
    @Param("importId") importId: string,
    @Body() dto: UploadPlatformHsCatalogueChunkDto,
  ) {
    return this.catalogue.uploadChunk(req.user, importId, dto);
  }

  @Post("imports/:importId/finalize")
  @Roles("SUPER_ADMIN")
  finalize(
    @Req() req: PlatformRequest,
    @Param("importId") importId: string,
    @Body() dto: FinalizePlatformHsCatalogueImportDto,
  ) {
    return this.catalogue.finalizeImport(
      req.user,
      importId,
      dto.confirmed,
    );
  }

  @Post("imports/:importId/cancel")
  @Roles("SUPER_ADMIN")
  cancel(
    @Req() req: PlatformRequest,
    @Param("importId") importId: string,
  ) {
    return this.catalogue.cancelImport(req.user, importId);
  }
}
