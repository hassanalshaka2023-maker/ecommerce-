import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Auth, type AuthUser, CurrentUser } from '../common/auth.js';
import { ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { LoginDto, RegisterDto } from './users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('auth')
@Controller('auth')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.users.register(dto);
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  login(@Body() dto: LoginDto) {
    return this.users.login(dto);
  }
}

@ApiTags('users')
@Controller('users')
export class ProfileController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @Auth()
  me(@CurrentUser() user: AuthUser) {
    return this.users.profile(user.id);
  }
}
