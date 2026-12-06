import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { Response } from 'express';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { ExtrasService } from './extras.service';

export class CreateCommentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  body!: string;
}

export class GroupReportQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() to?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;
}

@ApiTags('Comments, Attachments & Group Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ExtrasController {
  constructor(private readonly extrasService: ExtrasService) {}

  @Get('shared-expenses/:expenseId/comments')
  @ApiOperation({ summary: 'List comments on a shared expense' })
  async listComments(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
  ) {
    return this.extrasService.listComments(user.userId, expenseId);
  }

  @Post('shared-expenses/:expenseId/comments')
  @ApiOperation({ summary: 'Add a comment to a shared expense' })
  async addComment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.extrasService.addComment(user.userId, expenseId, dto.body);
  }

  @Delete('shared-expenses/:expenseId/comments/:commentId')
  @ApiOperation({ summary: 'Delete a comment on a shared expense' })
  async deleteComment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Param('commentId', new ParseUUIDPipe()) commentId: string,
  ) {
    return this.extrasService.deleteComment(user.userId, expenseId, commentId);
  }

  @Post('shared-expenses/:expenseId/attachments')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Upload a private receipt attachment to a shared expense' })
  async uploadAttachment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @UploadedFile()
    file?: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    if (!file) {
      throw new BadRequestException({
        errorCode: 'FILE_REQUIRED',
        message: 'A receipt file must be uploaded in the "file" field.',
      });
    }
    return this.extrasService.uploadAttachment(user.userId, expenseId, file);
  }

  @Get('shared-expenses/:expenseId/attachments')
  @ApiOperation({ summary: 'List receipt attachments for a shared expense' })
  async listAttachments(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
  ) {
    return this.extrasService.listAttachments(user.userId, expenseId);
  }

  @Get('shared-expenses/:expenseId/attachments/:attachmentId/download')
  @ApiOperation({ summary: 'Download a private receipt attachment (authorized)' })
  async downloadAttachment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
    @Res() res: Response,
  ) {
    const { attachment, buffer } =
      await this.extrasService.getAuthorizedAttachmentFile(
        user.userId,
        expenseId,
        attachmentId,
      );
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${attachment.fileName.replace(/"/g, '')}"`,
    );
    res.send(buffer);
  }

  @Delete('shared-expenses/:expenseId/attachments/:attachmentId')
  @ApiOperation({ summary: 'Delete a receipt attachment' })
  async deleteAttachment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
  ) {
    return this.extrasService.deleteAttachment(
      user.userId,
      expenseId,
      attachmentId,
    );
  }

  @Get('groups/:groupId/reports/summary')
  @ApiOperation({
    summary:
      'Get group spending summary, category breakdown, and member contributions',
  })
  async getGroupSummary(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Query() query: GroupReportQueryDto,
  ) {
    return this.extrasService.getGroupSummaryReport(
      user.userId,
      groupId,
      query,
    );
  }

  @Get('groups/:groupId/reports/export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Export group shared expenses as CSV' })
  async exportGroupCsv(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Query() query: GroupReportQueryDto,
    @Res() res: Response,
  ) {
    const csv = await this.extrasService.exportGroupExpensesCsv(
      user.userId,
      groupId,
      query,
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="group-${groupId}-expenses.csv"`,
    );
    res.send(csv);
  }
}
