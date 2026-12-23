import { BadRequestException, Body, Controller, Get, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { AppUser } from '../users/user.entity';
import { Public } from './decorators';

const reply = (user: AppUser, token: string | null) => ({
  token, username: user.username, fullName: user.fullName, role: user.role,
});

@Controller('auth')
export class AuthController {
  constructor(private readonly jwt: JwtService, @InjectRepository(AppUser) private readonly users: Repository<AppUser>) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: { username?: unknown; password?: unknown }) {
    const { username, password } = body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password.trim()) {
      throw new BadRequestException('Username and password are required');
    }
    const user = await this.users.findOneBy({ username });
    if (!user?.active || !(await bcrypt.compare(password, user.passwordHash))) throw new UnauthorizedException();
    return reply(user, await this.jwt.signAsync({ sub: user.username, role: user.role }));
  }

  @Get('me')
  me(@Req() request: { user: AppUser }) {
    return reply(request.user, null);
  }
}
