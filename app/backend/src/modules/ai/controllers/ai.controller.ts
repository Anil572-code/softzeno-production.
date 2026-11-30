import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { AiChatDto, AiFeedbackDto } from '../dto/ai-chat.dto';
import { AiService } from '../services/ai.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    id?: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('ai')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('chat')
  chat(@Req() req: AuthRequest, @Body() dto: AiChatDto) {
    return this.aiService.chat(dto, req.user);
  }

  @Post('feedback')
  feedback(@Req() req: AuthRequest, @Body() dto: AiFeedbackDto) {
    return this.aiService.feedback(dto, req.user);
  }
}
