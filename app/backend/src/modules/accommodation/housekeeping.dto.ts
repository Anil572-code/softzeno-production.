import { IsEnum, IsOptional, IsString, Length } from 'class-validator';
export enum RoomConditionInput { DIRTY='DIRTY', CLEAN='CLEAN', INSPECTED='INSPECTED' }
export enum HousekeepingTaskStatusInput { OPEN='OPEN', IN_PROGRESS='IN_PROGRESS', DONE='DONE', CANCELLED='CANCELLED' }
export class SetRoomConditionDto { @IsEnum(RoomConditionInput) condition!: RoomConditionInput; }
export class CreateHousekeepingTaskDto {
  @IsString() @Length(1,120) unitId!: string;
  @IsString() @Length(3,250) description!: string;
  @IsOptional() @IsString() @Length(1,120) assignedToUserId?: string;
}
export class UpdateHousekeepingTaskDto { @IsEnum(HousekeepingTaskStatusInput) status!: HousekeepingTaskStatusInput; }
