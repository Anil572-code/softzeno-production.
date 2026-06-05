export type IrdRangeMode = "today" | "thisWeek" | "thisMonth" | "30days" | "custom";
export class IrdQueryDto {
  range?: IrdRangeMode;
  from?: string;
  to?: string;
  search?: string;
  status?: string;
  limit?: string;
}
