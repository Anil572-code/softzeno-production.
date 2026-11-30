import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import {
  ClaimPrintJobsDto,
  CompletePrintJobDto,
  CreateDiagnosticPrintJobDto,
  CreatePrintAgentDto,
  CreateTestPrintJobDto,
  FailPrintJobDto,
  PrintAgentActionDto,
  PrintAgentHeartbeatDto,
  PrintJobAdminActionDto,
  PrintJobClaimDto,
  UpdatePrintAgentDto,
} from '../dto/print-runtime.dto';
import { PrintRuntimeService } from '../services/print-runtime.service';

type AuthenticatedRequest = Request & {
  user?: {
    id?: string;
    businessId?: string;
    role?: string;
    email?: string;
    name?: string;
  };
};

function firstHeaderString(value: unknown) {
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === 'string' && first.trim() ? first.trim() : undefined;
  }
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function requireWorkContextOutlet(
  req: Request,
  suppliedOutletId?: string,
) {
  const selectedOutletId =
    firstHeaderString(req.headers?.['x-softzeno-outlet-id']) ||
    firstHeaderString(req.headers?.['x-outlet-id']);

  if (!selectedOutletId) {
    throw new BadRequestException({
      code: 'OUTLET_CONTEXT_REQUIRED',
      message:
        'Select an outlet in Work Context before using Printer & Billing runtime controls.',
    });
  }

  const supplied = String(suppliedOutletId ?? '').trim();
  if (supplied && supplied !== selectedOutletId) {
    throw new BadRequestException({
      code: 'OUTLET_CONTEXT_MISMATCH',
      message:
        'The requested printer outlet does not match the current Work Context.',
    });
  }

  return selectedOutletId;
}

@Controller('print-runtime')
export class PrintRuntimeController {
  constructor(private readonly printRuntimeService: PrintRuntimeService) {}

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.view')
  @Get('overview')
  getOverview(
    @Req() req: AuthenticatedRequest,
    @Query('outletId') outletId?: string,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, outletId);
    return this.printRuntimeService.getOverview(req.user, selectedOutletId);
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.view')
  @Get('jobs')
  getJobs(
    @Req() req: AuthenticatedRequest,
    @Query('outletId') outletId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, outletId);
    return this.printRuntimeService.getJobs(
      req.user,
      selectedOutletId,
      status,
      limit,
    );
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Post('agents')
  createAgent(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreatePrintAgentDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, dto.outletId);
    return this.printRuntimeService.createAgent(req.user, {
      ...dto,
      outletId: selectedOutletId,
    });
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Patch('agents/:id')
  updateAgent(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdatePrintAgentDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req);
    return this.printRuntimeService.updateAgent(
      req.user,
      id,
      dto,
      selectedOutletId,
    );
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Delete('agents/:id')
  deleteAgent(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: PrintAgentActionDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req);
    return this.printRuntimeService.deleteAgent(
      req.user,
      id,
      dto,
      selectedOutletId,
    );
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Post('agents/:id/rotate-secret')
  rotateAgentSecret(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: PrintAgentActionDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req);
    return this.printRuntimeService.rotateAgentSecret(
      req.user,
      id,
      dto,
      selectedOutletId,
    );
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Patch('agents/:id/disable')
  disableAgent(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: PrintAgentActionDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req);
    return this.printRuntimeService.setAgentEnabled(
      req.user,
      id,
      false,
      dto,
      selectedOutletId,
    );
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Patch('agents/:id/enable')
  enableAgent(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: PrintAgentActionDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req);
    return this.printRuntimeService.setAgentEnabled(
      req.user,
      id,
      true,
      dto,
      selectedOutletId,
    );
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Post('diagnostic-jobs')
  createDiagnosticJob(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateDiagnosticPrintJobDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, dto.outletId);
    return this.printRuntimeService.createDiagnosticJob(req.user, {
      ...dto,
      outletId: selectedOutletId,
    });
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Post('test-jobs')
  createTestJob(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateTestPrintJobDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req, dto.outletId);
    return this.printRuntimeService.createTestJob(req.user, {
      ...dto,
      outletId: selectedOutletId,
    });
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Post('jobs/:id/retry')
  retryJob(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: PrintJobAdminActionDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req);
    return this.printRuntimeService.retryJob(
      req.user,
      id,
      dto,
      selectedOutletId,
    );
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.printer.manage')
  @Post('jobs/:id/cancel')
  cancelJob(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: PrintJobAdminActionDto,
  ) {
    const selectedOutletId = requireWorkContextOutlet(req);
    return this.printRuntimeService.cancelJob(
      req.user,
      id,
      dto,
      selectedOutletId,
    );
  }

  @Post('agent/heartbeat')
  heartbeat(
    @Headers('x-print-agent-id') agentId: string | undefined,
    @Headers('x-print-agent-secret') agentSecret: string | undefined,
    @Body() dto: PrintAgentHeartbeatDto,
  ) {
    return this.printRuntimeService.heartbeat(agentId, agentSecret, dto);
  }

  @Post('agent/jobs/claim')
  claimJobs(
    @Headers('x-print-agent-id') agentId: string | undefined,
    @Headers('x-print-agent-secret') agentSecret: string | undefined,
    @Body() dto: ClaimPrintJobsDto,
  ) {
    return this.printRuntimeService.claimJobs(
      agentId,
      agentSecret,
      dto,
    );
  }

  @Post('agent/jobs/:id/printing')
  markPrinting(
    @Headers('x-print-agent-id') agentId: string | undefined,
    @Headers('x-print-agent-secret') agentSecret: string | undefined,
    @Param('id') id: string,
    @Body() dto: PrintJobClaimDto,
  ) {
    return this.printRuntimeService.markPrinting(
      agentId,
      agentSecret,
      id,
      dto,
    );
  }

  @Post('agent/jobs/:id/complete')
  completeJob(
    @Headers('x-print-agent-id') agentId: string | undefined,
    @Headers('x-print-agent-secret') agentSecret: string | undefined,
    @Param('id') id: string,
    @Body() dto: CompletePrintJobDto,
  ) {
    return this.printRuntimeService.completeJob(
      agentId,
      agentSecret,
      id,
      dto,
    );
  }

  @Post('agent/jobs/:id/fail')
  failJob(
    @Headers('x-print-agent-id') agentId: string | undefined,
    @Headers('x-print-agent-secret') agentSecret: string | undefined,
    @Param('id') id: string,
    @Body() dto: FailPrintJobDto,
  ) {
    return this.printRuntimeService.failJob(
      agentId,
      agentSecret,
      id,
      dto,
    );
  }
}
