import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import {
  SupportTicket,
  type SupportTicketCategory,
  type SupportTicketStatus,
} from '../../entities/support-ticket.entity';
import { SupportTicketMessage } from '../../entities/support-ticket-message.entity';
import { TelegramUser } from '../../entities/telegram-user.entity';
import {
  CreateSupportTicketDto,
  CloseAnsweredDto,
  StaffReplyDto,
  ReplySupportTicketDto,
  UpdateSupportTicketStatusDto,
} from './support-tickets.dto';

export type SupportTicketMessageItem = {
  id: string;
  author_role: 'user' | 'staff';
  author_telegram_user_id: string;
  body: string;
  created_at: string;
};

export type SupportTicketListItem = {
  id: string;
  category: SupportTicketCategory;
  subject: string;
  status: SupportTicketStatus;
  created_at: string;
  updated_at: string;
  last_message_preview: string | null;
  message_count: number;
};

export type SupportTicketDetail = SupportTicketListItem & {
  messages: SupportTicketMessageItem[];
};

export type SupportTicketAdminListItem = SupportTicketListItem & {
  telegram_user_id: string;
  user_display_name: string;
  user_username: string | null;
};

export type SupportTicketAdminListSummary = {
  open: number;
  answered: number;
  closed: number;
};

export type SupportTicketAdminListResult = {
  items: (SupportTicketAdminListItem & { revision: string })[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: SupportTicketAdminListSummary;
};

export type SupportTicketAdminDetail = SupportTicketAdminListItem & {
  messages: SupportTicketMessageItem[];
};

@Injectable()
export class SupportTicketsService {
  constructor(
    @InjectRepository(SupportTicket)
    private readonly ticketRepo: Repository<SupportTicket>,
    @InjectRepository(SupportTicketMessage)
    private readonly messageRepo: Repository<SupportTicketMessage>,
    @InjectRepository(TelegramUser)
    private readonly userRepo: Repository<TelegramUser>,
  ) {}

  async listMine(telegramUserId: string): Promise<SupportTicketListItem[]> {
    const tickets = await this.ticketRepo.find({
      where: { telegramUserId },
      order: { updatedAt: 'DESC' },
    });
    return this.toListItems(tickets);
  }

  async getMine(
    telegramUserId: string,
    ticketId: string,
  ): Promise<SupportTicketDetail> {
    const ticket = await this.requireOwnedTicket(telegramUserId, ticketId);
    const messages = await this.loadMessages(ticket.id);
    const [item] = await this.toListItems([ticket], messages);
    return { ...item, messages: messages.map((m) => this.toMessageItem(m)) };
  }

  async createMine(
    telegramUserId: string,
    body: CreateSupportTicketDto,
  ): Promise<SupportTicketDetail> {
    const subject = body.subject.trim();
    const messageBody = body.body.trim();

    return this.ticketRepo.manager.transaction(async (manager) => {
      const ticket = manager.create(SupportTicket, {
        telegramUserId,
        category: body.category,
        subject,
        status: 'open',
      });
      const savedTicket = await manager.save(ticket);

      const message = manager.create(SupportTicketMessage, {
        ticketId: savedTicket.id,
        authorTelegramUserId: telegramUserId,
        authorRole: 'user',
        body: messageBody,
      });
      const savedMessage = await manager.save(message);

      return {
        id: savedTicket.id,
        category: savedTicket.category,
        subject: savedTicket.subject,
        status: savedTicket.status,
        created_at: savedTicket.createdAt.toISOString(),
        updated_at: savedTicket.updatedAt.toISOString(),
        last_message_preview: this.preview(savedMessage.body),
        message_count: 1,
        messages: [this.toMessageItem(savedMessage)],
      };
    });
  }

  async replyMine(
    telegramUserId: string,
    ticketId: string,
    body: ReplySupportTicketDto,
  ): Promise<SupportTicketDetail> {
    await this.ticketRepo.manager.transaction(async (manager) => {
      const ticket = await manager.findOne(SupportTicket, {
        where: { id: ticketId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!ticket) throw new NotFoundException('تیکت پیدا نشد');
      if (String(ticket.telegramUserId) !== String(telegramUserId)) {
        throw new ForbiddenException('دسترسی غیرمجاز');
      }
      if (ticket.status === 'closed') {
        throw new ForbiddenException('این تیکت بسته شده است');
      }
      await manager.insert(SupportTicketMessage, {
        ticketId: ticket.id,
        authorTelegramUserId: telegramUserId,
        authorRole: 'user',
        body: body.body.trim(),
      });
      await manager.update(SupportTicket, ticket.id, {
        status: 'open',
        updatedAt: new Date(),
      });
    });
    return this.getMine(telegramUserId, ticketId);
  }

  async listAdmin(filters: {
    status?: SupportTicketStatus;
    category?: SupportTicketCategory;
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<SupportTicketAdminListResult> {
    const page = filters.page && filters.page > 0 ? filters.page : 1;
    const limit = filters.limit && filters.limit > 0 ? filters.limit : 10;
    const search = String(filters.search ?? '').trim();

    const qb = this.ticketRepo
      .createQueryBuilder('t')
      .orderBy('t.updatedAt', 'DESC');

    if (filters.status) {
      qb.andWhere('t.status = :status', { status: filters.status });
    }
    if (filters.category) {
      qb.andWhere('t.category = :category', { category: filters.category });
    }

    if (search) {
      qb.leftJoin(TelegramUser, 'u', 'u.telegramUserId = t.telegramUserId');
      const like = `%${search.replace(/[%_]/g, '\\$&')}%`;
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          search,
        );
      const isDigits = /^\d+$/.test(search);

      qb.andWhere(
        new Brackets((sub) => {
          sub.where('t.subject ILIKE :like', { like });
          if (isUuid) {
            sub.orWhere('t.id = :ticketId', { ticketId: search });
          }
          if (isDigits) {
            sub.orWhere('t.telegramUserId = :tgId', { tgId: search });
          }
          sub
            .orWhere('u.username ILIKE :like', { like })
            .orWhere('u.firstName ILIKE :like', { like })
            .orWhere('u.lastName ILIKE :like', { like });
        }),
      );
    }

    const total = await qb.getCount();
    const { entities: tickets, raw } = await qb
      .addSelect('t.xmin::text', 'ticket_revision')
      .addOrderBy('t.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getRawAndEntities<{ t_id: string; ticket_revision: string }>();
    const revisions = new Map(raw.map((r) => [r.t_id, r.ticket_revision]));

    const list = await this.toListItems(tickets);
    const users = await this.loadUsers(tickets.map((t) => t.telegramUserId));
    const summary = await this.loadAdminSummary(filters.category);

    return {
      items: list.map((item, i) => {
        const ticket = tickets[i];
        const user = users.get(String(ticket.telegramUserId));
        return {
          ...item,
          revision: revisions.get(ticket.id)!,
          telegram_user_id: String(ticket.telegramUserId),
          user_display_name: this.displayName(user),
          user_username: user?.username ?? null,
        };
      }),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      summary,
    };
  }

  async getAdmin(ticketId: string): Promise<SupportTicketAdminDetail> {
    const ticket = await this.requireTicket(ticketId);
    const messages = await this.loadMessages(ticket.id);
    const [item] = await this.toListItems([ticket], messages);
    const users = await this.loadUsers([ticket.telegramUserId]);
    const user = users.get(String(ticket.telegramUserId));

    return {
      ...item,
      telegram_user_id: String(ticket.telegramUserId),
      user_display_name: this.displayName(user),
      user_username: user?.username ?? null,
      messages: messages.map((m) => this.toMessageItem(m)),
    };
  }

  async replyAdmin(
    staffTelegramUserId: string,
    ticketId: string,
    body: StaffReplyDto,
  ): Promise<SupportTicketAdminDetail> {
    const text = body.body.trim();
    if (!text) throw new BadRequestException('متن پاسخ خالی است');
    const id = body.request_id;
    await this.ticketRepo.manager.transaction(async (manager) => {
      const ticket = await manager.findOne(SupportTicket, {
        where: { id: ticketId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!ticket) throw new NotFoundException('تیکت یافت نشد');

      // The message UUID doubles as the request key. A replay after closure
      // must return the current conversation without changing its status.
      const conflict = () =>
        new ConflictException('شناسهٔ پاسخ قبلاً استفاده شده است');
      if (id) {
        const previous = await manager.findOneBy(SupportTicketMessage, { id });
        if (previous) {
          if (
            previous.ticketId !== ticket.id ||
            previous.authorRole !== 'staff' ||
            previous.authorTelegramUserId !== staffTelegramUserId ||
            previous.body !== text
          ) throw conflict();
          return;
        }
      }
      if (ticket.status === 'closed') {
        throw new ForbiddenException('این تیکت بسته شده است');
      }
      // Never upsert a client-supplied ID, even across different tickets.
      const inserted = await manager
        .createQueryBuilder()
        .insert()
        .into(SupportTicketMessage)
        .values({
          id,
          ticketId: ticket.id,
          authorTelegramUserId: staffTelegramUserId,
          authorRole: 'staff',
          body: text,
        })
        .orIgnore()
        .returning('id')
        .execute();
      if (!inserted.raw.length) throw conflict();
      await manager.update(SupportTicket, ticket.id, {
        status: 'answered',
        updatedAt: new Date(),
      });
    });
    return this.getAdmin(ticketId);
  }

  async closeAnswered(id: string, expected: CloseAnsweredDto) {
    // All reply writers lock and update the parent in the same transaction.
    // PostgreSQL rechecks xmin after any concurrent updater releases the row.
    const result = await this.ticketRepo
      .createQueryBuilder()
      .update(SupportTicket)
      .set({ status: 'closed', updatedAt: new Date() })
      .where('id = :id AND status = :status AND xmin::text = :revision', {
        id,
        status: 'answered',
        revision: expected.revision,
      })
      .andWhere(
        '(SELECT COUNT(*) FROM support_ticket_messages WHERE ticket_id = :id) = :count',
        { count: expected.message_count },
      )
      .execute();
    if (result.affected !== 1) {
      throw new ConflictException('تیکت تغییر کرده یا دیگر پاسخ‌داده‌شده نیست');
    }
    return { id, status: 'closed' };
  }

  async updateStatusAdmin(
    ticketId: string,
    body: UpdateSupportTicketStatusDto,
  ): Promise<SupportTicketAdminDetail> {
    const ticket = await this.requireTicket(ticketId);
    ticket.status = body.status;
    ticket.updatedAt = new Date();
    await this.ticketRepo.save(ticket);
    return this.getAdmin(ticketId);
  }

  private async requireTicket(ticketId: string): Promise<SupportTicket> {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('تیکت پیدا نشد');
    return ticket;
  }

  private async requireOwnedTicket(
    telegramUserId: string,
    ticketId: string,
  ): Promise<SupportTicket> {
    const ticket = await this.requireTicket(ticketId);
    if (String(ticket.telegramUserId) !== String(telegramUserId)) {
      throw new ForbiddenException('دسترسی غیرمجاز');
    }
    return ticket;
  }

  private async loadMessages(
    ticketId: string,
  ): Promise<SupportTicketMessage[]> {
    return this.messageRepo.find({
      where: { ticketId },
      order: { createdAt: 'ASC' },
    });
  }

  private async loadAdminSummary(
    category?: SupportTicketCategory,
  ): Promise<SupportTicketAdminListSummary> {
    const qb = this.ticketRepo
      .createQueryBuilder('t')
      .select('t.status', 'status')
      .addSelect('COUNT(*)', 'count');
    if (category) {
      qb.where('t.category = :category', { category });
    }
    const rows = await qb
      .groupBy('t.status')
      .getRawMany<{ status: string; count: string }>();

    const summary: SupportTicketAdminListSummary = {
      open: 0,
      answered: 0,
      closed: 0,
    };
    for (const row of rows) {
      if (
        row.status === 'open' ||
        row.status === 'answered' ||
        row.status === 'closed'
      ) {
        summary[row.status] = Number(row.count) || 0;
      }
    }
    return summary;
  }

  /** Sidebar badge: tickets awaiting staff (`open`). */
  async getAdminOpenCount() {
    // Follow-up messages do not reset the wait. A manual reopen can have no pending message.
    const [row] = await this.ticketRepo.manager.query<{ open: number; oldest: Date | null }[]>(`
      SELECT COUNT(*)::int AS open, MIN(COALESCE((
        SELECT MIN(u.created_at) FROM support_ticket_messages u
        WHERE u.ticket_id = t.id AND u.author_role = 'user'
          AND u.created_at > COALESCE((
            SELECT MAX(s.created_at) FROM support_ticket_messages s
            WHERE s.ticket_id = t.id AND s.author_role = 'staff'
          ), '-infinity'::timestamptz)
      ), t.updated_at)) AS oldest
      FROM support_tickets t WHERE t.status = 'open'
    `);
    return row;
  }

  private async loadUsers(ids: string[]): Promise<Map<string, TelegramUser>> {
    const unique = [...new Set(ids.map(String))];
    if (unique.length === 0) return new Map();
    const rows = await this.userRepo.find({
      where: { telegramUserId: In(unique) },
    });
    return new Map(rows.map((u) => [String(u.telegramUserId), u]));
  }

  private async toListItems(
    tickets: SupportTicket[],
    knownMessages?: SupportTicketMessage[],
  ): Promise<SupportTicketListItem[]> {
    if (tickets.length === 0) return [];

    let byTicket: Map<string, SupportTicketMessage[]>;
    if (knownMessages) {
      byTicket = new Map([[tickets[0].id, knownMessages]]);
    } else {
      const all = await this.messageRepo.find({
        where: { ticketId: In(tickets.map((t) => t.id)) },
        order: { createdAt: 'ASC' },
      });
      byTicket = new Map();
      for (const m of all) {
        const list = byTicket.get(m.ticketId) ?? [];
        list.push(m);
        byTicket.set(m.ticketId, list);
      }
    }

    return tickets.map((ticket) => {
      const messages = byTicket.get(ticket.id) ?? [];
      const last = messages[messages.length - 1] ?? null;
      return {
        id: ticket.id,
        category: ticket.category,
        subject: ticket.subject,
        status: ticket.status,
        created_at: ticket.createdAt.toISOString(),
        updated_at: ticket.updatedAt.toISOString(),
        last_message_preview: last ? this.preview(last.body) : null,
        message_count: messages.length,
      };
    });
  }

  private toMessageItem(m: SupportTicketMessage): SupportTicketMessageItem {
    return {
      id: m.id,
      author_role: m.authorRole,
      author_telegram_user_id: String(m.authorTelegramUserId),
      body: m.body,
      created_at: m.createdAt.toISOString(),
    };
  }

  private preview(body: string): string {
    const trimmed = body.trim().replace(/\s+/g, ' ');
    return trimmed.length > 120 ? `${trimmed.slice(0, 117)}…` : trimmed;
  }

  private displayName(user: TelegramUser | undefined): string {
    if (!user) return 'کاربر';
    const full = [user.firstName, user.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();
    return full || user.username || 'کاربر';
  }
}
