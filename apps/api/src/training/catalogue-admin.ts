import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, Patch, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsString, MaxLength, MinLength } from 'class-validator';
import { isValidObjectId, type Model } from 'mongoose';
import type { CatalogueAdminRow } from '@life-portal/shared-types';
import { normaliseSearch } from '@life-portal/shared-domain';
import { AccessService } from '../access/access.module';
import { AsPerson } from '../auth/acting';
import { CurrentUser } from '../auth/current-user.decorator';
import { searchNameFor } from './catalogue.service';
import { Exercise } from './training.schemas';

export class RenameCatalogueExerciseDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  /** The search names the row keeps. The old name is added to them by the server. */
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(120, { each: true }) aliases!: string[];
}

type Row = Exercise & { _id: unknown };
const toRow = (row: Row): CatalogueAdminRow => ({
  id: String(row._id),
  name: row.name,
  aliases: row.aliases ?? [],
  equipmentType: row.equipmentType,
  source: row.seedKey?.startsWith('lp:') ? 'life-portal' : 'dataset',
  ...(row.renamedAt ? { renamedAt: new Date(row.renamedAt).toISOString() } : {}),
});

/**
 * LP-270: the developer renames shared catalogue exercises (Menu → Exercise names), so the names
 * read like the apps people come from. Only shared rows (`seedKey`, no `userId`): a person's own
 * exercises are theirs. The old name stays an alias, so search and import matching still find it,
 * and `renamedAt` tells the seeder to leave the name alone from then on. Past workouts keep their
 * frozen snapshot name; plans and ranks refer to the row, so nothing else moves.
 */
@Injectable()
export class CatalogueAdminService {
  constructor(
    @InjectModel(Exercise.name) private readonly exercises: Model<Exercise>,
    private readonly access: AccessService,
  ) {}

  async list(developerId: string, query = ''): Promise<CatalogueAdminRow[]> {
    this.access.requireDeveloper(developerId);
    const needle = normaliseSearch(query);
    const rows = await this.exercises
      .find({ seedKey: { $exists: true }, userId: { $exists: false } })
      .select('name aliases equipmentType seedKey renamedAt searchName')
      .lean<Row[]>();
    return rows
      .filter((row) => !needle || row.searchName.includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 60)
      .map(toRow);
  }

  async rename(developerId: string, id: string, input: RenameCatalogueExerciseDto): Promise<CatalogueAdminRow> {
    this.access.requireDeveloper(developerId);
    if (!isValidObjectId(id)) throw new NotFoundException('No such catalogue exercise.');
    const row = await this.exercises.findOne({ _id: id, seedKey: { $exists: true }, userId: { $exists: false } }).lean<Row>();
    if (!row) throw new NotFoundException('No such catalogue exercise.');
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (name.length < 2) throw new BadRequestException('A name needs at least two letters.');
    const taken = await this.exercises.exists({ _id: { $ne: id }, seedKey: { $exists: true }, userId: { $exists: false }, name });
    if (taken) throw new BadRequestException('Another catalogue exercise already has that name.');
    const seen = new Set([name.toLowerCase()]);
    const aliases = [...input.aliases, row.name]
      .map((alias) => alias.trim().replace(/\s+/g, ' '))
      .filter((alias) => alias && !seen.has(alias.toLowerCase()) && seen.add(alias.toLowerCase()))
      .slice(0, 20);
    const set = { name, aliases, searchName: searchNameFor(name, aliases), renamedAt: new Date() };
    await this.exercises.updateOne({ _id: id }, { $set: set });
    return toRow({ ...row, ...set });
  }
}

/** Developer only; a page has no say in the shared catalogue. */
@AsPerson()
@Controller('training/catalogue-admin')
export class CatalogueAdminController {
  constructor(private readonly admin: CatalogueAdminService) {}
  @Get('exercises') list(@CurrentUser('userId') userId: string, @Query('q') q?: string) {
    return this.admin.list(userId, typeof q === 'string' ? q.slice(0, 80) : '');
  }
  @Patch('exercises/:id') rename(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: RenameCatalogueExerciseDto) {
    return this.admin.rename(userId, id, dto);
  }
}
