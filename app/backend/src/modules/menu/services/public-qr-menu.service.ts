import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { buildMenuItemPosTaxReadyWhere } from '../../../common/utils/menu-tax-readiness.util';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';

/** QR-M1: public payloads are explicitly selected. Never serialize a full MenuItem. */
@Injectable()
export class PublicQrMenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  private unavailable(): never {
    throw new NotFoundException('Menu unavailable');
  }

  private parsePublicId(raw: string): string {
    if (!/^[A-Za-z0-9_-]{24}$/.test(raw)) this.unavailable();
    return raw;
  }

  /** Safe external photos for the public menu. SoftZeno catalogue already
   *  allows HTTPS image URLs; an optional host allowlist may be configured.
   *  Never emit internal, loopback, credential-bearing or HTTP URLs to guests.
   */
  private safeImage(raw: string | null): string | null {
    if (!raw || raw.length > 2048) return null;
    try {
      const uri = new URL(raw.trim());
      const host = uri.hostname.toLowerCase().replace(/\.$/, '');
      if (uri.protocol !== 'https:' || uri.username || uri.password ||
          (uri.port && uri.port !== '443') || !host ||
          host === 'localhost' || host.endsWith('.localhost') ||
          host.endsWith('.local') || host.endsWith('.internal') ||
          host.endsWith('.test') || host.endsWith('.invalid') ||
          host === '[::1]' || host === '0.0.0.0' ||
          /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
          host.includes(':')) return null;
      const allowlist = (process.env.SOFTZENO_QR_IMAGE_HOSTS || '')
        .split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
      if (allowlist.length && !allowlist.includes(host)) return null;
      return uri.href;
    } catch {
      return null;
    }
  }

  private async authorizedOutlet(businessId: string, outletId: string) {
    const outlet = await this.prisma.outlet.findFirst({
      where: { id: outletId, businessId, status: 'ACTIVE' },
      select: { id: true, businessId: true, name: true, business: { select: { name: true } } },
    });
    if (!outlet) throw new BadRequestException('Select an active outlet first');
    await this.subscriptionPolicy.assertModuleOperationalAccess(
      businessId, PlatformModuleKey.MENU, outletId,
    );
    return outlet;
  }

  /** Creates one unguessable public identifier per outlet, once. Republish never rotates it. */
  async publish(businessId: string, outletId: string, actorUserId: string | null) {
    const outlet = await this.authorizedOutlet(businessId, outletId);
    const publication = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.menuQrPublication.findUnique({
        where: { outletId },
        select: { id: true, businessId: true, publicId: true, isPublished: true },
      });
      if (existing && existing.businessId !== businessId) this.unavailable();
      const row = existing
        ? await tx.menuQrPublication.update({
            where: { id: existing.id },
            data: {
              isPublished: true,
              ...(existing.isPublished ? {} : { publishedAt: new Date(), publishedByUserId: actorUserId }),
            },
            select: { id: true, publicId: true, isPublished: true },
          })
        : await tx.menuQrPublication.create({
            data: {
              businessId, outletId, publicId: randomBytes(18).toString('base64url'),
              isPublished: true, publishedAt: new Date(), publishedByUserId: actorUserId,
            },
            select: { id: true, publicId: true, isPublished: true },
          });
      if (!existing || !existing.isPublished) {
        await tx.menuQrPublicationEvent.create({
          data: { publicationId: row.id, businessId, outletId, actorUserId, action: 'PUBLISH' },
        });
      }
      return row;
    });
    return { exists: true, publicId: publication.publicId, isPublished: publication.isPublished, outletId, businessName: outlet.business.name };
  }

  async setPublished(
    businessId: string, outletId: string, actorUserId: string | null, enabled: boolean,
  ) {
    if (typeof enabled !== 'boolean') {
      throw new BadRequestException('enabled must be boolean');
    }
    const outlet = await this.authorizedOutlet(businessId, outletId);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.menuQrPublication.findUnique({
        where: { outletId },
        select: { id: true, businessId: true, publicId: true, isPublished: true },
      });
      if (!existing || existing.businessId !== businessId) this.unavailable();
      if (existing.isPublished !== enabled) {
        await tx.menuQrPublication.update({
          where: { id: existing.id },
          data: {
            isPublished: enabled,
            ...(enabled ? { publishedAt: new Date(), publishedByUserId: actorUserId } : {}),
          },
        });
        await tx.menuQrPublicationEvent.create({
          data: {
            publicationId: existing.id, businessId, outletId, actorUserId,
            action: enabled ? 'ENABLE' : 'DISABLE',
          },
        });
      }
      return { exists: true, publicId: existing.publicId, isPublished: enabled, outletId, businessName: outlet.business.name };
    });
  }

  async adminStatus(businessId: string, outletId: string) {
    const outlet = await this.authorizedOutlet(businessId, outletId);
    const row = await this.prisma.menuQrPublication.findUnique({
      where: { outletId },
      select: { businessId: true, publicId: true, isPublished: true, updatedAt: true },
    });
    if (!row || row.businessId !== businessId) {
      return { exists: false, publicId: null, isPublished: false, outletId, businessName: outlet.business.name };
    }
    return { exists: true, publicId: row.publicId, isPublished: row.isPublished, updatedAt: row.updatedAt, outletId, businessName: outlet.business.name };
  }

  /** Resolve by the existing immutable Outlet.id. This never bypasses the
   *  publication, tenant, outlet or subscription checks in publicMenu().
   *  The friendly business slug is display-only; it is canonicalized in Next.
   */
  async publicMenuForOutlet(rawOutletId: string) {
    if (!/^[a-z0-9]{16,40}$/.test(rawOutletId)) this.unavailable();
    const publication = await this.prisma.menuQrPublication.findUnique({
      where: { outletId: rawOutletId },
      select: { publicId: true },
    });
    if (!publication) this.unavailable();
    return this.publicMenu(publication.publicId);
  }

  /** Anonymous GET: do not accept businessId from a caller. */
  async publicMenu(rawPublicId: string) {
    const publicId = this.parsePublicId(rawPublicId);
    const publication = await this.prisma.menuQrPublication.findUnique({
      where: { publicId },
      select: {
        businessId: true, outletId: true, isPublished: true,
        business: { select: { name: true, lifecycleStatus: true } },
        outlet: { select: { name: true, businessId: true, status: true } },
      },
    });
    if (!publication || !publication.isPublished ||
        publication.business.lifecycleStatus !== 'ACTIVE' ||
        publication.outlet.status !== 'ACTIVE' ||
        publication.outlet.businessId !== publication.businessId) this.unavailable();
    try {
      await this.subscriptionPolicy.assertModuleOperationalAccess(
        publication.businessId, PlatformModuleKey.MENU, publication.outletId,
      );
    } catch {
      this.unavailable();
    }
    const items = await this.prisma.menuItem.findMany({
      where: {
        businessId: publication.businessId,
        isDeleted: false,
        // Visibility is outlet-owned, as in MenuService.findPOSItems().
        // Do not incorrectly gate public items on business-wide flags.
        AND: [buildMenuItemPosTaxReadyWhere()],
        category: { is: { isActive: true, isDeleted: false } },
        department: { is: { isActive: true, isDeleted: false } },
        OR: [{ typeId: null }, { type: { is: { isActive: true, isDeleted: false } } }],
        outletAssignments: {
          some: {
            businessId: publication.businessId,
            outletId: publication.outletId,
            isAvailable: true,
            showInPOS: true,
          },
        },
      },
      select: {
        id: true, name: true, description: true, imageUrl: true, sortOrder: true,
        category: { select: { id: true, name: true, sortOrder: true } },
        type: { select: { id: true, name: true, sortOrder: true, categoryId: true } },
        outletAssignments: {
          where: {
            businessId: publication.businessId,
            outletId: publication.outletId,
            isAvailable: true,
            showInPOS: true,
          },
          select: { priceOverride: true },
          take: 1,
        },
      },
      orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      take: 1001,
    });
    if (items.length > 1000) {
      throw new ServiceUnavailableException('Digital menu exceeds the 1000 item limit');
    }
    const categories = new Map<string, { id: string; name: string; sortOrder: number }>();
    const types = new Map<string, { id: string; categoryId: string; name: string; sortOrder: number }>();
    const publicItems: Array<{
      id: string; categoryId: string; typeId: string | null; name: string; description: string | null;
      imageUrl: string | null; price: string; available: boolean;
    }> = [];
    for (const item of items) {
      const assignment = item.outletAssignments[0];
      if (!assignment) continue;
      if (!categories.has(item.category.id)) {
        categories.set(item.category.id, {
          id: item.category.id, name: item.category.name.slice(0, 120), sortOrder: item.category.sortOrder,
        });
      }
      if (item.type && item.type.categoryId === item.category.id && !types.has(item.type.id)) {
        types.set(item.type.id, {
          id: item.type.id, categoryId: item.category.id,
          name: item.type.name.slice(0, 120), sortOrder: item.type.sortOrder,
        });
      }
      publicItems.push({
        id: item.id,
        categoryId: item.category.id,
        typeId: item.type && item.type.categoryId === item.category.id ? item.type.id : null,
        name: item.name.slice(0, 180),
        description: item.description ? item.description.slice(0, 1200) : null,
        imageUrl: this.safeImage(item.imageUrl),
        price: assignment.priceOverride.toFixed(2),
        available: true,
      });
    }
    return {
      restaurant: publication.business.name.slice(0, 140),
      outlet: publication.outlet.name.slice(0, 140),
      currency: 'NPR' as const,
      categories: Array.from(categories.values()).sort((a,b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
      types: Array.from(types.values()).sort((a,b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
      items: publicItems,
    };
  }
}
