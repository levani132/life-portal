import { ForbiddenException } from '@nestjs/common';
import { ROADMAP } from './roadmap.data';
import { RoadmapController } from './roadmap.module';

const access = {
  requireTeam: async (userId: string) => {
    if (userId !== 'dev') throw new ForbiddenException('Team access required.');
  },
};
const team = { progress: async () => new Map([['portal', { total: 4, done: 1, testing: 2, inProgress: 1 }]]) };

describe('roadmap', () => {
  it('is for the team only, with each step’s epic progress from the board', async () => {
    const controller = new RoadmapController(access as never, team as never);
    const read = await controller.read('dev');
    expect(read.steps.length).toBe(ROADMAP.steps.length);
    expect(read.steps.find((step) => step.epic === 'portal')?.progress).toEqual({ total: 4, done: 1, testing: 2, inProgress: 1 });
    await expect(controller.read('ana')).rejects.toThrow(ForbiddenException);
  });

  it('has an order, with something done and something next', () => {
    expect(ROADMAP.steps.length).toBeGreaterThan(5);
    expect(ROADMAP.steps.some((step) => step.status === 'done')).toBe(true);
    expect(ROADMAP.steps.some((step) => step.status === 'next')).toBe(true);
  });
});
