import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PortalAuthGuard } from '../portal-auth/portal-auth.guard';
import {
  AddFilePackItemDto,
  AddFilePackItemsBulkDto,
  CreateFilePackDto,
  DownloadsRangeQueryDto,
  DownloadsTopQueryDto,
  DownloadsTrendQueryDto,
  FilePickerKeysQueryDto,
  FilePickerRecentQueryDto,
  FilePickerSearchBodyDto,
  FilePickerSearchQueryDto,
  ListAnimeDownloadStatsQueryDto,
  ListFilesStatsQueryDto,
  ListBotFilesQueryDto,
  ListPackDownloadStatsQueryDto,
  BulkBotFileStatusDto,
  PatchBotFileMetadataDto,
  ReorderFilePackItemsDto,
  UpdatePackItemSortDto,
  UpsertFilePackDto,
} from './files-admin.dto';
import { FilesAdminService } from './files-admin.service';

@ApiTags('Files Admin')
@Controller('files-admin')
@UseGuards(PortalAuthGuard)
export class FilesAdminController {
  constructor(private readonly filesAdminService: FilesAdminService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Files download overview stats' })
  overview() {
    return this.filesAdminService.getDownloadOverview();
  }

  @Get('downloads/summary')
  @ApiOperation({ summary: 'Range-aware download summary KPIs (Asia/Tehran)' })
  downloadsSummary(@Query() query: DownloadsRangeQueryDto) {
    return this.filesAdminService.getDownloadsSummary(query);
  }

  @Get('downloads/trend')
  @ApiOperation({
    summary: 'Download trend buckets with optional previous period comparison',
  })
  downloadsTrend(@Query() query: DownloadsTrendQueryDto) {
    return this.filesAdminService.getDownloadsTrend(query);
  }

  @Get('downloads/heatmap')
  @ApiOperation({
    summary: '7x24 weekday/hour download heatmap in Asia/Tehran',
  })
  downloadsHeatmap(@Query() query: DownloadsRangeQueryDto) {
    return this.filesAdminService.getDownloadsHeatmap(query);
  }

  @Get('downloads/top')
  @ApiOperation({ summary: 'Top downloaded anime, files, or packs in range' })
  downloadsTop(@Query() query: DownloadsTopQueryDto) {
    return this.filesAdminService.getDownloadsTop(query);
  }

  @Get('downloads/packs/export')
  @ApiOperation({
    summary: 'Export pack download stats as CSV for selected range',
  })
  async exportPackDownloadStats(@Query() query: ListPackDownloadStatsQueryDto) {
    const csv = await this.filesAdminService.exportPackDownloadStatsCsv(query);
    return { csv };
  }

  @Get('downloads/packs')
  @ApiOperation({
    summary: 'Paginated pack download stats (deduping shared files per pack)',
  })
  packDownloadStats(@Query() query: ListPackDownloadStatsQueryDto) {
    return this.filesAdminService.listPackDownloadStats(query);
  }

  @Get('stats/export')
  @ApiOperation({ summary: 'Export filtered file download stats as CSV' })
  async exportStats(@Query() query: ListFilesStatsQueryDto) {
    const csv = await this.filesAdminService.exportDownloadStatsCsv(query);
    return { csv };
  }

  @Get('stats')
  @ApiOperation({ summary: 'Paginated file download stats' })
  stats(@Query() query: ListFilesStatsQueryDto) {
    return this.filesAdminService.listDownloadStats(query);
  }

  @Get('anime-download-stats/export')
  @ApiOperation({ summary: 'Export filtered anime download stats as CSV' })
  async exportAnimeDownloadStats(
    @Query() query: ListAnimeDownloadStatsQueryDto,
  ) {
    const csv = await this.filesAdminService.exportAnimeDownloadStatsCsv(query);
    return { csv };
  }

  @Get('anime-download-stats')
  @ApiOperation({
    summary: 'Paginated anime download stats (episode video files)',
  })
  animeDownloadStats(@Query() query: ListAnimeDownloadStatsQueryDto) {
    return this.filesAdminService.listAnimeDownloadStats(query);
  }

  @Get('anime-download-stats/:animeId')
  @ApiOperation({ summary: 'Anime download stats with per-episode breakdown' })
  animeDownloadStatDetail(
    @Param('animeId') animeId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.filesAdminService.getAnimeDownloadStatDetail(animeId, {
      from,
      to,
    });
  }

  @Get('files')
  @ApiOperation({ summary: 'Paginated bot file library with references' })
  listBotFiles(@Query() query: ListBotFilesQueryDto) {
    return this.filesAdminService.listBotFiles(query);
  }

  @Patch('files/bulk-status')
  @ApiOperation({ summary: 'Activate or deactivate several bot files at once' })
  bulkBotFileStatus(@Body() body: BulkBotFileStatusDto) {
    return this.filesAdminService.bulkSetBotFileStatus(body.keys, body.active);
  }

  @Get('files/:key/references')
  @ApiOperation({ summary: 'Catalog and pack references for a bot file key' })
  fileReferences(@Param('key') key: string) {
    return this.filesAdminService.getFileReferences(decodeURIComponent(key));
  }

  @Get('files/:key')
  @ApiOperation({ summary: 'Bot file detail by key' })
  getBotFile(@Param('key') key: string) {
    return this.filesAdminService.getBotFileByKey(decodeURIComponent(key));
  }

  @Patch('files/:key/deactivate')
  @ApiOperation({ summary: 'Soft-deactivate a bot file' })
  deactivateBotFile(@Param('key') key: string) {
    return this.filesAdminService.deactivateBotFile(decodeURIComponent(key));
  }

  @Patch('files/:key/reactivate')
  @ApiOperation({ summary: 'Reactivate a bot file' })
  reactivateBotFile(@Param('key') key: string) {
    return this.filesAdminService.reactivateBotFile(decodeURIComponent(key));
  }

  @Patch('files/:key')
  @ApiOperation({ summary: 'Update bot file metadata (display name, caption)' })
  patchBotFile(
    @Param('key') key: string,
    @Body() body: PatchBotFileMetadataDto,
  ) {
    return this.filesAdminService.patchBotFileMetadata(
      decodeURIComponent(key),
      body,
    );
  }

  @Get('picker/search')
  pickerSearch(@Query() query: FilePickerSearchQueryDto) {
    return this.filesAdminService.searchPicker(query);
  }

  @Post('picker/search')
  @ApiOperation({
    summary: 'Search files for picker (POST — use when matchAnyTerms is large)',
  })
  pickerSearchPost(@Body() body: FilePickerSearchBodyDto) {
    return this.filesAdminService.searchPicker(body);
  }

  @Get('picker/recent')
  pickerRecent(@Query() query: FilePickerRecentQueryDto) {
    return this.filesAdminService.getRecentPicker(query);
  }

  @Get('picker/by-keys')
  pickerByKeys(@Query() query: FilePickerKeysQueryDto) {
    return this.filesAdminService.getPickerByKeys(query.keys);
  }

  @Get('picker/:key')
  pickerOne(@Param('key') key: string) {
    return this.filesAdminService.getPickerByKey(decodeURIComponent(key));
  }

  @Get('packs')
  @ApiOperation({
    summary:
      'List file packs (optional search: title, slug, or pasted pack_ bot link)',
  })
  listPacks(@Query('search') search?: string) {
    return this.filesAdminService.listPacks({ search });
  }

  @Get('packs/:id')
  @ApiOperation({ summary: 'Get one file pack with counts and linked anime' })
  getPack(@Param('id') id: string) {
    return this.filesAdminService.getPack(id);
  }

  @Post('packs')
  upsertPack(@Body() body: UpsertFilePackDto) {
    return this.filesAdminService.upsertPack(body);
  }

  @Post('packs/create')
  @ApiOperation({ summary: 'Create a new file pack (409 if slug exists)' })
  createPack(@Body() body: CreateFilePackDto) {
    return this.filesAdminService.createPack(body);
  }

  @Delete('packs/:id')
  async deletePack(@Param('id') id: string) {
    await this.filesAdminService.deletePack(id);
    return { ok: true };
  }

  @Get('packs/:id/items')
  listPackItems(@Param('id') id: string) {
    return this.filesAdminService.listPackItems(id);
  }

  @Post('packs/:id/items')
  async addPackItem(@Param('id') id: string, @Body() body: AddFilePackItemDto) {
    await this.filesAdminService.addPackItem(id, body);
    return { ok: true };
  }

  @Post('packs/:id/items/bulk')
  @ApiOperation({ summary: 'Add multiple files to a pack (skips duplicates)' })
  async addPackItemsBulk(
    @Param('id') id: string,
    @Body() body: AddFilePackItemsBulkDto,
  ) {
    return this.filesAdminService.addPackItemsBulk(id, body.file_keys ?? []);
  }

  @Delete('packs/:packId/items/:fileKey')
  async removePackItem(
    @Param('packId') packId: string,
    @Param('fileKey') fileKey: string,
  ) {
    await this.filesAdminService.removePackItem(
      packId,
      decodeURIComponent(fileKey),
    );
    return { ok: true };
  }

  @Put('packs/:packId/items/:fileKey/sort')
  async updatePackItemSort(
    @Param('packId') packId: string,
    @Param('fileKey') fileKey: string,
    @Body() body: UpdatePackItemSortDto,
  ) {
    await this.filesAdminService.updatePackItemSort(
      packId,
      decodeURIComponent(fileKey),
      body.sort_order,
    );
    return { ok: true };
  }

  @Put('packs/:id/items/reorder')
  async reorderPackItems(
    @Param('id') id: string,
    @Body() body: ReorderFilePackItemsDto,
  ) {
    await this.filesAdminService.reorderPackItems(id, body);
    return { ok: true };
  }
}
