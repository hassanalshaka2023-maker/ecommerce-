import {
  ConflictException,
  Injectable,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { seedAdmin } from './seed-admin.js';
import { User } from './user.entity.js';
import { LoginDto, RegisterDto } from './users.dto.js';

@Injectable()
export class UsersService implements OnModuleInit {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
  ) {}

  // Creates the first admin on startup; there is deliberately no endpoint for it.
  async onModuleInit() {
    await seedAdmin(this.users);
  }

  async register({ name, email, password }: RegisterDto) {
    if (await this.users.existsBy({ email })) {
      throw new ConflictException('Email is already registered');
    }
    const passwordHash = await bcrypt.hash(password, 10);
    try {
      return this.issueToken(
        await this.users.save({ name, email, passwordHash }),
      );
    } catch (error) {
      // The unique index arbitrates simultaneous registrations on different replicas.
      if (
        (error as { driverError?: { code?: string } }).driverError?.code ===
        '23505'
      ) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }
  }

  async login({ email, password }: LoginDto) {
    const user = await this.users.findOneBy({ email });
    // Same message for both cases, so attackers can't tell which emails exist.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issueToken(user);
  }

  async profile(id: string) {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new UnauthorizedException('Account no longer exists');
    const { name, email, role } = user;
    return { id, name, email, role };
  }

  /** For other modules: they ask for a user's contact here instead of reading our table. */
  async contactOf(id: string) {
    const { name, email } = await this.users.findOneByOrFail({ id });
    return { name, email };
  }

  private issueToken({ id, name, email, role }: User) {
    return {
      accessToken: this.jwt.sign({ sub: id, role }),
      user: { id, name, email, role },
    };
  }
}
