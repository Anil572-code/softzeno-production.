export class UpdateOperationalStationDto {
  name?: string;
  terminalType?: string;
  makeDefault?: boolean;
  reason!: string;
  confirmation!: string;
  expectedUpdatedAt!: string;
  requestId!: string;
}
