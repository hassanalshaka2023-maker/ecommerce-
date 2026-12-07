import type { DataSource } from 'typeorm';
import { EmailDelivery } from './email-delivery.entity.js';

/** Persistent inbox shared by all workers, including after a container restart. */
export class EmailDeliveryStore {
  constructor(
    private readonly db: DataSource,
    private readonly workerId: string,
  ) {}

  async deliverOnce(id: string, send: () => Promise<void>) {
    return this.db.transaction(async (tx) => {
      // A transaction-scoped lock is released automatically if the worker dies.
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        id,
      ]);
      if (await tx.existsBy(EmailDelivery, { messageId: id })) return false;
      await send();
      await tx.insert(EmailDelivery, {
        messageId: id,
        workerId: this.workerId,
      });
      return true;
    });
  }
}
