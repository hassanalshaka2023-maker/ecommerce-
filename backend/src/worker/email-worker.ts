import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { createHash } from 'node:crypto';
import { validCorrelationId, writeLog } from '../observability/request-log.js';
import type { EmailDeliveryStore } from './email-delivery.store.js';
import {
  assertTopology,
  connectBroker,
  DLQ,
  EMAIL_QUEUE,
  MAX_ATTEMPTS,
  type OrderCreated,
  RETRY_QUEUE,
} from '../messaging/broker.js';

export interface Email {
  messageId?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}
export type SendEmail = (email: Email) => Promise<void>;

const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );

export function buildEmail({ order, customer }: OrderCreated): Email {
  const lines = order.items.map(
    (i) => `${i.quantity} x ${i.name} - $${i.unitPrice} each`,
  );
  const ref = order.id.slice(0, 8);
  return {
    to: customer.email,
    subject: `Order #${ref} confirmed`,
    text: `Hi ${customer.name},\n\nWe received your order #${ref}:\n${lines.join('\n')}\n\nTotal: $${order.totalPrice}\n`,
    html:
      `<p>Hi ${escape(customer.name)},</p><p>We received your order <b>#${ref}</b>:</p>` +
      `<ul>${lines.map((l) => `<li>${escape(l)}</li>`).join('')}</ul><p>Total: <b>$${order.totalPrice}</b></p>`,
  };
}

/**
 * Sends the confirmation email of every new order. `send` is injected, so tests can fake the mail server.
 *
 * The message is acknowledged only after the email was sent, so if the worker dies in the
 * middle, RabbitMQ gives the message to the next worker. A failure is retried after a delay;
 * after MAX_ATTEMPTS the message is moved to the dead-letter queue (DLQ) to be looked at.
 */
export function startEmailWorker(send: SendEmail, store?: EmailDeliveryStore) {
  return connectBroker(async (connection) => {
    const channel = await connection.createConfirmChannel();
    channel.on('error', () => {});
    await assertTopology(channel);
    await channel.prefetch(1); // one email at a time
    await channel.consume(EMAIL_QUEUE, async (message) => {
      if (!message) return;
      const correlationId = validCorrelationId(
        message.properties.correlationId,
      );
      writeLog('worker', 'email.received', { correlation_id: correlationId });
      try {
        const event = JSON.parse(message.content.toString()) as OrderCreated;
        const id = `${EMAIL_QUEUE}:${message.properties.messageId ?? event.order.id}`;
        const email = buildEmail(event);
        email.messageId = `<${createHash('sha256').update(id).digest('hex')}@orders.shop.local>`;
        const sent = store
          ? await store.deliverOnce(id, () => send(email))
          : (await send(email), true);
        channel.ack(message);
        writeLog('worker', sent ? 'email.sent' : 'email.duplicate_skipped', {
          correlation_id: correlationId,
        });
      } catch {
        await retryOrBury(channel, message, correlationId);
      }
    });
  });
}

async function retryOrBury(
  channel: ConfirmChannel,
  message: ConsumeMessage,
  correlationId: string | undefined,
) {
  const attempts = Number(message.properties.headers?.['x-attempts'] ?? 0) + 1;
  const target = attempts < MAX_ATTEMPTS ? RETRY_QUEUE : DLQ;
  try {
    channel.sendToQueue(target, message.content, {
      persistent: true,
      messageId: message.properties.messageId,
      correlationId,
      headers: { 'x-attempts': attempts, 'x-error': 'email_delivery_failed' },
    });
    await channel.waitForConfirms();
    channel.ack(message); // the copy is safe in the other queue, so the original can go
    writeLog(
      'worker',
      target === DLQ ? 'email.dead_lettered' : 'email.retry_scheduled',
      {
        correlation_id: correlationId,
        attempt: attempts,
      },
    );
  } catch {
    writeLog('worker', 'email.requeue', {
      correlation_id: correlationId,
      attempt: attempts,
    });
    // A closed channel has already requeued its unacknowledged deliveries.
    try {
      channel.nack(message, false, true);
    } catch {
      /* broker will redeliver */
    }
  }
}
