import bcrypt from 'bcrypt';
import type { Repository } from 'typeorm';
import { Role } from '../common/auth.js';
import { User } from './user.entity.js';

export async function seedAdmin(users: Repository<User>) {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (!email || !password || (await users.existsBy({ email }))) return;
  // Another replica may insert after our read. Never overwrite an existing user.
  await users
    .createQueryBuilder()
    .insert()
    .into(User)
    .values({
      name: 'Admin',
      email,
      passwordHash: await bcrypt.hash(password, 10),
      role: Role.ADMIN,
    })
    .orIgnore()
    .execute();
}
