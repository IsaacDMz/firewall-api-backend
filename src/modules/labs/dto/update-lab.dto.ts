import { Transform } from 'class-transformer'
import { IsNotEmpty, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator'
import { IsIpv4Cidr } from '../validators/is-ipv4-cidr.validator'

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value)
const whenProvided = (_object: object, value: unknown): boolean => value !== undefined

export class UpdateLabDto {
  @Transform(trim)
  @ValidateIf(whenProvided)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsUUID('4')
  blockId?: string | null

  @Transform(trim)
  @ValidateIf(whenProvided)
  @IsIpv4Cidr()
  subnet?: string
}
