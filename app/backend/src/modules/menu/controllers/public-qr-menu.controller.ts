import { Controller, Get, Header, Param } from '@nestjs/common';
import { PublicQrMenuService } from '../services/public-qr-menu.service';

/** Deliberately not decorated with JWT; this controller has GET only. */
@Controller('public/menus')
export class PublicQrMenuController {
  constructor(private readonly menu: PublicQrMenuService) {}

  /** The permanent, human-readable frontend route resolves Outlet.id here. */
  @Get('outlet/:outletId')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  getOutletMenu(@Param('outletId') outletId: string) {
    return this.menu.publicMenuForOutlet(outletId);
  }

  @Get(':publicId')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  getMenu(@Param('publicId') publicId: string) {
    return this.menu.publicMenu(publicId);
  }
}
