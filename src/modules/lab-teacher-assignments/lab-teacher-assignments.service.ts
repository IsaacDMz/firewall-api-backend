import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, IsNull, Not, Repository } from 'typeorm'
import { AuthenticatedUser } from '../../common/auth/authenticated-user.interface'
import { LabTeacherAssignment } from '../../database/entities/lab-teacher-assignment.entity'
import { Lab } from '../../database/entities/lab.entity'
import { User, UserRole } from '../../database/entities/user.entity'
import { AuditService } from '../audit/audit.service'
import { CreateAssignmentDto, ListAssignmentsDto } from './dto/assignment.dto'

@Injectable()
export class LabTeacherAssignmentsService {
  constructor(
    @InjectRepository(LabTeacherAssignment) private readonly assignments: Repository<LabTeacherAssignment>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private requireAdmin(actor: AuthenticatedUser): void {
    if (actor.role !== UserRole.ADMIN) throw new ForbiddenException({ message: 'Administrator required', code: 'FORBIDDEN' })
  }

  async findAll(query: ListAssignmentsDto, actor: AuthenticatedUser) {
    this.requireAdmin(actor)
    const rows = await this.assignments.find({
      // Historical references intentionally include deleted users and labs.
      withDeleted: true,
      where: {
        ...(query.labId !== undefined ? { labId: query.labId } : {}),
        ...(query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(query.status === 'all' ? {} : { removedAt: query.status === 'removed' ? Not(IsNull()) : IsNull() }),
      },
      relations: { lab: true, teacher: true, assignedByUser: true, removedByUser: true },
      order: { assignedAt: 'DESC', id: 'DESC' },
    })
    return rows.map((row) => this.toResponse(row))
  }

  async create(data: CreateAssignmentDto, actor: AuthenticatedUser, requestId: string) {
    this.requireAdmin(actor)
    let id: string
    try {
      id = await this.dataSource.transaction(async (manager) => {
        const lab = await manager.getRepository(Lab).findOne({ where: { id: data.labId }, lock: { mode: 'pessimistic_write' } })
        if (!lab) throw new NotFoundException({ message: 'Lab not found', code: 'LAB_NOT_FOUND' })
        const teacher = await manager.getRepository(User).findOne({ where: { id: data.teacherId }, lock: { mode: 'pessimistic_write' } })
        if (!teacher) throw new NotFoundException({ message: 'User not found', code: 'USER_NOT_FOUND' })
        if (teacher.role !== UserRole.PROFESSOR || !teacher.isActive) throw new ConflictException({ message: 'Teacher must be an active professor', code: 'TEACHER_NOT_ELIGIBLE' })
        const repository = manager.getRepository(LabTeacherAssignment)
        const assignment = await repository.save(repository.create({ ...data, assignedBy: actor.id }))
        await this.audit.recordInTransaction(manager, {
          actor,
          action: 'LAB_TEACHER_ASSIGNED',
          resourceType: 'LAB',
          resourceId: data.labId,
          requestId,
          details: { assignmentId: assignment.id, teacherId: data.teacherId },
        })
        return assignment.id
      })
    } catch (error) {
      if ((error as { driverError?: { constraint?: string } }).driverError?.constraint === 'UQ_lab_teacher_assignments_active')
        throw new ConflictException({ message: 'Active assignment already exists', code: 'ASSIGNMENT_ALREADY_EXISTS' })
      throw error
    }
    const row = await this.assignments.findOneOrFail({ where: { id }, withDeleted: true, relations: { lab: true, teacher: true, assignedByUser: true, removedByUser: true } })
    return this.toResponse(row)
  }

  async remove(id: string, actor: AuthenticatedUser, requestId: string): Promise<void> {
    this.requireAdmin(actor)
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(LabTeacherAssignment)
      const existing = await repository.findOneBy({ id })
      if (!existing) throw new NotFoundException({ message: 'Assignment not found', code: 'ASSIGNMENT_NOT_FOUND' })
      // Serialize revocation with firewall operations on this lab.
      await manager.getRepository(Lab).findOne({ where: { id: existing.labId }, withDeleted: true, lock: { mode: 'pessimistic_write' } })
      const row = await repository.findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } })
      if (row.removedAt) throw new ConflictException({ message: 'Assignment already removed', code: 'ASSIGNMENT_ALREADY_REMOVED' })
      await repository.save({ ...row, removedAt: new Date(), removedBy: actor.id })
      await this.audit.recordInTransaction(manager, {
        actor,
        action: 'LAB_TEACHER_REMOVED',
        resourceType: 'LAB',
        resourceId: row.labId,
        requestId,
        details: { assignmentId: id, teacherId: row.teacherId },
      })
    })
  }

  private toResponse(row: LabTeacherAssignment) {
    const user = (value: User) => ({ id: value.id, username: value.username })
    return {
      id: row.id,
      teacher: user(row.teacher),
      lab: { id: row.lab.id, name: row.lab.name },
      assignedAt: row.assignedAt,
      assignedBy: user(row.assignedByUser),
      status: row.removedAt ? 'removed' : 'active',
      removedAt: row.removedAt,
      removedBy: row.removedByUser ? user(row.removedByUser) : null,
    }
  }
}
