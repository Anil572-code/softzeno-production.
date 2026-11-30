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
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  CreateWorkforceCompensationRevisionDto,
  CreateWorkforceDepartmentDto,
  CreateWorkforceDesignationDto,
  CreateWorkforceEmployeeDto,
  CreateWorkforceHolidayDto,
  CreateWorkforceLeaveRequestDto,
  CreateWorkforceLeaveTypeDto,
  LinkWorkforceUserDto,
  UpdateWorkforceDepartmentDto,
  UpdateWorkforceDesignationDto,
  UpdateWorkforceCompensationRevisionDto,
  UpdateWorkforceEmployeeDto,
  UpdateWorkforceHolidayDto,
  UpdateWorkforceLeaveTypeDto,
  UpdateWorkforceStaffPayrollSettingsDto,
  WorkforceActionDto,
  WorkforceCompensationDecisionDto,
  WorkforceLeaveDecisionDto,
} from '../dto/workforce.dto';
import { WorkforceService } from '../services/workforce.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('workforce')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
@Permissions('workforce.view')
export class WorkforceController {
  constructor(private readonly workforce: WorkforceService) {}

  private actor(req: AuthRequest) {
    return {
      userId: req.user.userId,
      role: req.user.role,
      businessId: req.user.businessId,
    };
  }

  private outletId(req: AuthRequest) {
    const raw =
      req.headers['x-softzeno-outlet-id'] ||
      req.headers['x-outlet-id'];
    return Array.isArray(raw) ? raw[0] : raw || null;
  }

  @Get('lookups')
  @Permissions('workforce.view')
  lookups(@Req() req: AuthRequest) {
    return this.workforce.lookups(this.actor(req), this.outletId(req));
  }


  @Get('departments')
  @Permissions('workforce.organization.view')
  departments(@Req() req: AuthRequest) {
    return this.workforce.listDepartments(this.actor(req));
  }

  @Post('departments')
  @Permissions('workforce.organization.manage')
  createDepartment(
    @Req() req: AuthRequest,
    @Body() dto: CreateWorkforceDepartmentDto,
  ) {
    return this.workforce.createDepartment(this.actor(req), dto);
  }

  @Patch('departments/:id')
  @Permissions('workforce.organization.manage')
  updateDepartment(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkforceDepartmentDto,
  ) {
    return this.workforce.updateDepartment(this.actor(req), id, dto);
  }

  @Get('designations')
  @Permissions('workforce.organization.view')
  designations(@Req() req: AuthRequest) {
    return this.workforce.listDesignations(this.actor(req));
  }

  @Post('designations')
  @Permissions('workforce.organization.manage')
  createDesignation(
    @Req() req: AuthRequest,
    @Body() dto: CreateWorkforceDesignationDto,
  ) {
    return this.workforce.createDesignation(this.actor(req), dto);
  }

  @Patch('designations/:id')
  @Permissions('workforce.organization.manage')
  updateDesignation(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkforceDesignationDto,
  ) {
    return this.workforce.updateDesignation(this.actor(req), id, dto);
  }

  @Get('leave-types')
  @Permissions('workforce.leave.view')
  leaveTypes(@Req() req: AuthRequest) {
    return this.workforce.listLeaveTypes(this.actor(req));
  }

  @Post('leave-types')
  @Permissions('workforce.leave.manage')
  createLeaveType(
    @Req() req: AuthRequest,
    @Body() dto: CreateWorkforceLeaveTypeDto,
  ) {
    return this.workforce.createLeaveType(this.actor(req), dto);
  }

  @Patch('leave-types/:id')
  @Permissions('workforce.leave.manage')
  updateLeaveType(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkforceLeaveTypeDto,
  ) {
    return this.workforce.updateLeaveType(this.actor(req), id, dto);
  }

  @Get('leave-requests')
  @Permissions('workforce.leave.view')
  leaveRequests(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.workforce.listLeaveRequests(
      this.actor(req),
      this.outletId(req),
      status,
      employeeId,
    );
  }

  @Post('leave-requests')
  @Permissions('workforce.leave.manage')
  createLeaveRequest(
    @Req() req: AuthRequest,
    @Body() dto: CreateWorkforceLeaveRequestDto,
  ) {
    return this.workforce.createLeaveRequest(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Post('leave-requests/:id/submit')
  @Permissions('workforce.leave.manage')
  submitLeaveRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.submitLeaveRequest(this.actor(req), id, dto);
  }

  @Post('leave-requests/:id/approve')
  @Permissions('workforce.leave.approve')
  approveLeaveRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceLeaveDecisionDto,
  ) {
    return this.workforce.approveLeaveRequest(this.actor(req), id, dto);
  }

  @Post('leave-requests/:id/reject')
  @Permissions('workforce.leave.approve')
  rejectLeaveRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.rejectLeaveRequest(this.actor(req), id, dto);
  }

  @Post('leave-requests/:id/cancel')
  @Permissions('workforce.leave.manage')
  cancelLeaveRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.cancelLeaveRequest(this.actor(req), id, dto);
  }

  @Get('holidays')
  @Permissions('workforce.holiday.view')
  holidays(
    @Req() req: AuthRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.workforce.listHolidays(
      this.actor(req),
      this.outletId(req),
      from,
      to,
    );
  }

  @Post('holidays')
  @Permissions('workforce.holiday.manage')
  createHoliday(
    @Req() req: AuthRequest,
    @Body() dto: CreateWorkforceHolidayDto,
  ) {
    return this.workforce.createHoliday(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Patch('holidays/:id')
  @Permissions('workforce.holiday.manage')
  updateHoliday(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkforceHolidayDto,
  ) {
    return this.workforce.updateHoliday(this.actor(req), id, dto);
  }


  @Get('staff-payroll-settings')
  @Permissions('workforce.settings.view')
  staffPayrollSettings(@Req() req: AuthRequest) {
    return this.workforce.getStaffPayrollSettings(this.actor(req));
  }

  @Patch('staff-payroll-settings')
  @Permissions('workforce.settings.manage')
  updateStaffPayrollSettings(
    @Req() req: AuthRequest,
    @Body() dto: UpdateWorkforceStaffPayrollSettingsDto,
  ) {
    return this.workforce.updateStaffPayrollSettings(this.actor(req), dto);
  }

  @Get('employees')
  @Permissions('workforce.view')
  employees(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
  ) {
    return this.workforce.listEmployees(
      this.actor(req),
      this.outletId(req),
      status,
    );
  }

  @Get('employees/:id')
  @Permissions('workforce.view')
  employee(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.workforce.getEmployee(this.actor(req), id);
  }

  @Post('employees')
  @Permissions('workforce.employee.manage')
  createEmployee(
    @Req() req: AuthRequest,
    @Body() dto: CreateWorkforceEmployeeDto,
  ) {
    return this.workforce.createEmployee(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Patch('employees/:id')
  @Permissions('workforce.employee.manage')
  updateEmployee(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkforceEmployeeDto,
  ) {
    return this.workforce.updateEmployee(this.actor(req), id, dto);
  }

  @Post('employees/:id/activate')
  @Permissions('workforce.employee.lifecycle')
  activate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.activate(this.actor(req), id, dto);
  }

  @Post('employees/:id/deactivate')
  @Permissions('workforce.employee.lifecycle')
  deactivate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.deactivate(this.actor(req), id, dto);
  }

  @Post('employees/:id/terminate')
  @Permissions('workforce.employee.lifecycle')
  terminate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.terminate(this.actor(req), id, dto);
  }

  @Post('employees/:id/rehire')
  @Permissions('workforce.employee.lifecycle')
  rehire(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.rehire(this.actor(req), id, dto);
  }

  @Post('employees/:id/link-user')
  @Permissions('workforce.employee.linkUser')
  linkUser(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: LinkWorkforceUserDto,
  ) {
    return this.workforce.linkUser(this.actor(req), id, dto);
  }

  @Post('employees/:id/unlink-user')
  @Permissions('workforce.employee.linkUser')
  unlinkUser(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.unlinkUser(this.actor(req), id, dto);
  }

  @Get('employees/:id/compensation')
  @Permissions('workforce.compensation.view')
  compensationHistory(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.workforce.compensationHistory(this.actor(req), id);
  }

  @Post('employees/:id/compensation-revisions')
  @Permissions('workforce.compensation.manage')
  createCompensation(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreateWorkforceCompensationRevisionDto,
  ) {
    return this.workforce.createCompensationRevision(
      this.actor(req),
      id,
      dto,
    );
  }

  @Patch('compensation-revisions/:id')
  @Permissions('workforce.compensation.manage')
  updateCompensation(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkforceCompensationRevisionDto,
  ) {
    return this.workforce.updateCompensationRevision(
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('compensation-revisions/:id/submit')
  @Permissions('workforce.compensation.manage')
  submitCompensation(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.submitCompensation(this.actor(req), id, dto);
  }

  @Post('compensation-revisions/:id/approve')
  @Permissions('workforce.compensation.approve')
  approveCompensation(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceCompensationDecisionDto,
  ) {
    return this.workforce.approveCompensation(this.actor(req), id, dto);
  }

  @Post('compensation-revisions/:id/reject')
  @Permissions('workforce.compensation.approve')
  rejectCompensation(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.rejectCompensation(this.actor(req), id, dto);
  }

  @Post('compensation-revisions/:id/cancel')
  @Permissions('workforce.compensation.manage')
  cancelCompensation(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: WorkforceActionDto,
  ) {
    return this.workforce.cancelCompensation(this.actor(req), id, dto);
  }

  @Get('audit')
  @Permissions('workforce.audit.view')
  audit(
    @Req() req: AuthRequest,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.workforce.auditEvents(
      this.actor(req),
      this.outletId(req),
      entityType,
      entityId,
    );
  }
}
