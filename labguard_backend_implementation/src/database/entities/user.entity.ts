import { Index, JoinColumn, ManyToOne, DeleteDateColumn, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'

export enum UserRole {
  PROFESSOR = 'PROFESSOR',
  ADMIN = 'ADMIN',
}

@Entity({ name: 'users' })
@Index('IDX_users_deleted_at', ['deletedAt'])
@Unique('UQ_users_username', ['username'])
@Unique('UQ_users_email', ['email'])
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 64 })
  username!: string

  @Column({ type: 'varchar', length: 255 })
  email!: string

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string

  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role', default: UserRole.PROFESSOR })
  role!: UserRole

  @Column({ name: 'is_active', type: 'boolean', default: false })
  isActive!: boolean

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
  @JoinColumn({ name: 'updated_by', foreignKeyConstraintName: 'FK_users_updated_by' })
  updatedByUser?: User | null

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' })
  @JoinColumn({ name: 'deleted_by', foreignKeyConstraintName: 'FK_users_deleted_by' })
  deletedByUser?: User | null
}
