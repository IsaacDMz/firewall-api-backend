import { User } from './user.entity'
import { Index, JoinColumn, ManyToOne, DeleteDateColumn, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'

@Entity({ name: 'blocks' })
@Index('IDX_blocks_deleted_at', ['deletedAt'])
@Unique('UQ_blocks_name', ['name'])
export class Block {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 80 })
  name!: string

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
  @JoinColumn({ name: 'updated_by', foreignKeyConstraintName: 'FK_blocks_updated_by' })
  updatedByUser?: User | null

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'deleted_by', foreignKeyConstraintName: 'FK_blocks_deleted_by' })
  deletedByUser?: User | null
}
