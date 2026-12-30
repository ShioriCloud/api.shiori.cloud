import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  PortalAuthGuard,
  type PortalAuthedRequest,
} from '../portal-auth/portal-auth.guard';
import {
  BulkDeleteMediaDto,
  ListMediaQueryDto,
  UpdateMediaDto,
} from './media-admin.dto';
import { MediaAdminService } from './media-admin.service';
import { MediaStorageService } from './media-storage.service';

@ApiTags('Media Admin')
@Controller('media-admin')
@UseGuards(PortalAuthGuard)
export class MediaAdminController {
  constructor(private readonly mediaAdminService: MediaAdminService) {}

  @Get()
  @ApiOperation({ summary: 'List uploaded media assets' })
  list(@Query() query: ListMediaQueryDto) {
    return this.mediaAdminService.list(query);
  }

  @Post('bulk-delete')
  @ApiOperation({
    summary: 'Delete multiple unused media assets and report in-use skips',
  })
  bulkDelete(@Body() body: BulkDeleteMediaDto) {
    return this.mediaAdminService.bulkDelete(body.ids);
  }

  @Get(':id/usage')
  @ApiOperation({ summary: 'List where a media asset is referenced' })
  usage(@Param('id', ParseUUIDPipe) id: string) {
    return this.mediaAdminService.getUsage(id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get media asset by id' })
  getById(@Param('id') id: string) {
    return this.mediaAdminService.getById(id);
  }

  @Post()
  @ApiOperation({ summary: 'Upload image to media library' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Body('name') name: string | undefined,
    @Req() req: PortalAuthedRequest,
  ) {
    return this.mediaAdminService.upload(file, req.portalTelegramUserId, name);
  }

  @Post(':id/replace')
  @ApiOperation({
    summary: 'Replace stored image file while keeping id and public URL',
  })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  replace(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: PortalAuthedRequest,
  ) {
    return this.mediaAdminService.replace(id, file, req.portalTelegramUserId);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update media metadata' })
  update(@Param('id') id: string, @Body() body: UpdateMediaDto) {
    return this.mediaAdminService.update(id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete media asset' })
  async remove(@Param('id') id: string, @Query('force') force?: string) {
    const allowForce = force === '1' || force === 'true';
    await this.mediaAdminService.delete(id, { force: allowForce });
    return { ok: true };
  }
}

@ApiTags('Media')
@Controller('media')
export class MediaPublicController {
  constructor(
    private readonly mediaAdminService: MediaAdminService,
    private readonly storage: MediaStorageService,
  ) {}

  @Get('serve/:id')
  @ApiOperation({ summary: 'Serve uploaded media file (public)' })
  async serve(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const asset = await this.mediaAdminService.getEntityForServe(id);
    const updatedAt = asset.updatedAt?.getTime?.() ?? Date.now();
    // Not immutable: admins replace files in-place under the same id.
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    res.setHeader('ETag', `"${asset.id}-${updatedAt}"`);
    res.setHeader('Last-Modified', new Date(updatedAt).toUTCString());
    res.setHeader('Content-Type', asset.mimetype);
    if (asset.originalName) {
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${encodeURIComponent(asset.originalName)}"`,
      );
    }

    return new StreamableFile(this.storage.createReadStream(asset.storagePath));
  }
}
