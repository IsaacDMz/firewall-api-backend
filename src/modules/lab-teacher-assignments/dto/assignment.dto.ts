import { Type } from 'class-transformer'
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator'

export class CreateAssignmentDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  labId!: number

  @IsUUID('4')
  teacherId!: string
}

export class ListAssignmentsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  labId?: number

  @IsOptional()
  @IsUUID('4')
  teacherId?: string

  @IsOptional()
  @IsIn(['active', 'removed', 'all'])
  status?: 'active' | 'removed' | 'all'
}
