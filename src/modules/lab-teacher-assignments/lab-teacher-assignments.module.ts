import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LabTeacherAssignment } from '../../database/entities/lab-teacher-assignment.entity'
import { AuthModule } from '../auth/auth.module'
import { UsersModule } from '../users/users.module'
import { AuditModule } from '../audit/audit.module'
import { LabTeacherAssignmentsController } from './lab-teacher-assignments.controller'
import { LabTeacherAssignmentsService } from './lab-teacher-assignments.service'

@Module({
  imports: [AuthModule, UsersModule, AuditModule, TypeOrmModule.forFeature([LabTeacherAssignment])],
  controllers: [LabTeacherAssignmentsController],
  providers: [LabTeacherAssignmentsService],
})
export class LabTeacherAssignmentsModule {}
