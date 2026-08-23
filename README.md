<div align="center">

# 📦 SwiftShip

### Last-Mile Delivery Tracker

*A role-based delivery management platform for **customers**, **delivery agents**, and **operations admins* — with a fully configurable rate engine, zone-based routing, automatic agent assignment, and an immutable order tracking history.*

[![Live Demo](https://img.shields.io/badge/🚀_Live_Demo-visit_app-ff9f45?style=for-the-badge)](https://swiftship-delivery-tracker.onrender.com)
&nbsp;
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=for-the-badge&logo=node.js&logoColor=white)](package.json)
[![Express](https://img.shields.io/badge/Express-4-000000?style=for-the-badge&logo=express&logoColor=white)](package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://neon.tech)
[![Deployed on Render](https://img.shields.io/badge/Deployed_on-Render-46E3B7?style=for-the-badge&logo=render&logoColor=white)](render.yaml)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](#license)


</div>

<br>

> **🔗 Live app:** **[swiftship-delivery-tracker.onrender.com](https://swiftship-delivery-tracker.onrender.com)** — replace with your actual Render URL after deploying (see [Deployment](#-deployment)).
> Spin-up on Render's free tier can take ~30–50s on the first request.

---

## Table of Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Tech Stack](#tech-stack)
- [Setup Guide](#setup-guide)
- [Environment Variables](#environment-variables)
- [Demo Accounts](#demo-accounts)
- [Database Schema](#database-schema)
- [Rate Calculation Logic](#rate-calculation-logic)
- [Zone Detection](#zone-detection)
- [Auto-Assignment Logic](#auto-assignment-logic)
- [Order Status Lifecycle](#order-status-lifecycle)
- [API Documentation](#api-documentation)
- [Deployment](#deployment)

---

## Features

- 🔐 **Role-based access** — Customer, Agent, and Admin roles enforced via JWT claims at the middleware level
- 💰 **Configurable pricing engine** — zone-aware, B2B/B2C, volumetric weight, COD surcharge — nothing hardcoded
- 📍 **Self-healing zone mapping** — new postal codes are auto-provisioned instead of blocking a quote
- 🤖 **Automatic agent assignment** — zone-preference + lowest-workload balancing, with manual override
- 📦 **Immutable tracking history** — every status change is permanently logged, never edited or deleted
- 🔁 **Failed-delivery recovery** — reschedule flow that re-runs assignment against fresh agent availability
- 📧 **Notification outbox** — Email (Resend) and SMS (Twilio), queued locally when no provider is configured

---


## 🖼️ Screenshots

**Customer Dashboard** 

<img src="docs/customer.png" width="100%" alt="SwiftShip Customer Dashboard">

<br>

**Admin Orders View**

<img src="docs/orders.png" width="100%" alt="SwiftShip Admin Orders View">

**Agent View**

<img src="docs/agent.png" width="100%" alt="SwiftShip Admin Orders View">

**Tracking & Update**

<img src="docs/workflow.png" width="100%" alt="SwiftShip Admin Orders View">
 
---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js ≥ 20 (ESM) |
| Server | Express 4 |
| Database | PostgreSQL (Neon-compatible) via `pg` |
| Auth | JWT (`jsonwebtoken`) + `bcryptjs` |
| Notifications | Resend (Email), Twilio (SMS) |
| Frontend | Static HTML/CSS/JS, served from `/public` |
| Hosting | Render (`render.yaml` included) |

---
## 🏗️ Architecture

<div align="center">
<img src="docs/architecture-diagram.png" width="95%" alt="SwiftShip system architecture diagram">
</div>


---

## Setup Guide

### Prerequisites

- Node.js **20+**
- A PostgreSQL database (a free [Neon](https://neon.tech) project works well)

### 1. Clone and install

```bash
git clone <your-repo-url>
cd swiftship-delivery-tracker
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Fill in `DATABASE_URL` at minimum (see [Environment Variables](#environment-variables)).

### 3. Seed the database

Creates tables (if not present), an admin, a demo customer, 13 demo delivery agents, sample zones/areas, rate cards, COD surcharges, and a few demo orders across the delivery lifecycle:

```bash
npm run seed
```

### 4. Start the server

```bash
npm run dev
```

The app is now running at **http://localhost:4000** — the API and the static frontend are served from the same Express instance.

---

## Environment Variables

Copy this into `.env` (also available as `.env.example` in the repo root):

```bash
PORT=4000
JWT_SECRET=replace-with-a-long-random-secret

# Postgres connection string from Neon (Dashboard → your project → Connection Details).
# Must include sslmode=require. Example shape:
# postgres://USER:PASSWORD@ep-xxxx-xxxx.region.aws.neon.tech/DBNAME?sslmode=require
DATABASE_URL=

APP_URL=http://localhost:4000

# Notification providers (optional locally; message rows are just recorded as QUEUED without these)
# Resend: verify a sending domain, then set RESEND_API_KEY and EMAIL_FROM to an address on that domain.
# Until verified, Resend only delivers to the email you signed up with.
RESEND_API_KEY=
EMAIL_FROM=SwiftShip <onboarding@resend.dev>

# Twilio SMS: trial accounts require an approved Content Template for message bodies.
# Upgrading the account removes this restriction with no code change.
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM_NUMBER=
```

| Variable | Purpose |
|---|---|
| `PORT`  | Local server port |
| `JWT_SECRET`  | Signs/verifies auth tokens |
| `DATABASE_URL`  | Postgres connection string (`sslmode=require`) |
| `APP_URL` | Base URL used in outgoing links/messages |
| `RESEND_API_KEY`, `EMAIL_FROM`  | Enables real email delivery; without it, emails stay `QUEUED` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`  | Enables real SMS delivery; without it, SMS stays `QUEUED` |

---

> Without notification credentials, the app runs perfectly fine locally — every notification is still recorded in the `notifications` table with status `QUEUED`.

---

## Demo Accounts

All seeded accounts use the password **`Demo@123`**.

| Role | Email |
|---|---|
| Admin | `admin@swiftship.demo` |
| Customer | `customer@swiftship.demo` |
| Delivery agent | `agent1@swiftship.demo` … `agent13@swiftship.demo` |

---

## Database Schema
<div align="center">
<img src="docs/database-schema.png" width="90%" alt="SwiftShip database schema diagram">
</div>

| Table | Purpose |
|---|---|
| `users` | Single identity table for all roles (`CUSTOMER`, `ADMIN`, `AGENT`), password hash, contact info |
| `agents` | Delivery-agent operational state — `available`, `zone_id`, `latitude`/`longitude`, `active_orders` — kept separate from identity |
| `zones` | Named operational pricing regions |
| `areas` | Postal code → zone mapping (`postal_code` is unique; each area belongs to exactly one zone) |
| `rate_cards` | Pricing rules keyed uniquely on `(service_type, rate_kind)` — `base_weight`, `base_price`, `additional_price_per_kg` |
| `cod_surcharges` | COD add-on amount, keyed uniquely on `service_type` |
| `orders` | Shipment record — pickup/drop details, resolved zone IDs, dimensions, billable weight, charge, current status, assigned agent |
| `tracking_events` | **Append-only** audit log of every status transition — timestamp, actor, note |
| `notifications` | Email/SMS outbox — one row per message, with delivery `status` (`QUEUED` / `SENT` / `FAILED`) |

**Design notes:**


- `orders.billable_weight` and `orders.charge` are **persisted as a snapshot** at creation time, not recomputed on every read — so an order's price stays stable even if a rate card is edited afterward.
- Role, order type, payment type, service type, and rate kind are all enforced with SQL `CHECK` constraints, not just app-level validation.

---

## Rate Calculation Logic

Pricing is **entirely configuration-driven** — no rate, zone, or COD amount is hardcoded. Every quote runs through one shared `quote(input)` function used by both `POST /api/quotes` (preview) and `POST /api/orders` (booking), so the price a customer previews is exactly the price they're charged.

### 1. Volumetric & billable weight

```
volumetricWeight = (lengthCm × breadthCm × heightCm) / 5000
billableWeight    = max(actualWeight, volumetricWeight)
```

`5000` is the industry-standard volumetric divisor. Billable weight always takes whichever figure is larger.

### 2. Zone-based route classification

Pickup and drop postal codes are each resolved to a zone (see [Zone Detection](#zone-detection)).

```
rateKind = (pickupZone.id === dropZone.id) ? 'INTRA' : 'INTER'
```

Classification is based on **zone identity**, not postal-code equality — two different PIN codes in the same zone still correctly price as `INTRA`.

### 3. B2B / B2C rate card selection

`rateKind` + the order's `orderType` (`B2B`/`B2C`) selects exactly one row from `rate_cards`, uniquely keyed on `(service_type, rate_kind)`. Each row independently configures its own `base_weight`, `base_price`, and `additional_price_per_kg` — all four combinations (B2B-INTRA, B2B-INTER, B2C-INTRA, B2C-INTER) are tunable by an admin with zero code changes.

### 4. Excess-weight billing

Weight above a rate card's base allowance is rounded **up to the nearest 0.5 kg slab** before billing, matching standard courier practice:

```
excessWeight         = max(0, billableWeight − baseWeight)
roundedExcessWeight   = ceil(excessWeight × 2) / 2
freight               = basePrice + roundedExcessWeight × additionalPricePerKg
```

### 5. COD surcharge

```
codSurcharge = (paymentType === 'COD') ? lookup(cod_surcharges, orderType) : 0
total        = freight + codSurcharge
```

### Example

```json
POST /api/quotes
{
  "pickupPostalCode": "110017",
  "dropPostalCode": "122002",
  "lengthCm": 30,
  "breadthCm": 20,
  "heightCm": 15,
  "actualWeight": 2,
  "orderType": "B2C",
  "paymentType": "COD"
}
```

---

## Zone Detection

Geography is a two-level hierarchy: **zones** (pricing regions) and **areas** (individual postal codes, each mapped to exactly one zone).

1. **Direct lookup** — join `areas` → `zones` on `postal_code`, return the active zone if a mapping exists.
2. **Graceful fallback** — for a syntactically valid but unmapped 6-digit PIN, the system derives a provisional zone (`Postal Region <first 3 digits>`), creates it if missing, and auto-inserts an `area` row linking the PIN to it.

A quote or order **never hard-fails** on a new but legitimate postal code. Admins can later reassign the auto-mapped area to a more precise zone from the Configuration screen without affecting any order already booked against it (the zone ID is captured on the order at booking time).

> ⚠️ PIN validation is format-only (`^\d{6}$`) — it doesn't cross-check against an authoritative India Post PIN index. Intentional scope trade-off.




---

## Auto-Assignment Logic

Agent operational state lives in its own `agents` table, separate from `users` — `available`, `zone_id`, `latitude`/`longitude`, and an `active_orders` workload counter.

### Selection query

```sql
SELECT * FROM agents
WHERE available = 1
ORDER BY CASE WHEN zone_id = :pickupZone THEN 0 ELSE 1 END,
         active_orders ASC
LIMIT 1
```

Prefers an available agent in the order's **pickup zone**; among equally-suited agents, picks the one with the **lowest current workload**. A simple, reliable load-balancing baseline for sparse agent data.

### On assignment

- `orders.assigned_agent_id` is set
- The agent's `active_orders` counter is incremented
- An `ASSIGNED` event is appended to `tracking_events`

### Extensibility

`latitude`/`longitude` are already captured on every agent but not yet used for ranking — the same query can be extended with Haversine distance or a geospatial index once live location is available, with no schema change. `POST /api/orders/:id/assign` also supports manual assignment for dispatch exceptions.

---

## Order Status Lifecycle

```
CREATED → ASSIGNED → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED
                                                                 ↘ FAILED → RESCHEDULED → (re-assigned)
```

- `orders.status` holds the **current** state for fast dashboards.
- `tracking_events` is a **strictly append-only** audit log every transition is permanently recorded with actor, timestamp, and note. Nothing is ever updated or deleted from it.

### Status updates

`PATCH /api/orders/:id/status` — restricted to admins or the agent currently assigned to the order. On a valid transition:

- `orders.status` (and `failed_reason`, if provided) is updated
- A `tracking_events` row is appended
- The agent's workload is freed (`active_orders` decremented) the moment the order reaches a terminal state (`DELIVERED` or `FAILED`)
- A notification is sent to the customer

### Failed-delivery recovery

On `FAILED`, the reason is recorded and the customer is notified. `POST /api/orders/:id/reschedule` is only permitted while status is `FAILED`, and it:

1. Validates the new delivery date (`YYYY-MM-DD`)
2. Clears the previous `assigned_agent_id` and sets status to `RESCHEDULED`
3. Logs a `RESCHEDULED` tracking event
4. Immediately re-runs auto-assignment to pick a **fresh, currently-available** agent
5. Notifies the customer of the new plan

This avoids silently reusing an agent who may be unavailable, and keeps every delivery attempt individually visible in the timeline.


## 📡 API Documentation

All authenticated endpoints expect `Authorization: Bearer <token>`.

<details>
<summary><b>Auth</b></summary>

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Create a customer account |
| POST | `/api/auth/login` | Public | Returns a role-aware JWT |
</details>

<details>
<summary><b>Configuration</b></summary>

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| GET | `/api/config` | Any | Zones, areas, rate cards, COD surcharges |
| POST | `/api/admin/zones` | Admin | Create a zone |
| POST | `/api/admin/areas` | Admin | Map a postal code to a zone |
| PUT | `/api/admin/areas/:id` | Admin | Update an area's zone mapping |
| PUT | `/api/admin/rate-cards/:id` | Admin | Update pricing for a rate card |
| PUT | `/api/admin/cod-surcharges/:serviceType` | Admin | Update the COD surcharge for B2B/B2C |
</details>

<details>
<summary><b>Quotes & Orders</b></summary>

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| POST | `/api/quotes` | Any | Calculate a delivery quote before confirmation |
| POST | `/api/orders` | Any | Create an order (price is recalculated and persisted) |
| GET | `/api/orders` | Any | List orders scoped to the caller's role |
| GET | `/api/orders/:id` | Any | Order details plus its immutable tracking timeline |
| POST | `/api/orders/:id/assign` | Admin | Manual assignment, or `{}` body for automatic assignment |
| PATCH | `/api/orders/:id/status` | Admin / assigned Agent | Advance the delivery status |
| POST | `/api/orders/:id/reschedule` | Customer / Admin | Reschedule a `FAILED` delivery |
</details>

<details>
<summary><b>Agents</b></summary>

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| GET | `/api/agents` | Admin | Agent availability & workload view |
| GET | `/api/agents/me` | Agent | The logged-in agent's own profile/orders |
| PATCH | `/api/agents/me/availability` | Agent | Toggle own availability |
</details>

<details>
<summary><b>Example: create a quote (cURL)</b></summary>

```bash
curl -X POST http://localhost:4000/api/quotes \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "pickupPostalCode": "110017",
    "dropPostalCode": "122002",
    "lengthCm": 30,
    "breadthCm": 20,
    "heightCm": 15,
    "actualWeight": 2,
    "orderType": "B2C",
    "paymentType": "COD"
  }'
```
</details>

---

## Deployment

This repo includes a `render.yaml` for a one-click **Render** deployment:

1. Push the repository to GitHub.
2. In Render, choose **New → Blueprint** and select the repo.
3. Render auto-generates `JWT_SECRET`. Set `DATABASE_URL` (Neon or another managed Postgres), and optionally `EMAIL_FROM`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` in the environment-variable screen.
4. Deploy `npm ci` then `npm start` (`node src/server.js`).

