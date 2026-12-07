import { OutboxEvent } from '../events/outbox-event.entity.js';
import { Notification } from '../notifications/notification.entity.js';
import { Order, OrderItem } from '../orders/order.entity.js';
import { Product } from '../products/product.entity.js';
import { User } from '../users/user.entity.js';
import { EmailDelivery } from '../worker/email-delivery.entity.js';

// The one-shot initializer and the API must agree on the schema.
export const entities = [
  User,
  Product,
  Order,
  OrderItem,
  Notification,
  OutboxEvent,
  EmailDelivery,
];
