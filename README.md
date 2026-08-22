# SwiftShip — Last-Mile Delivery Tracker

A role-based delivery management platform for customers, delivery agents, and operations admins. It includes a configurable pricing engine, zone mapping, assignment, status tracking, and notification outbox.

## Quick Start

Clone the repository and install dependencies:

```bash
npm install
npm run dev
```

Open `http://localhost:4000`. Demo accounts use password `Demo@123`:

| Role | Email |
|---|---|
| Admin | admin@swiftship.demo |
| Customer | customer@swiftship.demo |
| Delivery agent | agent1@swiftship.demo |

The SQLite database is created at `data/delivery.db`.

## API

All authenticated endpoints expect `Authorization: Bearer <token>`.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create a customer account |
| POST | `/api/auth/login` | Return role-aware JWT |
| GET | `/api/config` | Zones, areas, rates, COD configuration |
| POST | `/api/quotes` | Calculate a delivery quote before confirmation |
| POST / GET | `/api/orders` | Create or list orders |
| GET | `/api/orders/:id` | Order plus immutable tracking timeline |
| GET | `/api/agents` | Admin agent availability view |
| POST | `/api/orders/:id/assign` | Admin manual assignment, or `{}` for automatic assignment |
| PATCH | `/api/orders/:id/status` | Admin/assigned agent changes delivery status |
| POST | `/api/orders/:id/reschedule` | Customer/admin reschedules a failed delivery |

Example quote request:

```json
{"pickupPostalCode":"110017","dropPostalCode":"122002","lengthCm":30,"breadthCm":20,"heightCm":15,"actualWeight":2,"orderType":"B2C","paymentType":"COD"}
```

## Database model

- `users` and `agents`: role-based identities plus agent availability, zone, position and active workload.
- `zones`, `areas`: postal code to operational-zone mapping. Areas are assigned by admins through data management endpoints / admin tooling.
- `rate_cards`, `cod_surcharges`: configurable B2B/B2C intra/inter-zone pricing and COD add-ons.
- `orders`: quoted shipment snapshot, route zones, assigned agent and current status.
- `tracking_events`: append-only audit log; the current status is deliberately denormalized on `orders` for fast list views.
- `notifications`: email/SMS notification outbox. Notifications are delivered through Resend (email) and Twilio (SMS) using environment variables configured in `.env` or the deployment environment.

## Rate calculation

1. The pickup and drop postal codes resolve to active areas and zones. New valid six-digit Indian postal codes are automatically assigned to a generated postal-region zone (their first three digits), which an admin can later refine in Configuration.
2. `volumetricWeight = (length × breadth × height) / 5000`.
3. The billable weight is `max(actualWeight, volumetricWeight)`.
4. The system selects the `INTRA` rate card when pickup and drop zones are the same; otherwise, it selects the `INTER` rate card. The appropriate `B2B` or `B2C` rate card is then applied using its configured base weight and base price. Any weight above the base weight is rounded up to the next whole kilogram and charged at the configured additional per-kg rate:

   `extraKg = ceil(max(0, billableWeight - baseWeight))`
   
5. COD orders add the configured surcharge for their order type.

No rate, zone or COD value is hardcoded in the calculation engine.

## System design (under 800 words)

The platform uses a small REST API with SQLite for portable local development and an interface that calls it directly. Production should run the API behind HTTPS with Postgres, migrations, object logging, a managed message queue, and a hosted frontend. JWT claims hold the user id and role; middleware scopes customer records to their own orders and agents to assigned orders. Admin-only endpoints are used for agent visibility and assignment.

Pricing is intentionally configuration-led. A postal code belongs to one area and each area belongs to a zone. An order looks up each postal code at confirmation time, stores both resolved zone ids on the order, and chooses an INTRA or INTER rate. Weight is calculated from dimensions using the industry volumetric divisor 5000 and compared with actual weight. The rate card is keyed by customer order type (B2B or B2C) and route kind. Its base allowance, base price and incremental per-kg price are fields, not constants. A COD lookup keyed by order type adds the final surcharge. Storing the resulting billable weight and charge creates an auditable quote even when later rate cards change.

Agent availability is modeled independently from user identity with a boolean, a home/current zone, coordinates, and active-order count. Automatic assignment filters available agents, prefers agents whose zone is the pickup zone, then takes the lowest active workload. This is a reliable baseline for sparse agent data. With live location, the same query can compute Haversine distance or use a geospatial index to rank nearby agents, then apply capacity and zone serviceability constraints. Manual assignment stays available for dispatch exceptions.

Orders maintain a current state for quick dashboards while every transition appends a `tracking_events` record with timestamp, actor and note. Agents can only change orders assigned to them; admins can override. Every status update produces email and SMS outbox rows, designed to be delivered asynchronously with retry/error fields in production. A failure includes a reason; a customer can submit a new scheduled date only when the current state is `FAILED`. Rescheduling records an immutable event, clears the prior assignment, and returns the order to dispatch so a new agent can be selected. This avoids silently reusing an unavailable agent and makes every delivery attempt observable in the timeline.

## Deployment

The simplest hosted demo is a **Render Web Service**. This repository contains `render.yaml`, so push it to a GitHub repository and select **New → Blueprint** in Render. Set `EMAIL_FROM`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` in Render’s environment-variable screen. Render will generate `JWT_SECRET` and mount a persistent disk for `data/delivery.db`.

The persistent disk matters: a SQLite file on a normal cloud-service filesystem is deleted during restarts/deploys. This single-instance disk approach is appropriate for a project demo. For a real multi-instance production deployment, migrate the database to managed Postgres and run notifications from a retrying background worker.

## Notifications and failed deliveries

Every order creation and status change writes an email and SMS record to `notifications`. When no provider credentials are configured, messages remain `QUEUED`, allowing the project to run entirely locally. Set the following environment variables to deliver messages:

- **Email:** `RESEND_API_KEY`, `EMAIL_FROM` — the sender/domain must be verified in Resend.
- **SMS:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` — recipient phone numbers must use E.164 format, such as `+919876543210`.

On `FAILED`, the agent/admin provides a reason and the customer is notified. The customer can choose a new date; the API records `RESCHEDULED`, clears the former agent, automatically selects an available suitable agent, logs the assignment, and sends a reschedule notification.
