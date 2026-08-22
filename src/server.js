/*import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { db } from './db.js';

const app = express();
const PORT = process.env.PORT || 4000;
const SECRET = process.env.JWT_SECRET || 'development-only-secret';

app.use(cors());
app.use(express.json());
app.use(morgan('dev'));
app.use(express.static('public'));

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Auth middleware
// ---------------------------------------------------------------------------

const auth = (roles = []) => (req, res, next) => {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const u = jwt.verify(token, SECRET);

    if (roles.length && !roles.includes(u.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    req.user = u;
    next();
  } catch {
    return res.status(401).json({ error: 'Authentication required' });
  }
};

// ---------------------------------------------------------------------------
// Zone detection
// ---------------------------------------------------------------------------

function zoneFor(pin) {
  const postalCode = String(pin || '').trim();
  if (!/^\d{6}$/.test(postalCode)) return null;

  const assigned = db
    .prepare('SELECT z.* FROM areas a JOIN zones z ON z.id = a.zone_id WHERE a.postal_code = ? AND z.active = 1')
    .get(postalCode);

  if (assigned) return assigned;

  // Graceful serviceability fallback: group new Indian postal codes by their
  // first three digits. Admins can later replace this automatic mapping in Configuration.
  const region = `Postal Region ${postalCode.slice(0, 3)}`;
  let zone = db.prepare('SELECT * FROM zones WHERE name = ?').get(region);

  if (!zone) {
    const id = nanoid();
    db.prepare('INSERT INTO zones (id, name, description, active) VALUES (?, ?, ?, 1)')
      .run(id, region, 'Automatically created from postal-code region');
    zone = { id, name: region, description: 'Automatically created from postal-code region', active: 1 };
  }

  db.prepare('INSERT OR IGNORE INTO areas (id, name, postal_code, zone_id) VALUES (?, ?, ?, ?)')
    .run(nanoid(), `Auto-mapped ${postalCode}`, postalCode, zone.id);

  return zone;
}

// ---------------------------------------------------------------------------
// Rate calculation engine
// ---------------------------------------------------------------------------

function quote(input) {
  const pickup = zoneFor(input.pickupPostalCode);
  const drop = zoneFor(input.dropPostalCode);

  if (!pickup || !drop) {
    throw Error('Pickup or drop postal code is not assigned to an active zone');
  }

  // Volumetric weight uses the industry-standard divisor of 5000.
  const volumetric = (+input.lengthCm * +input.breadthCm * +input.heightCm) / 5000;
  const billable = Math.max(+input.actualWeight, volumetric);

  // Same zone on both ends = INTRA pricing, otherwise INTER.
  const kind = pickup.id === drop.id ? 'INTRA' : 'INTER';

  const card = db
    .prepare('SELECT * FROM rate_cards WHERE service_type = ? AND rate_kind = ? AND active = 1')
    .get(input.orderType, kind);

    if (!card) throw Error('No active rate card found');

  // Base price covers up to base_weight; any excess beyond that is
  // rounded up to the nearest 0.5kg slab before billing (industry-standard courier practice)
  // rather than billing the exact fractional excess.
  const extraWeight = Math.max(0, billable - card.base_weight);
  const roundedExtra = Math.ceil(extraWeight * 2) / 2; 
  const freight = card.base_price + roundedExtra * card.additional_price_per_kg;

  const cod = input.paymentType === 'COD'
    ? (db.prepare('SELECT amount FROM cod_surcharges WHERE service_type = ? AND active = 1').get(input.orderType)?.amount || 0)
    : 0;

  return {
    pickupZone: pickup,
    dropZone: drop,
    volumetricWeight: +volumetric.toFixed(2),
    billableWeight: +billable.toFixed(2),
    rateKind: kind,
    freight: +freight.toFixed(2),
    codSurcharge: cod,
    total: +(freight + cod).toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// Tracking events (immutable audit log)
// ---------------------------------------------------------------------------

function event(orderId, status, note, actor) {
  db.prepare('INSERT INTO tracking_events (order_id, status, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(orderId, status, note, actor, now());
}

// ---------------------------------------------------------------------------
// Notification delivery (Email via Resend, SMS via Twilio)
// ---------------------------------------------------------------------------

async function deliverNotification(id, channel, recipient, subject, body) {
  try {
    if (channel === 'EMAIL' && process.env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [recipient], subject, text: body }),
      });

      if (!r.ok) throw Error(await r.text());
      db.prepare("UPDATE notifications SET status='SENT' WHERE id=?").run(id);
      return;
    }

    if (channel === 'SMS' && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) {
      const authHeader = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const bodyData = new URLSearchParams({
        To: recipient,
        From: process.env.TWILIO_FROM_NUMBER,
        Body: body,
      });

      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: bodyData,
      });

      if (!r.ok) throw Error(await r.text());
      db.prepare("UPDATE notifications SET status='SENT' WHERE id=?").run(id);
      return;
    }

    // No provider configured — leave the message queued so it's visible for local/dev testing.
    db.prepare("UPDATE notifications SET status='QUEUED' WHERE id=?").run(id);
  } catch (error) {
    console.error(`Notification delivery failed (${channel}):`, error.message);
    db.prepare("UPDATE notifications SET status='FAILED' WHERE id=?").run(id);
  }
}

function notify(order) {
  const customer = db.prepare('SELECT * FROM users WHERE id = ?').get(order.customer_id);
  if (!customer) return;

  const state = order.status.replaceAll('_', ' ');
  const text = `SwiftShip: ${order.tracking_no} is now ${state}. Track your delivery in the SwiftShip app.`;

  const email = db
    .prepare('INSERT INTO notifications (order_id, channel, recipient, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(order.id, 'EMAIL', customer.email, `Delivery update: ${order.tracking_no}`, text, 'QUEUED', now());

  void deliverNotification(email.lastInsertRowid, 'EMAIL', customer.email, `Delivery update: ${order.tracking_no}`, text);

  if (customer.phone) {
    const sms = db
      .prepare('INSERT INTO notifications (order_id, channel, recipient, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(order.id, 'SMS', customer.phone, text, 'QUEUED', now());

    void deliverNotification(sms.lastInsertRowid, 'SMS', customer.phone, null, text);
  }
}

// ---------------------------------------------------------------------------
// Auto-assignment: prefer an available agent in the pickup zone,
// then fall back to whoever has the lowest active workload.
// ---------------------------------------------------------------------------

function autoAssign(order, actor) {
  const agent = db
    .prepare('SELECT * FROM agents WHERE available = 1 ORDER BY CASE WHEN zone_id = ? THEN 0 ELSE 1 END, active_orders ASC LIMIT 1')
    .get(order.pickup_zone_id);

  if (!agent) return null;

  db.prepare('UPDATE orders SET assigned_agent_id = ?, updated_at = ? WHERE id = ?').run(agent.user_id, now(), order.id);
  db.prepare('UPDATE agents SET active_orders = active_orders + 1 WHERE user_id = ?').run(agent.user_id);
  event(order.id, 'ASSIGNED', 'Delivery agent assigned automatically', actor);

  return agent.user_id;
}

// ---------------------------------------------------------------------------
// Auth routes
// ---------------------------------------------------------------------------

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, phone } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email and password are required' });
  }

  try {
    const id = nanoid();
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, email, bcrypt.hashSync(password, 10), 'CUSTOMER', phone || null, now());
    res.status(201).json({ id, email });
  } catch {
    return res.status(409).json({ error: 'Email already exists' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(req.body.email);

  if (!u || !bcrypt.compareSync(req.body.password, u.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  res.json({
    token: jwt.sign({ id: u.id, role: u.role, name: u.name }, SECRET, { expiresIn: '8h' }),
    user: { id: u.id, name: u.name, email: u.email, role: u.role },
  });
});

// ---------------------------------------------------------------------------
// Configuration (zones, areas, rate cards, COD surcharges)
// ---------------------------------------------------------------------------

app.get('/api/config', auth(), (req, res) => {
  res.json({
    zones: db.prepare('SELECT * FROM zones WHERE active = 1').all(),
    areas: db.prepare('SELECT * FROM areas').all(),
    rateCards: db.prepare('SELECT * FROM rate_cards').all(),
    codSurcharges: db.prepare('SELECT * FROM cod_surcharges').all(),
  });
});

app.post('/api/admin/zones', auth(['ADMIN']), (req, res) => {
  const id = nanoid();
  try {
    db.prepare('INSERT INTO zones (id, name, description, active) VALUES (?, ?, ?, 1)')
      .run(id, req.body.name, req.body.description || null);
    res.status(201).json({ id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/admin/areas', auth(['ADMIN']), (req, res) => {
  const id = nanoid();
  try {
    db.prepare('INSERT INTO areas VALUES (?, ?, ?, ?)').run(id, req.body.name, req.body.postalCode, req.body.zoneId);
    res.status(201).json({ id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/admin/areas/:id', auth(['ADMIN']), (req, res) => {
  try {
    const r = req.body;
    const changed = db
      .prepare('UPDATE areas SET name = ?, postal_code = ?, zone_id = ? WHERE id = ?')
      .run(r.name, r.postalCode, r.zoneId, req.params.id);

    if (!changed.changes) return res.sendStatus(404);
    res.json({ updated: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/admin/rate-cards/:id', auth(['ADMIN']), (req, res) => {
  const r = req.body;
  const changed = db
    .prepare('UPDATE rate_cards SET base_weight = ?, base_price = ?, additional_price_per_kg = ?, active = ? WHERE id = ?')
    .run(r.baseWeight, r.basePrice, r.additionalPricePerKg, r.active === false ? 0 : 1, req.params.id);

  if (!changed.changes) return res.sendStatus(404);
  res.json({ updated: true });
});

app.put('/api/admin/cod-surcharges/:serviceType', auth(['ADMIN']), (req, res) => {
  const changed = db
    .prepare('UPDATE cod_surcharges SET amount = ?, active = ? WHERE service_type = ?')
    .run(req.body.amount, req.body.active === false ? 0 : 1, req.params.serviceType);

  if (!changed.changes) return res.sendStatus(404);
  res.json({ updated: true });
});

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

app.post('/api/quotes', auth(), (req, res) => {
  try {
    res.json(quote(req.body));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

app.post('/api/orders', auth(), (req, res) => {
  try {
    const x = req.body;

    // Customers create orders for themselves; admins can create on behalf of
    // a specified customer, or default to the earliest-registered customer.
    let customerId = req.user.role === 'CUSTOMER' ? req.user.id : x.customerId;
    if (!customerId && req.user.role === 'ADMIN') {
      customerId = db.prepare("SELECT id FROM users WHERE role='CUSTOMER' ORDER BY created_at LIMIT 1").get()?.id;
    }
    if (!customerId) return res.status(400).json({ error: 'Customer account required' });

    const q = quote(x);
    const id = nanoid();
    const tracking = `SS-${Date.now().toString().slice(-8)}`;

    db.prepare(`INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id,
      tracking,
      customerId,
      req.user.id,
      x.pickupAddress,
      x.pickupPostalCode,
      x.dropAddress,
      x.dropPostalCode,
      q.pickupZone.id,
      q.dropZone.id,
      x.lengthCm,
      x.breadthCm,
      x.heightCm,
      x.actualWeight,
      q.billableWeight,
      x.orderType,
      x.paymentType,
      q.total,
      'CREATED',
      null,
      x.scheduledDate || null,
      null,
      now(),
      now()
    );

    event(id, 'CREATED', 'Order created and pricing confirmed', req.user.id);

    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    notify(o);

    res.status(201).json({ ...o, quote: q });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/orders', auth(), (req, res) => {
  let sql = `
    SELECT o.*, c.name customer_name, a.name agent_name, pz.name pickup_zone, dz.name drop_zone
    FROM orders o
    JOIN users c ON c.id = o.customer_id
    LEFT JOIN users a ON a.id = o.assigned_agent_id
    LEFT JOIN zones pz ON pz.id = o.pickup_zone_id
    LEFT JOIN zones dz ON dz.id = o.drop_zone_id
    WHERE 1=1
  `;
  const args = [];

  // Scope results to the caller's role.
  if (req.user.role === 'CUSTOMER') {
    sql += ' AND o.customer_id = ?';
    args.push(req.user.id);
  }
  if (req.user.role === 'AGENT') {
    sql += ' AND o.assigned_agent_id = ?';
    args.push(req.user.id);
  }

  // Optional filters.
  for (const [key, col] of [['status', 'o.status'], ['agentId', 'o.assigned_agent_id'], ['zoneId', 'o.pickup_zone_id']]) {
    if (req.query[key]) {
      sql += ` AND ${col} = ?`;
      args.push(req.query[key]);
    }
  }

  res.json(db.prepare(sql + ' ORDER BY o.created_at DESC').all(...args));
});

app.get('/api/orders/:id', auth(), (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);
  if (req.user.role === 'CUSTOMER' && o.customer_id !== req.user.id) return res.sendStatus(403);

  res.json({
    ...o,
    events: db
      .prepare('SELECT e.*, u.name actor_name FROM tracking_events e LEFT JOIN users u ON u.id = e.actor_id WHERE order_id = ? ORDER BY created_at')
      .all(o.id),
  });
});

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

app.get('/api/agents', auth(['ADMIN']), (req, res) => {
  res.json(
    db
      .prepare(`
        SELECT u.id, u.name, u.email, a.zone_id, a.latitude, a.longitude, a.available, a.active_orders, z.name zone_name
        FROM agents a
        JOIN users u ON u.id = a.user_id
        LEFT JOIN zones z ON z.id = a.zone_id
      `)
      .all()
  );
});

app.get('/api/agents/me', auth(['AGENT']), (req, res) => {
  const agent = db
    .prepare(`
      SELECT u.id, u.name, u.email, a.zone_id, a.latitude, a.longitude, a.available, a.active_orders, z.name zone_name
      FROM agents a
      JOIN users u ON u.id = a.user_id
      LEFT JOIN zones z ON z.id = a.zone_id
      WHERE a.user_id = ?
    `)
    .get(req.user.id);

  if (!agent) {
    return res.status(404).json({
      error: 'Agent record not found'
    });
  }
  res.json(agent);
});

app.patch('/api/agents/me/availability', auth(['AGENT']), (req, res) => {
  db.prepare('UPDATE agents SET available = ?, latitude = COALESCE(?, latitude), longitude = COALESCE(?, longitude) WHERE user_id = ?')
    .run(req.body.available ? 1 : 0, req.body.latitude ?? null, req.body.longitude ?? null, req.user.id);
  res.json({ updated: true });
});

// ---------------------------------------------------------------------------
// Assignment
// ---------------------------------------------------------------------------

app.post('/api/orders/:id/assign', auth(['ADMIN']), (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);

  let agentId = req.body.agentId;

  if (agentId && !db.prepare('SELECT 1 FROM agents WHERE user_id = ? AND available = 1').get(agentId)) {
    return res.status(409).json({ error: 'Selected delivery agent is unavailable' });
  }

  if (!agentId) agentId = autoAssign(o, req.user.id);
  if (!agentId) return res.status(409).json({ error: 'No available delivery agent' });

  // Manual assignment path: autoAssign() already persists everything itself,
  // so only apply the update here when an explicit agentId was provided.
  if (req.body.agentId) {
    db.prepare('UPDATE orders SET assigned_agent_id = ?, updated_at = ? WHERE id = ?').run(agentId, now(), o.id);
    db.prepare('UPDATE agents SET active_orders = active_orders + 1 WHERE user_id = ?').run(agentId);
    event(o.id, 'ASSIGNED', 'Delivery agent assigned manually', req.user.id);
  }

  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id));
});

// ---------------------------------------------------------------------------
// Status updates
// ---------------------------------------------------------------------------

const allowed = ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED'];

app.patch('/api/orders/:id/status', auth(['ADMIN', 'AGENT']), (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);
  if (req.user.role === 'AGENT' && o.assigned_agent_id !== req.user.id) return res.sendStatus(403);
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Invalid delivery status' });

  db.prepare('UPDATE orders SET status = ?, failed_reason = ?, updated_at = ? WHERE id = ?')
    .run(req.body.status, req.body.reason || null, now(), o.id);

  // Free up the agent's workload once a delivery reaches a terminal state.
  const wasOpen = !['DELIVERED', 'FAILED'].includes(o.status);
  const nowClosed = ['DELIVERED', 'FAILED'].includes(req.body.status);
  if (wasOpen && nowClosed && o.assigned_agent_id) {
    db.prepare('UPDATE agents SET active_orders = MAX(0, active_orders - 1) WHERE user_id = ?').run(o.assigned_agent_id);
  }

  event(o.id, req.body.status, req.body.note || req.body.reason || null, req.user.id);

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  notify(updated);
  res.json(updated);
});

// ---------------------------------------------------------------------------
// Reschedule (failed deliveries only)
// ---------------------------------------------------------------------------

app.post('/api/orders/:id/reschedule', auth(['CUSTOMER', 'ADMIN']), (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);
  if (req.user.role === 'CUSTOMER' && o.customer_id !== req.user.id) return res.sendStatus(403);
  if (o.status !== 'FAILED') return res.status(400).json({ error: 'Only failed orders can be rescheduled' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body.scheduledDate || '')) {
    return res.status(400).json({ error: 'A new delivery date is required (YYYY-MM-DD)' });
  }

  // Clear the previous agent so a fresh assignment picks a suitable, available agent.
  db.prepare('UPDATE orders SET status = ?, scheduled_date = ?, assigned_agent_id = NULL, updated_at = ? WHERE id = ?')
    .run('RESCHEDULED', req.body.scheduledDate, now(), o.id);

  event(o.id, 'RESCHEDULED', `Customer rescheduled for ${req.body.scheduledDate}`, req.user.id);

  const refreshed = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  const agentId = autoAssign(refreshed, req.user.id);
  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);

  notify(updated);
  res.json({ ...updated, reassigned: !!agentId });
});

// ---------------------------------------------------------------------------

app.listen(PORT, () => console.log(`SwiftShip running at http://localhost:${PORT}`));
*/
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { db, initDb } from './db.js';

const app = express();
const PORT = process.env.PORT || 4000;
const SECRET = process.env.JWT_SECRET || 'development-only-secret';

app.use(cors());
app.use(express.json());
app.use(morgan('dev'));
app.use(express.static('public'));

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Auth middleware
// ---------------------------------------------------------------------------

const auth = (roles = []) => (req, res, next) => {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const u = jwt.verify(token, SECRET);

    if (roles.length && !roles.includes(u.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    req.user = u;
    next();
  } catch {
    return res.status(401).json({ error: 'Authentication required' });
  }
};

// ---------------------------------------------------------------------------
// Zone detection
// ---------------------------------------------------------------------------

async function zoneFor(pin) {
  const postalCode = String(pin || '').trim();
  if (!/^\d{6}$/.test(postalCode)) return null;

  const assigned = await db
    .prepare('SELECT z.* FROM areas a JOIN zones z ON z.id = a.zone_id WHERE a.postal_code = ? AND z.active = 1')
    .get(postalCode);

  if (assigned) return assigned;

  // Graceful serviceability fallback: group new Indian postal codes by their
  // first three digits. Admins can later replace this automatic mapping in Configuration.
  const region = `Postal Region ${postalCode.slice(0, 3)}`;
  let zone = await db.prepare('SELECT * FROM zones WHERE name = ?').get(region);

  if (!zone) {
    const id = nanoid();
    await db
      .prepare('INSERT INTO zones (id, name, description, active) VALUES (?, ?, ?, 1)')
      .run(id, region, 'Automatically created from postal-code region');
    zone = { id, name: region, description: 'Automatically created from postal-code region', active: 1 };
  }

  await db
    .prepare('INSERT INTO areas (id, name, postal_code, zone_id) VALUES (?, ?, ?, ?) ON CONFLICT (postal_code) DO NOTHING')
    .run(nanoid(), `Auto-mapped ${postalCode}`, postalCode, zone.id);

  return zone;
}

// ---------------------------------------------------------------------------
// Rate calculation engine
// ---------------------------------------------------------------------------

async function quote(input) {
  const pickup = await zoneFor(input.pickupPostalCode);
  const drop = await zoneFor(input.dropPostalCode);

  if (!pickup || !drop) {
    throw Error('Pickup or drop postal code is not assigned to an active zone');
  }

  // Volumetric weight uses the industry-standard divisor of 5000.
  const volumetric = (+input.lengthCm * +input.breadthCm * +input.heightCm) / 5000;
  const billable = Math.max(+input.actualWeight, volumetric);

  // Same zone on both ends = INTRA pricing, otherwise INTER.
  const kind = pickup.id === drop.id ? 'INTRA' : 'INTER';

  const card = await db
    .prepare('SELECT * FROM rate_cards WHERE service_type = ? AND rate_kind = ? AND active = 1')
    .get(input.orderType, kind);

  if (!card) throw Error('No active rate card found');

  // Base price covers up to base_weight; any excess is billed exactly
  // (no rounding up to the next whole kg).
  const freight = card.base_price + Math.max(0, billable - card.base_weight) * card.additional_price_per_kg;

  const cod = input.paymentType === 'COD'
    ? (await db.prepare('SELECT amount FROM cod_surcharges WHERE service_type = ? AND active = 1').get(input.orderType))?.amount || 0
    : 0;

  return {
    pickupZone: pickup,
    dropZone: drop,
    volumetricWeight: +volumetric.toFixed(2),
    billableWeight: +billable.toFixed(2),
    rateKind: kind,
    freight: +freight.toFixed(2),
    codSurcharge: cod,
    total: +(freight + cod).toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// Tracking events (immutable audit log)
// ---------------------------------------------------------------------------

async function event(orderId, status, note, actor) {
  await db
    .prepare('INSERT INTO tracking_events (order_id, status, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(orderId, status, note, actor, now());
}

// ---------------------------------------------------------------------------
// Notification delivery (Email via Resend, SMS via Twilio)
// ---------------------------------------------------------------------------

async function deliverNotification(id, channel, recipient, subject, body) {
  try {
    if (channel === 'EMAIL' && process.env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [recipient], subject, text: body }),
      });

      if (!r.ok) throw Error(await r.text());
      await db.prepare("UPDATE notifications SET status='SENT' WHERE id=?").run(id);
      return;
    }

    if (channel === 'SMS' && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) {
      const authHeader = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const bodyData = new URLSearchParams({
        To: recipient,
        From: process.env.TWILIO_FROM_NUMBER,
        Body: body,
      });

      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: bodyData,
      });

      if (!r.ok) throw Error(await r.text());
      await db.prepare("UPDATE notifications SET status='SENT' WHERE id=?").run(id);
      return;
    }

    // No provider configured — leave the message queued so it's visible for local/dev testing.
    await db.prepare("UPDATE notifications SET status='QUEUED' WHERE id=?").run(id);
  } catch (error) {
    console.error(`Notification delivery failed (${channel}):`, error.message);
    await db.prepare("UPDATE notifications SET status='FAILED' WHERE id=?").run(id);
  }
}

async function notify(order) {
  const customer = await db.prepare('SELECT * FROM users WHERE id = ?').get(order.customer_id);
  if (!customer) return;

  const state = order.status.replaceAll('_', ' ');
  const text = `SwiftShip: ${order.tracking_no} is now ${state}. Track your delivery in the SwiftShip app.`;

  // RETURNING id is required in Postgres to get the new row's id back
  // (better-sqlite3 did this automatically via lastInsertRowid).
  const email = await db
    .prepare('INSERT INTO notifications (order_id, channel, recipient, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .run(order.id, 'EMAIL', customer.email, `Delivery update: ${order.tracking_no}`, text, 'QUEUED', now());

  void deliverNotification(email.lastInsertRowid, 'EMAIL', customer.email, `Delivery update: ${order.tracking_no}`, text);

  if (customer.phone) {
    const sms = await db
      .prepare('INSERT INTO notifications (order_id, channel, recipient, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
      .run(order.id, 'SMS', customer.phone, text, 'QUEUED', now());

    void deliverNotification(sms.lastInsertRowid, 'SMS', customer.phone, null, text);
  }
}

// ---------------------------------------------------------------------------
// Auto-assignment: prefer an available agent in the pickup zone,
// then fall back to whoever has the lowest active workload.
// ---------------------------------------------------------------------------

async function autoAssign(order, actor) {
  const agent = await db
    .prepare('SELECT * FROM agents WHERE available = 1 ORDER BY CASE WHEN zone_id = ? THEN 0 ELSE 1 END, active_orders ASC LIMIT 1')
    .get(order.pickup_zone_id);

  if (!agent) return null;

  await db.prepare('UPDATE orders SET assigned_agent_id = ?, updated_at = ? WHERE id = ?').run(agent.user_id, now(), order.id);
  await db.prepare('UPDATE agents SET active_orders = active_orders + 1 WHERE user_id = ?').run(agent.user_id);
  await event(order.id, 'ASSIGNED', 'Delivery agent assigned automatically', actor);

  return agent.user_id;
}

// ---------------------------------------------------------------------------
// Auth routes
// ---------------------------------------------------------------------------

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password, phone } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email and password are required' });
  }

  try {
    const id = nanoid();
    await db
      .prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, email, bcrypt.hashSync(password, 10), 'CUSTOMER', phone || null, now());
    res.status(201).json({ id, email });
  } catch {
    return res.status(409).json({ error: 'Email already exists' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const u = await db.prepare('SELECT * FROM users WHERE email = ?').get(req.body.email);

  if (!u || !bcrypt.compareSync(req.body.password, u.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  res.json({
    token: jwt.sign({ id: u.id, role: u.role, name: u.name }, SECRET, { expiresIn: '8h' }),
    user: { id: u.id, name: u.name, email: u.email, role: u.role },
  });
});

// ---------------------------------------------------------------------------
// Configuration (zones, areas, rate cards, COD surcharges)
// ---------------------------------------------------------------------------

app.get('/api/config', auth(), async (req, res) => {
  res.json({
    zones: await db.prepare('SELECT * FROM zones WHERE active = 1').all(),
    areas: await db.prepare('SELECT * FROM areas').all(),
    rateCards: await db.prepare('SELECT * FROM rate_cards').all(),
    codSurcharges: await db.prepare('SELECT * FROM cod_surcharges').all(),
  });
});

app.post('/api/admin/zones', auth(['ADMIN']), async (req, res) => {
  const id = nanoid();
  try {
    await db
      .prepare('INSERT INTO zones (id, name, description, active) VALUES (?, ?, ?, 1)')
      .run(id, req.body.name, req.body.description || null);
    res.status(201).json({ id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/admin/areas', auth(['ADMIN']), async (req, res) => {
  const id = nanoid();
  try {
    await db.prepare('INSERT INTO areas VALUES (?, ?, ?, ?)').run(id, req.body.name, req.body.postalCode, req.body.zoneId);
    res.status(201).json({ id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/admin/areas/:id', auth(['ADMIN']), async (req, res) => {
  try {
    const r = req.body;
    const changed = await db
      .prepare('UPDATE areas SET name = ?, postal_code = ?, zone_id = ? WHERE id = ?')
      .run(r.name, r.postalCode, r.zoneId, req.params.id);

    if (!changed.changes) return res.sendStatus(404);
    res.json({ updated: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/admin/rate-cards/:id', auth(['ADMIN']), async (req, res) => {
  const r = req.body;
  const changed = await db
    .prepare('UPDATE rate_cards SET base_weight = ?, base_price = ?, additional_price_per_kg = ?, active = ? WHERE id = ?')
    .run(r.baseWeight, r.basePrice, r.additionalPricePerKg, r.active === false ? 0 : 1, req.params.id);

  if (!changed.changes) return res.sendStatus(404);
  res.json({ updated: true });
});

app.put('/api/admin/cod-surcharges/:serviceType', auth(['ADMIN']), async (req, res) => {
  const changed = await db
    .prepare('UPDATE cod_surcharges SET amount = ?, active = ? WHERE service_type = ?')
    .run(req.body.amount, req.body.active === false ? 0 : 1, req.params.serviceType);

  if (!changed.changes) return res.sendStatus(404);
  res.json({ updated: true });
});

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

app.post('/api/quotes', auth(), async (req, res) => {
  try {
    res.json(await quote(req.body));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

app.post('/api/orders', auth(), async (req, res) => {
  try {
    const x = req.body;

    // Customers create orders for themselves; admins can create on behalf of
    // a specified customer, or default to the earliest-registered customer.
    let customerId = req.user.role === 'CUSTOMER' ? req.user.id : x.customerId;
    if (!customerId && req.user.role === 'ADMIN') {
      customerId = (await db.prepare("SELECT id FROM users WHERE role='CUSTOMER' ORDER BY created_at LIMIT 1").get())?.id;
    }
    if (!customerId) return res.status(400).json({ error: 'Customer account required' });

    const q = await quote(x);
    const id = nanoid();
    const tracking = `SS-${Date.now().toString().slice(-8)}`;

    await db.prepare(`INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id,
      tracking,
      customerId,
      req.user.id,
      x.pickupAddress,
      x.pickupPostalCode,
      x.dropAddress,
      x.dropPostalCode,
      q.pickupZone.id,
      q.dropZone.id,
      x.lengthCm,
      x.breadthCm,
      x.heightCm,
      x.actualWeight,
      q.billableWeight,
      x.orderType,
      x.paymentType,
      q.total,
      'CREATED',
      null,
      x.scheduledDate || null,
      null,
      now(),
      now()
    );

    await event(id, 'CREATED', 'Order created and pricing confirmed', req.user.id);

    const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    await notify(o);

    res.status(201).json({ ...o, quote: q });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/orders', auth(), async (req, res) => {
  let sql = `
    SELECT o.*, c.name customer_name, a.name agent_name, pz.name pickup_zone, dz.name drop_zone
    FROM orders o
    JOIN users c ON c.id = o.customer_id
    LEFT JOIN users a ON a.id = o.assigned_agent_id
    LEFT JOIN zones pz ON pz.id = o.pickup_zone_id
    LEFT JOIN zones dz ON dz.id = o.drop_zone_id
    WHERE 1=1
  `;
  const args = [];

  // Scope results to the caller's role.
  if (req.user.role === 'CUSTOMER') {
    sql += ' AND o.customer_id = ?';
    args.push(req.user.id);
  }
  if (req.user.role === 'AGENT') {
    sql += ' AND o.assigned_agent_id = ?';
    args.push(req.user.id);
  }

  // Optional filters.
  for (const [key, col] of [['status', 'o.status'], ['agentId', 'o.assigned_agent_id'], ['zoneId', 'o.pickup_zone_id']]) {
    if (req.query[key]) {
      sql += ` AND ${col} = ?`;
      args.push(req.query[key]);
    }
  }

  res.json(await db.prepare(sql + ' ORDER BY o.created_at DESC').all(...args));
});

app.get('/api/orders/:id', auth(), async (req, res) => {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);
  if (req.user.role === 'CUSTOMER' && o.customer_id !== req.user.id) return res.sendStatus(403);

  res.json({
    ...o,
    events: await db
      .prepare('SELECT e.*, u.name actor_name FROM tracking_events e LEFT JOIN users u ON u.id = e.actor_id WHERE order_id = ? ORDER BY created_at')
      .all(o.id),
  });
});

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

app.get('/api/agents', auth(['ADMIN']), async (req, res) => {
  res.json(
    await db
      .prepare(`
        SELECT u.id, u.name, u.email, a.zone_id, a.latitude, a.longitude, a.available, a.active_orders, z.name zone_name
        FROM agents a
        JOIN users u ON u.id = a.user_id
        LEFT JOIN zones z ON z.id = a.zone_id
      `)
      .all()
  );
});

app.get('/api/agents/me', auth(['AGENT']), async (req, res) => {
  const agent = await db
    .prepare(`
      SELECT u.id, u.name, u.email, a.zone_id, a.latitude, a.longitude, a.available, a.active_orders, z.name zone_name
      FROM agents a
      JOIN users u ON u.id = a.user_id
      LEFT JOIN zones z ON z.id = a.zone_id
      WHERE a.user_id = ?
    `)
    .get(req.user.id);

  if (!agent) return res.status(404).json({ error: 'Agent record not found' });
  res.json(agent);
});

app.patch('/api/agents/me/availability', auth(['AGENT']), async (req, res) => {
  await db
    .prepare('UPDATE agents SET available = ?, latitude = COALESCE(?, latitude), longitude = COALESCE(?, longitude) WHERE user_id = ?')
    .run(req.body.available ? 1 : 0, req.body.latitude ?? null, req.body.longitude ?? null, req.user.id);
  res.json({ updated: true });
});

// ---------------------------------------------------------------------------
// Assignment
// ---------------------------------------------------------------------------

app.post('/api/orders/:id/assign', auth(['ADMIN']), async (req, res) => {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);

  let agentId = req.body.agentId;

  if (agentId && !(await db.prepare('SELECT 1 FROM agents WHERE user_id = ? AND available = 1').get(agentId))) {
    return res.status(409).json({ error: 'Selected delivery agent is unavailable' });
  }

  if (!agentId) agentId = await autoAssign(o, req.user.id);
  if (!agentId) return res.status(409).json({ error: 'No available delivery agent' });

  // Manual assignment path: autoAssign() already persists everything itself,
  // so only apply the update here when an explicit agentId was provided.
  if (req.body.agentId) {
    await db.prepare('UPDATE orders SET assigned_agent_id = ?, updated_at = ? WHERE id = ?').run(agentId, now(), o.id);
    await db.prepare('UPDATE agents SET active_orders = active_orders + 1 WHERE user_id = ?').run(agentId);
    await event(o.id, 'ASSIGNED', 'Delivery agent assigned manually', req.user.id);
  }

  res.json(await db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id));
});

// ---------------------------------------------------------------------------
// Status updates
// ---------------------------------------------------------------------------

const allowed = ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED'];

app.patch('/api/orders/:id/status', auth(['ADMIN', 'AGENT']), async (req, res) => {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);
  if (req.user.role === 'AGENT' && o.assigned_agent_id !== req.user.id) return res.sendStatus(403);
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Invalid delivery status' });

  await db
    .prepare('UPDATE orders SET status = ?, failed_reason = ?, updated_at = ? WHERE id = ?')
    .run(req.body.status, req.body.reason || null, now(), o.id);

  // Free up the agent's workload once a delivery reaches a terminal state.
  const wasOpen = !['DELIVERED', 'FAILED'].includes(o.status);
  const nowClosed = ['DELIVERED', 'FAILED'].includes(req.body.status);
  if (wasOpen && nowClosed && o.assigned_agent_id) {
    await db.prepare('UPDATE agents SET active_orders = MAX(0, active_orders - 1) WHERE user_id = ?').run(o.assigned_agent_id);
  }

  await event(o.id, req.body.status, req.body.note || req.body.reason || null, req.user.id);

  const updated = await db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  await notify(updated);
  res.json(updated);
});

// ---------------------------------------------------------------------------
// Reschedule (failed deliveries only)
// ---------------------------------------------------------------------------

app.post('/api/orders/:id/reschedule', auth(['CUSTOMER', 'ADMIN']), async (req, res) => {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.sendStatus(404);
  if (req.user.role === 'CUSTOMER' && o.customer_id !== req.user.id) return res.sendStatus(403);
  if (o.status !== 'FAILED') return res.status(400).json({ error: 'Only failed orders can be rescheduled' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body.scheduledDate || '')) {
    return res.status(400).json({ error: 'A new delivery date is required (YYYY-MM-DD)' });
  }

  // Clear the previous agent so a fresh assignment picks a suitable, available agent.
  await db
    .prepare('UPDATE orders SET status = ?, scheduled_date = ?, assigned_agent_id = NULL, updated_at = ? WHERE id = ?')
    .run('RESCHEDULED', req.body.scheduledDate, now(), o.id);

  await event(o.id, 'RESCHEDULED', `Customer rescheduled for ${req.body.scheduledDate}`, req.user.id);

  const refreshed = await db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  const agentId = await autoAssign(refreshed, req.user.id);
  const updated = await db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);

  await notify(updated);
  res.json({ ...updated, reassigned: !!agentId });
});

// ---------------------------------------------------------------------------
// Startup: create schema (if needed), then start listening.
// ---------------------------------------------------------------------------

async function main() {
  await initDb();
  app.listen(PORT, () => console.log(`SwiftShip running at http://localhost:${PORT}`));
}

main().catch((err) => {
  console.error('Failed to start SwiftShip:', err);
  process.exit(1);
});