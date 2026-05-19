import {
 ConflictException,
 Injectable
} from '@nestjs/common';

import * as bcrypt from 'bcrypt';

import { PrismaService }
from '../../../database/prisma/prisma.service';

import { CreateStaffDto }
from '../dto/create-staff.dto';

@Injectable()
export class StaffService {

 constructor(
   private prisma: PrismaService
 ){}

 async create(
    businessId:string,
    dto:CreateStaffDto
 ){

    const existing=
    await this.prisma.user.findUnique({

      where:{
        email:dto.email
      }

    });

    if(existing){

      throw new ConflictException(
        'Email already exists'
      )

    }

    const hashedPassword=
    await bcrypt.hash(
      dto.temporaryPassword,
      10
    );

    return this.prisma.user.create({

      data:{

        businessId,

        name:dto.name,

        email:dto.email,

        password:hashedPassword,

        role:dto.role,

        status:'PENDING_PASSWORD_CHANGE',

        mustChangePassword:true

      },

      select:{

        id:true,
        name:true,
        email:true,
        role:true,
        status:true

      }

    });

 }
 async findAll(businessId: string) {
  return this.prisma.user.findMany({
    where: {
      businessId,
      role: {
        in: [
          'MANAGER',
          'CASHIER',
          'WAITER',
          'KITCHEN',
          'ACCOUNTANT',
        ],
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      mustChangePassword: true,
      createdAt: true,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });
}
}