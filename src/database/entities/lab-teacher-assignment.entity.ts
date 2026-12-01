import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Lab } from './lab.entity'
import { User } from './user.entity'

@Entity({ name: 'lab_teacher_assignments' })
@Check('CHK_assignment_removal', '(removed_at IS NULL) = (removed_by IS NULL)')
@Index('UQ_lab_teacher_assignments_active', ['teacherId', 'labId'], { unique: true, where: 'removed_at IS NULL' })
@Index('IDX_lab_teacher_assignments_lab', ['labId', 'assignedAt'])
export class LabTeacherAssignment {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ name: 'lab_id', type: 'integer' })
  labId!: number

  @ManyToOne(() => Lab, { nullable: false, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'lab_id', foreignKeyConstraintName: 'FK_lab_teacher_assignments_lab' })
  lab!: Lab

  @Column({ name: 'teacher_id', type: 'uuid' })
  teacherId!: string

  @ManyToOne(() => User, { nullable: false, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'teacher_id', foreignKeyConstraintName: 'FK_lab_teacher_assignments_teacher' })
  teacher!: User

  @CreateDateColumn({ name: 'assigned_at', type: 'timestamptz' })
  assignedAt!: Date

  @Column({ name: 'assigned_by', type: 'uuid' })
  assignedBy!: string

  @ManyToOne(() => User, { nullable: false, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'assigned_by', foreignKeyConstraintName: 'FK_lab_teacher_assignments_assigned_by' })
  assignedByUser!: User

  @Column({ name: 'removed_at', type: 'timestamptz', nullable: true })
  removedAt!: Date | null

  @Column({ name: 'removed_by', type: 'uuid', nullable: true })
  removedBy!: string | null

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'removed_by', foreignKeyConstraintName: 'FK_lab_teacher_assignments_removed_by' })
  removedByUser!: User | null
}
