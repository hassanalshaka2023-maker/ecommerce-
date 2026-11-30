# Form & Function — Distributed E-Commerce

React storefront integrated with the team's `req4-queues-realtime` backend at commit `6c382f12966ab5105b3bda10e1494b159ef05a36`.

## Run everything

```sh
docker compose up -d --build
```

| Service | Local address |
| --- | --- |
| Storefront | http://localhost:5173 |
| NestJS API | http://localhost:3001/api/v1 |
| Swagger | http://localhost:3001/api/docs |
| Local email inbox (Mailpit) | http://localhost:8025 |
| RabbitMQ management | http://localhost:15672 |

For local development the backend creates an admin: `admin@shop.local` / `Admin12345`. Sign in through the account button, then open **Admin** to create products and set their stock. Customers register through the same account dialog.

Compose uses the separate project name `ecommerce-platform-v4`, fresh named volumes, and warehouse port `50052`. An existing Requirement 2 stack on ports `3000` / `50051` and its data can remain running. This is a separate development environment; existing orders, users and stock are not automatically migrated between schemas.

## Send customer emails through Gmail

Enable [Google 2-Step Verification](https://myaccount.google.com/signinoptions/two-step-verification) for the sending account and create a [Google App Password](https://myaccount.google.com/apppasswords). Then run this from the project root in your terminal:

```sh
npm run email:setup -- --sender you@gmail.com
```

Enter the App Password in the hidden prompt. The setup removes spaces, tests Google SMTP authentication over TLS at `smtp.gmail.com:465`, and only then saves the settings to the ignored `.env` file and recreates the worker. Existing frontend and other environment settings are preserved. A failed authentication leaves the current configuration and worker unchanged.

```sh
npm run email:verify
```

Verification connects and authenticates without sending an email or consuming RabbitMQ messages. Create a new order using a customer's real email address to check delivery; previously processed messages in Mailpit are not resent. The API still returns without waiting for Gmail; the independent worker handles sending, retries and the DLQ. See [Google's App Password instructions](https://support.google.com/accounts/answer/185833).

## Develop the frontend

Keep the backend services running, then:

```sh
npm ci
npm run dev -- --port 5174
```

Open http://localhost:5174. The default API URL is `/api/v1`; Vite proxies API, images and Socket.IO to `http://localhost:3001`. Optional settings are in `.env.example`. The frontend container already uses port `5173`.

## Verify

```sh
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser tests start Vite on `4173` and require the Compose backend on `3001`. To use installed Chrome on Windows: `$env:PLAYWRIGHT_CHANNEL='chrome'; npm run test:e2e`.

Backend verification (with Compose services running):

```sh
cd backend
npm ci
npm run build
npm run lint
npm run test:e2e
```

Backend tests cover the team's four requirements plus the storefront endpoints. They use the local databases and their own RabbitMQ exchange. Run them against development data.

## Architecture

```text
Browser → Vite/nginx → NestJS REST + Socket.IO
                           ├── PostgreSQL primary + read replica
                           ├── Redis product cache
                           ├── Python warehouse via gRPC → warehouse PostgreSQL
                           └── RabbitMQ → realtime consumer + email worker → Mailpit
```

The browser communicates only with the API. Product/order lists are paginated, stock is always fetched live, order prices are calculated by the server, and protected operations use JWT plus backend role/ownership checks.

See [FRONTEND_GUIDE.md](FRONTEND_GUIDE.md) for the Arabic integration guide and endpoint contracts.

See [PROJECT_REPORT_AR.md](PROJECT_REPORT_AR.md) for the short Arabic project report and [VERIFICATION.md](VERIFICATION.md) for the latest test results.

## Monitoring and observability

The Requirement 6 guide covers Prometheus, Grafana, alerting, and request correlation. [Arabic guide and verification evidence](docs/requirement-6/README-ar.md).
