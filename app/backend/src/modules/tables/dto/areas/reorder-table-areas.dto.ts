import { ArrayMinSize, ArrayUnique, IsArray, IsString } from 'class-validator';

export class ReorderTableAreasDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsString({ each: true })
  areaIds!: string[];
}
