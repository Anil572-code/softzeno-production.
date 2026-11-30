import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { SoftzenoAiUser } from './ai-permission.service';

export type AiContextSnapshot = {
  role: string;
  pageContext: string;
  tableCounts?: {
    total: number;
    free: number;
    occupied: number;
    billed: number;
    reserved: number;
  };
};

@Injectable()
export class AiContextSnapshotService {
  constructor(private readonly prisma: PrismaService) {}

  async getSnapshot(input: {
    businessId: string;
    user: SoftzenoAiUser;
    pageContext?: string;
  }): Promise<AiContextSnapshot> {
    const snapshot: AiContextSnapshot = {
      role: String(input.user?.role || 'USER').toUpperCase(),
      pageContext: String(input.pageContext || 'system'),
    };

    try {
      const tables = await this.prisma.restaurantTable.findMany({
        where: { businessId: input.businessId },
        select: { status: true },
        take: 500,
      });

      snapshot.tableCounts = {
        total: tables.length,
        free: tables.filter((table) => String(table.status).toUpperCase() === 'FREE').length,
        occupied: tables.filter((table) => String(table.status).toUpperCase() === 'OCCUPIED').length,
        billed: tables.filter((table) => String(table.status).toUpperCase() === 'BILLED').length,
        reserved: tables.filter((table) => String(table.status).toUpperCase() === 'RESERVED').length,
      };
    } catch {
      return snapshot;
    }

    return snapshot;
  }
}