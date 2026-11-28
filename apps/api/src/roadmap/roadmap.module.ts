import { Controller, Get, Header, Module } from '@nestjs/common';
import type { Roadmap } from '@life-portal/shared-types';
import { AccessService } from '../access/access.module';
import { CurrentUser } from '../auth/current-user.decorator';
import { ROADMAP } from './roadmap.data';
import { AsPerson } from '../auth/acting';
import { TeamModule, TeamService } from '../team/team.module';

/**
 * The roadmap, for the team only (spec 049): it holds plans and the business model. A step that
 * names an epic carries that epic's progress from the team's board, counted on every read.
 */
@AsPerson()
@Controller('roadmap')
export class RoadmapController {
  constructor(
    private readonly access: AccessService,
    private readonly team: TeamService,
  ) {}

  @Get() @Header('Cache-Control', 'no-store') async read(@CurrentUser('userId') userId: string): Promise<Roadmap> {
    await this.access.requireTeam(userId);
    const progress = await this.team.progress();
    return {
      ...ROADMAP,
      steps: ROADMAP.steps.map((step) => {
        const counted = step.epic ? progress.get(step.epic) : undefined;
        return counted ? { ...step, progress: counted } : step;
      }),
    };
  }
}

@Module({ imports: [TeamModule], controllers: [RoadmapController] })
export class RoadmapModule {}
