import { Injectable } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { SessionUser } from './session-user';

/**
 * Oturumdaki kullanıcının hâlâ geçerli olup olmadığını veritabanından kontrol eder.
 *
 * Oturumdaki rol bilgisine körü körüne güvenilmez: kullanıcı devre dışı bırakılır veya rolü
 * değişirse bir sonraki istekte hemen etkili olur. Maliyeti, her istekte birincil anahtarla
 * tek satırlık bir sorgu.
 */
@Traced()
@Injectable()
export class ActiveUserService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(userId: string): Promise<SessionUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, customerId: true, isActive: true },
    });
    if (!user || !user.isActive) return null;
    return { id: user.id, role: user.role, customerId: user.customerId };
  }
}
