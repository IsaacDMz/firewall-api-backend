import { User } from './user.entity'
import { Index, DeleteDateColumn, Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Block } from './block.entity'

export enum LabStatus {
  LIBERADO = 'liberado',
  BLOQUEADO = 'bloqueado',
}

@Entity({ name: 'labs' })
@Index('IDX_labs_deleted_at', ['deletedAt'])
@Index('IDX_labs_block_id', ['blockId'])
@Unique('UQ_labs_name', ['name'])
@Unique('UQ_labs_subnet', ['subnet'])
export class Lab {
  @PrimaryGeneratedColumn('increment', { type: 'integer' })
  id!: number

  @Column({ type: 'varchar', length: 120 })
  name!: string

  @Column({ name: 'block_id', type: 'uuid', nullable: true })
  blockId!: string | null

  @ManyToOne(() => Block, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'block_id', foreignKeyConstraintName: 'FK_labs_block' })
  block!: Block | null

  @Column({ type: 'varchar', length: 18 })
  subnet!: string

  @Column({ type: 'enum', enum: LabStatus, enumName: 'lab_status', default: LabStatus.BLOQUEADO })
  status!: LabStatus

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt?: Date | null

  @Column({ name: 'deleted_by', type: 'uuid', nullable: true })
  deletedBy?: string | null

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy?: string | null

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'updated_by', foreignKeyConstraintName: 'FK_labs_updated_by' })
  updatedByUser?: User | null

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'deleted_by', foreignKeyConstraintName: 'FK_labs_deleted_by' })
  deletedByUser?: User | null
}
