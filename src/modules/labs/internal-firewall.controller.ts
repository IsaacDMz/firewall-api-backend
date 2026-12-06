import { Controller, Get, Param, UseGuards } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import { InternalFirewallGuard } from './internal-firewall.guard'
import { LabsService } from './labs.service'

@ApiExcludeController()
@UseGuards(InternalFirewallGuard)
@Controller('internal/firewall/labs')
export class InternalFirewallController {
  constructor(private readonly labs: LabsService) {}

  @Get(':id')
  find(@Param('id') id: string): Promise<{ id: number; subnet: string; authorized: true }> {
    return this.labs.findFirewallAuthorization(id)
  }
}
