import { Injectable, ConflictException } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { CreateClientBusinessDto } from "../dto/create-client-business.dto";
import * as bcrypt from "bcrypt";

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async createClientBusiness(dto: CreateClientBusinessDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.ownerEmail },
    });

    if (existingUser) {
      throw new ConflictException("Owner email already exists");
    }

    const hashedPassword = await bcrypt.hash(dto.temporaryPassword, 10);

    const now = new Date();
    const oneYearLater = new Date();
    oneYearLater.setFullYear(now.getFullYear() + 1);

    return this.prisma.business.create({
      data: {
  name: dto.businessName,
  phone: dto.phone,
  address: dto.address,

  productionDepartments: {
    create: [
      {
        name: 'Kitchen',
        ticketType: 'KOT',
        sortOrder: 0,
        isActive: true,
      },
      {
        name: 'Bar',
        ticketType: 'BOT',
        sortOrder: 1,
        isActive: true,
      },
    ],
  },

  subscriptions: {
    create: {
      planName: 'STANDARD',
      status: 'ACTIVE',
      startsAt: now,
      endsAt: oneYearLater,
    },
  },

  users: {
    create: {
      name: dto.ownerName,
      email: dto.ownerEmail,
      password: hashedPassword,
      role: 'OWNER',
      status: 'PENDING_PASSWORD_CHANGE',
      mustChangePassword: true,
    },
  },
},
      include: {
  users: {
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      mustChangePassword: true,
    },
  },
  subscriptions: true,
  productionDepartments: true,
},
    });
  }
}
