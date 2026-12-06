import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import {
  CreateSharedExpenseDto,
  DuplicateCheckDto,
  ListSharedExpensesQueryDto,
  PreviewSplitDto,
  UpdateSharedExpenseDto,
} from './dto/shared-expenses.dto';
import { SharedExpensesService } from './shared-expenses.service';

@ApiTags('Shared Expenses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class SharedExpensesController {
  constructor(private readonly expensesService: SharedExpensesService) {}

  @Post('shared-expenses/preview')
  @ApiOperation({
    summary: 'Preview split allocations and net positions without saving',
  })
  previewSplits(@Body() dto: PreviewSplitDto) {
    return { preview: this.expensesService.previewSplits(dto) };
  }

  @Post('shared-expenses/duplicate-check')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Find likely duplicates (same group or friend, same total and currency, within a day) before saving',
  })
  async duplicateCheck(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: DuplicateCheckDto,
  ) {
    return this.expensesService.findLikelyDuplicates(user.userId, dto);
  }

  @Post('shared-expenses')
  @ApiOperation({ summary: 'Create a group or direct shared expense' })
  async createExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateSharedExpenseDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.expensesService.createExpense(user.userId, dto, idempotencyKey);
  }

  @Post('groups/:groupId/expenses')
  @ApiOperation({ summary: 'Create a shared expense inside a specific group' })
  async createGroupExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: CreateSharedExpenseDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    dto.groupId = groupId;
    return this.expensesService.createExpense(user.userId, dto, idempotencyKey);
  }

  @Get('groups/:groupId/expenses')
  @ApiOperation({ summary: 'List shared expenses for a group (cursor-paginated)' })
  async listGroupExpenses(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Query() query: ListSharedExpensesQueryDto,
  ) {
    return this.expensesService.listGroupExpenses(user.userId, groupId, query);
  }

  @Get('shared-expenses')
  @ApiOperation({ summary: 'List shared expenses involving the current user' })
  async listMyExpenses(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: ListSharedExpensesQueryDto,
  ) {
    return this.expensesService.listMySharedExpenses(user.userId, query);
  }

  @Get('shared-expenses/:expenseId')
  @ApiOperation({ summary: 'Get a single shared expense with payers, splits, and items' })
  async getExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
  ) {
    const expense = await this.expensesService.getExpense(
      user.userId,
      expenseId,
    );
    return { expense };
  }

  @Patch('shared-expenses/:expenseId')
  @ApiOperation({
    summary: 'Update a shared expense atomically (reverses & replaces ledger entries)',
  })
  async updateExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Body() dto: UpdateSharedExpenseDto,
  ) {
    const expense = await this.expensesService.updateExpense(
      user.userId,
      expenseId,
      dto,
    );
    return { expense };
  }

  @Delete('shared-expenses/:expenseId')
  @ApiOperation({ summary: 'Soft-delete a shared expense and reverse ledger entries' })
  async deleteExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
  ) {
    const expense = await this.expensesService.deleteExpense(
      user.userId,
      expenseId,
    );
    return { expense };
  }

  @Post('shared-expenses/:expenseId/restore')
  @ApiOperation({ summary: 'Restore a soft-deleted shared expense' })
  async restoreExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
  ) {
    const expense = await this.expensesService.restoreExpense(
      user.userId,
      expenseId,
    );
    return { expense };
  }

  @Post('shared-expenses/:expenseId/duplicate')
  @ApiOperation({ summary: 'Duplicate an existing shared expense with current timestamp' })
  async duplicateExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.expensesService.duplicateExpense(
      user.userId,
      expenseId,
      idempotencyKey,
    );
  }
}
