import {
  Body,
  Controller,
  Headers,
  Post,
} from '@nestjs/common';
import {
  AttendanceGatewayHeartbeatDto,
  AttendanceGatewayPunchBatchDto,
} from '../dto/payroll.dto';
import { AttendanceGatewayService } from '../services/attendance-gateway.service';

/**
 * Machine ingress boundary.
 *
 * Intentionally does not use JwtAuthGuard: a local biometric gateway is not
 * a staff user. Every method authenticates the ACTIVE BIOMETRIC_GATEWAY device
 * using x-softzeno-device-id + x-softzeno-device-secret inside the service.
 */
@Controller('attendance-gateway')
export class AttendanceGatewayController {
  constructor(
    private readonly gateway:
      AttendanceGatewayService,
  ) {}

  @Post('heartbeat')
  heartbeat(
    @Headers('x-softzeno-device-id')
    deviceId: string | undefined,
    @Headers('x-softzeno-device-secret')
    deviceSecret: string | undefined,
    @Body()
    dto: AttendanceGatewayHeartbeatDto,
  ) {
    return this.gateway.heartbeat(
      deviceId,
      deviceSecret,
      dto,
    );
  }

  @Post('punches')
  ingestPunches(
    @Headers('x-softzeno-device-id')
    deviceId: string | undefined,
    @Headers('x-softzeno-device-secret')
    deviceSecret: string | undefined,
    @Body()
    dto: AttendanceGatewayPunchBatchDto,
  ) {
    return this.gateway.ingestBatch(
      deviceId,
      deviceSecret,
      dto,
    );
  }
}
