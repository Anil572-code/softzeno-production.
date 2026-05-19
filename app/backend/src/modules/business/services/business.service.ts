import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { CreateBusinessDto } from "../dto/create-business.dto";
import { UpdateBusinessProfileDto } from '../dto/update-business-profile.dto';

@Injectable()
export class BusinessService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateBusinessDto) {
    return this.prisma.business.create({
      data: {
        name: dto.name,
      },
    });
  }

  findAll() {
    return this.prisma.business.findMany({
      orderBy: {
        createdAt: "desc",
      },
    });
  }
  findProfile(businessId: string) {
  return this.prisma.business.findUnique({
    where: {
      id: businessId,
    },
    select: {
      id: true,
      name: true,
      legalName: true,
      phone: true,
      address: true,
      panOrVat: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

updateProfile(
  businessId: string,
  dto: UpdateBusinessProfileDto,
) {
  return this.prisma.business.update({
    where: {
      id: businessId,
    },
    data: dto,
    select: {
      id: true,
      name: true,
      legalName: true,
      phone: true,
      address: true,
      panOrVat: true,
      updatedAt: true,
    },
  });
}
}