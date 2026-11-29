import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('email_deliveries')
export class EmailDelivery {
  @PrimaryColumn({ name: 'message_id', type: 'varchar' })
  messageId: string;

  @Column({ name: 'worker_id', type: 'varchar' })
  workerId: string;

  @Column({
    name: 'sent_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  sentAt: Date;
}
