import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from '../../common/auth/current-user.decorator'
import { AuthenticatedUser } from '../../common/auth/authenticated-user.interface'
import { Roles } from '../../common/auth/roles.decorator'
import { JwtAccessGuard } from '../../common/guards/jwt-access.guard'
import { RolesGuard } from '../../common/guards/roles.guard'
import { RequestId } from '../../common/http/request-id.decorator'
import { UserRole } from '../../database/entities/user.entity'
import { ActiveUserGuard } from '../users/guards/active-user.guard'
import { CreateAssignmentDto, ListAssignmentsDto } from './dto/assignment.dto'
import { LabTeacherAssignmentsService } from './lab-teacher-assignments.service'

@ApiTags('lab-teacher-assignments')
@ApiBearerAuth()
@UseGuards(JwtAccessGuard, ActiveUserGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('lab-teacher-assignments')
export class LabTeacherAssignmentsController {
  constructor(private readonly service: LabTeacherAssignmentsService) {}

  @Get()
  findAll(@Query() query: ListAssignmentsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.service.findAll(query, actor)
  }

  @Post()
  create(@Body() data: CreateAssignmentDto, @CurrentUser() actor: AuthenticatedUser, @RequestId() requestId: string) {
    return this.service.create(data, actor, requestId)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @CurrentUser() actor: AuthenticatedUser, @RequestId() requestId: string) {
    return this.service.remove(id, actor, requestId)
  }
}
