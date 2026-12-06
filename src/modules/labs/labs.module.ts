import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AuthModule } from '../auth/auth.module'
import { FirewallModule } from '../firewall/firewall.module'
import { HistoryModule } from '../history/history.module'
import { AuditModule } from '../audit/audit.module'
import { UsersModule } from '../users/users.module'
import { Block } from '../../database/entities/block.entity'
import { Lab } from '../../database/entities/lab.entity'
import { LabsController } from './labs.controller'
import { LabsService } from './labs.service'
import { InternalFirewallController } from './internal-firewall.controller'
import { InternalFirewallGuard } from './internal-firewall.guard'

@Module({
  imports: [AuthModule, FirewallModule, HistoryModule, AuditModule, UsersModule, TypeOrmModule.forFeature([Block, Lab])],
  controllers: [LabsController, InternalFirewallController],
  providers: [LabsService, InternalFirewallGuard],
})
export class LabsModule {}
