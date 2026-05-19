import { Body, Controller, Post } from "@nestjs/common";
import { AdminService } from "../services/admin.service";
import { CreateClientBusinessDto } from "../dto/create-client-business.dto";

@Controller("admin")
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Post("client-business")
  createClientBusiness(@Body() dto: CreateClientBusinessDto) {
    return this.adminService.createClientBusiness(dto);
  }
}
