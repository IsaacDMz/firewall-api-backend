import { MigrationInterface, QueryRunner } from 'typeorm'

export class AdministrativeLifecycleAndLabAssignments20261130120000 implements MigrationInterface {
  name = 'AdministrativeLifecycleAndLabAssignments20261130120000'

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['users', 'blocks', 'labs']) {
      await queryRunner.query(`ALTER TABLE "${table}" ADD "deleted_at" timestamptz, ADD "deleted_by" uuid, ADD "updated_by" uuid`)
      for (const column of ['deleted_by', 'updated_by']) {
        await queryRunner.query(`ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_${column}" FOREIGN KEY ("${column}") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT`)
      }
      await queryRunner.query(`CREATE INDEX "IDX_${table}_deleted_at" ON "${table}" ("deleted_at")`)
    }
    await queryRunner.query('ALTER TABLE "labs" ALTER COLUMN "block_id" DROP NOT NULL')
    // Global identities and subnet reservations intentionally remain unique even after deletion.
    await queryRunner.query(`CREATE TABLE "lab_teacher_assignments" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "lab_id" integer NOT NULL CONSTRAINT "FK_lab_teacher_assignments_lab" REFERENCES "labs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
      "teacher_id" uuid NOT NULL CONSTRAINT "FK_lab_teacher_assignments_teacher" REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
      "assigned_at" timestamptz NOT NULL DEFAULT now(),
      "assigned_by" uuid NOT NULL CONSTRAINT "FK_lab_teacher_assignments_assigned_by" REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
      "removed_at" timestamptz,
      "removed_by" uuid CONSTRAINT "FK_lab_teacher_assignments_removed_by" REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
      CONSTRAINT "CHK_assignment_removal" CHECK (("removed_at" IS NULL) = ("removed_by" IS NULL))
    )`)
    await queryRunner.query('CREATE UNIQUE INDEX "UQ_lab_teacher_assignments_active" ON "lab_teacher_assignments" ("teacher_id", "lab_id") WHERE "removed_at" IS NULL')
    await queryRunner.query('CREATE INDEX "IDX_lab_teacher_assignments_lab" ON "lab_teacher_assignments" ("lab_id", "assigned_at")')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Refuse rollback if it would erase lifecycle/history information or invent a block.
    await queryRunner.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM labs WHERE block_id IS NULL)
        OR EXISTS (SELECT 1 FROM lab_teacher_assignments)
        OR EXISTS (SELECT 1 FROM users WHERE deleted_at IS NOT NULL OR deleted_by IS NOT NULL OR updated_by IS NOT NULL)
        OR EXISTS (SELECT 1 FROM blocks WHERE deleted_at IS NOT NULL OR deleted_by IS NOT NULL OR updated_by IS NOT NULL)
        OR EXISTS (SELECT 1 FROM labs WHERE deleted_at IS NOT NULL OR deleted_by IS NOT NULL OR updated_by IS NOT NULL)
      THEN RAISE EXCEPTION 'Rollback would lose lifecycle/assignment data or require inventing block associations'; END IF;
    END $$`)
    await queryRunner.query('DROP TABLE "lab_teacher_assignments"')
    await queryRunner.query('ALTER TABLE "labs" ALTER COLUMN "block_id" SET NOT NULL')
    for (const table of ['labs', 'blocks', 'users']) {
      await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN "deleted_at", DROP COLUMN "deleted_by", DROP COLUMN "updated_by"`)
    }
  }
}
