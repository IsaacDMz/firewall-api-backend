import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsUUID } from 'class-validator'

export class ListLabsQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  withoutBlock?: string

  @ApiPropertyOptional({ description: 'Filter labs by block ID', format: 'uuid', example: 'faabce83-c7eb-4df6-a509-5722fc599339' })
  @IsOptional()
  @IsUUID('4')
  blockId?: string
}
