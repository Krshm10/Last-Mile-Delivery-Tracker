/*import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import { db } from './db.js';

const now = new Date().toISOString();

const addUser = (name, email, role, phone) => {
  const existing = db
    .prepare('SELECT id FROM users WHERE email=?')
    .get(email);

  if (existing) {
    return existing.id;
  }

  const id = nanoid();

  db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?,?)').run(
    id,
    name,
    email,
    bcrypt.hashSync('Demo@123', 10),
    role,
    phone,
    now
  );

  return id;
};

const admin = addUser(
  'Operations Admin',
  'admin@swiftship.demo',
  'ADMIN',
  '+919000000001'
);

const customer = addUser(
  'Aarav Mehta',
  'customer@swiftship.demo',
  'CUSTOMER',
  '+919000000002'
);

const agents = [
  ['Rohan Kumar', 'agent1@swiftship.demo', '+919000000003'],
  ['Priya Singh', 'agent2@swiftship.demo', '+919000000004'],
  ['Vikram Rao', 'agent3@swiftship.demo', '+919000000005'],
  ['Neha Patel', 'agent4@swiftship.demo', '+919000000006'],
  ['Imran Khan', 'agent5@swiftship.demo', '+919000000007'],
  ['Kavya Nair', 'agent6@swiftship.demo', '+919000000008'],
  ['Ananya Iyer', 'agent7@swiftship.demo', '+919000000009'],
  ['Siddharth Shah', 'agent8@swiftship.demo', '+919000000010'],
  ['Meera Reddy', 'agent9@swiftship.demo', '+919000000011'],
  ['Arjun Das', 'agent10@swiftship.demo', '+919000000012'],
  ['Divya Menon', 'agent11@swiftship.demo', '+919000000013'],
  ['Rahul Joshi', 'agent12@swiftship.demo', '+919000000014'],
  ['Riya Shah', 'agent13@swiftship.demo', '+919000000015']
].map(([name, email, phone]) =>
  addUser(name, email, 'AGENT', phone)
);

const zone = (name, desc) => {
  let z = db
    .prepare('SELECT id FROM zones WHERE name=?')
    .get(name);

  if (z) {
    return z.id;
  }

  const id = nanoid();

  db.prepare('INSERT INTO zones VALUES (?,?,?,1)').run(
    id,
    name,
    desc
  );

  return id;
};

const south = zone(
  'South Delhi',
  'Delhi south cluster'
);

const north = zone(
  'North Delhi',
  'Delhi north cluster'
);

const gurgaon = zone(
  'Gurgaon',
  'Gurgaon cluster'
);

const mumbai = zone(
  'Mumbai',
  'Mumbai service cluster'
);

const bengaluru = zone(
  'Bengaluru',
  'Bengaluru service cluster'
);

const hyderabad = zone(
  'Hyderabad',
  'Hyderabad service cluster'
);

const chennai = zone(
  'Chennai',
  'Chennai service cluster'
);

const pune = zone(
  'Pune',
  'Pune service cluster'
);

const kolkata = zone(
  'Kolkata',
  'Kolkata service cluster'
);

const ahmedabad = zone(
  'Ahmedabad',
  'Ahmedabad service cluster'
);

for (const [name, pin, z] of [
  ['Saket', '110017', south],
  ['Hauz Khas', '110016', south],
  ['Rohini', '110085', north],
  ['Pitampura', '110034', north],
  ['DLF Phase 3', '122002', gurgaon],
  ['Sector 56', '122011', gurgaon],
  ['Fort', '400001', mumbai],
  ['Andheri', '400053', mumbai],
  ['MG Road', '560001', bengaluru],
  ['Indiranagar', '560038', bengaluru],
  ['Begumpet', '500016', hyderabad],
  ['Hitech City', '500081', hyderabad],
  ['T Nagar', '600017', chennai],
  ['Pune Camp', '411001', pune],
  ['Park Street', '700016', kolkata],
  ['Navrangpura', '380009', ahmedabad]
]) {
  db.prepare(
    'INSERT OR IGNORE INTO areas VALUES (?,?,?,?)'
  ).run(
    nanoid(),
    name,
    pin,
    z
  );
}

for (const [type, kind, base, extra] of [
  ['B2C', 'INTRA', 55, 18],
  ['B2C', 'INTER', 85, 25],
  ['B2B', 'INTRA', 45, 14],
  ['B2B', 'INTER', 70, 20]
]) {
  db.prepare(
    'INSERT OR IGNORE INTO rate_cards VALUES (?,?,?,?,?,?,1)'
  ).run(
    nanoid(),
    type,
    kind,
    1,
    base,
    extra
  );
}

for (const [type, amount] of [
  ['B2C', 35],
  ['B2B', 20]
]) {
  db.prepare(
    'INSERT OR IGNORE INTO cod_surcharges (id,service_type,amount,active) VALUES (?,?,?,1)'
  ).run(
    nanoid(),
    type,
    amount
  );
}

for (const [id, z, lat, lng] of [
  [agents[0], south, 28.529, 77.219],
  [agents[1], gurgaon, 28.421, 77.073],
  [agents[2], north, 28.704, 77.102],
  [agents[3], south, 28.544, 77.205],
  [agents[4], gurgaon, 28.435, 77.091],
  [agents[5], north, 28.723, 77.122],
  [agents[6], mumbai, 19.076, 72.878],
  [agents[7], bengaluru, 12.972, 77.594],
  [agents[8], hyderabad, 17.385, 78.487],
  [agents[9], chennai, 13.083, 80.271],
  [agents[10], pune, 18.520, 73.857],
  [agents[11], kolkata, 22.573, 88.363],
  [agents[12], ahmedabad, 23.022, 72.571]
]) {
  db.prepare(
    'INSERT OR IGNORE INTO agents VALUES (?,?,?,?,?,0)'
  ).run(
    id,
    z,
    lat,
    lng,
    1
  );
}

const demoOrder = (
  tracking,
  pickup,
  pin1,
  drop,
  pin2,
  status,
  agentId = null
) => {
  if (
    db
      .prepare('SELECT id FROM orders WHERE tracking_no=?')
      .get(tracking)
  ) {
    return;
  }

  const id = nanoid();

  const pz = db
    .prepare(
      'SELECT zone_id FROM areas WHERE postal_code=?'
    )
    .get(pin1).zone_id;

  const dz = db
    .prepare(
      'SELECT zone_id FROM areas WHERE postal_code=?'
    )
    .get(pin2).zone_id;

  const created = now;

  db.prepare(
    'INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(
    id,
    tracking,
    customer,
    admin,
    pickup,
    pin1,
    drop,
    pin2,
    pz,
    dz,
    30,
    20,
    15,
    2,
    2,
    'B2C',
    'PREPAID',
    85,
    status,
    agentId,
    null,
    null,
    created,
    created
  );

  db.prepare(
    'INSERT INTO tracking_events (order_id,status,note,actor_id,created_at) VALUES (?,?,?,?,?)'
  ).run(
    id,
    'CREATED',
    'Demo order created',
    admin,
    created
  );

  if (agentId) {
    db.prepare(
      'INSERT INTO tracking_events (order_id,status,note,actor_id,created_at) VALUES (?,?,?,?,?)'
    ).run(
      id,
      'ASSIGNED',
      'Assigned to delivery agent',
      admin,
      created
    );
  }

  if (status === 'DELIVERED') {
    db.prepare(
      'INSERT INTO tracking_events (order_id,status,note,actor_id,created_at) VALUES (?,?,?,?,?)'
    ).run(
      id,
      'DELIVERED',
      'Delivered successfully',
      agentId || admin,
      created
    );
  }
};

demoOrder(
  'SS-DEMO-1001',
  'Saket',
  '110017',
  'DLF Phase 3',
  '122002',
  'CREATED'
);

demoOrder(
  'SS-DEMO-1002',
  'Hauz Khas',
  '110016',
  'Saket',
  '110017',
  'PICKED_UP',
  agents[0]
);

demoOrder(
  'SS-DEMO-1003',
  'Rohini',
  '110085',
  'Pitampura',
  '110034',
  'DELIVERED',
  agents[2]
);

demoOrder(
  'SS-DEMO-1004',
  'DLF Phase 3',
  '122002',
  'Sector 56',
  '122011',
  'DELIVERED',
  agents[1]
);

console.log(
  'Seed complete. Register a new customer in the app, or use admin@swiftship.demo / Demo@123. Demo agents: agent1@swiftship.demo through agent13@swiftship.demo / Demo@123'
);
*/
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import { db, initDb } from './db.js';
const now = new Date().toISOString();

// ---------------------------------------------------------------------------
// Users: one admin, one demo customer, thirteen delivery agents.
// ---------------------------------------------------------------------------

async function addUser(name, email, role, phone) {
  const existing = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return existing.id;

  const id = nanoid();
  await db
    .prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, name, email, bcrypt.hashSync('Demo@123', 10), role, phone, now);

  return id;
}

async function zone(name, desc) {
  const existing = await db.prepare('SELECT id FROM zones WHERE name = ?').get(name);
  if (existing) return existing.id;

  const id = nanoid();
  await db.prepare('INSERT INTO zones VALUES (?, ?, ?, 1)').run(id, name, desc);
  return id;
}

async function main() {
  await initDb();

  const admin = await addUser('Operations Admin', 'admin@swiftship.demo', 'ADMIN', '+919000000001');
  const customer = await addUser('Aarav Mehta', 'customer@swiftship.demo', 'CUSTOMER', '+919000000002');

  const agentSeeds = [
    ['Rohan Kumar', 'agent1@swiftship.demo', '+919000000003'],
    ['Priya Singh', 'agent2@swiftship.demo', '+919000000004'],
    ['Vikram Rao', 'agent3@swiftship.demo', '+919000000005'],
    ['Neha Patel', 'agent4@swiftship.demo', '+919000000006'],
    ['Imran Khan', 'agent5@swiftship.demo', '+919000000007'],
    ['Kavya Nair', 'agent6@swiftship.demo', '+919000000008'],
    ['Ananya Iyer', 'agent7@swiftship.demo', '+919000000009'],
    ['Siddharth Shah', 'agent8@swiftship.demo', '+919000000010'],
    ['Meera Reddy', 'agent9@swiftship.demo', '+919000000011'],
    ['Arjun Das', 'agent10@swiftship.demo', '+919000000012'],
    ['Divya Menon', 'agent11@swiftship.demo', '+919000000013'],
    ['Rahul Joshi', 'agent12@swiftship.demo', '+919000000014'],
    ['Riya Shah', 'agent13@swiftship.demo', '+919000000015'],
  ];

  const agents = [];
  for (const [name, email, phone] of agentSeeds) {
    agents.push(await addUser(name, email, 'AGENT', phone));
  }

  // -------------------------------------------------------------------------
  // Zones + areas
  // -------------------------------------------------------------------------

  const south = await zone('South Delhi', 'Delhi south cluster');
  const north = await zone('North Delhi', 'Delhi north cluster');
  const gurgaon = await zone('Gurgaon', 'Gurgaon cluster');
  const mumbai = await zone('Mumbai', 'Mumbai service cluster');
  const bengaluru = await zone('Bengaluru', 'Bengaluru service cluster');
  const hyderabad = await zone('Hyderabad', 'Hyderabad service cluster');
  const chennai = await zone('Chennai', 'Chennai service cluster');
  const pune = await zone('Pune', 'Pune service cluster');
  const kolkata = await zone('Kolkata', 'Kolkata service cluster');
  const ahmedabad = await zone('Ahmedabad', 'Ahmedabad service cluster');

  const areaSeeds = [
    ['Saket', '110017', south],
    ['Hauz Khas', '110016', south],
    ['Rohini', '110085', north],
    ['Pitampura', '110034', north],
    ['DLF Phase 3', '122002', gurgaon],
    ['Sector 56', '122011', gurgaon],
    ['Fort', '400001', mumbai],
    ['Andheri', '400053', mumbai],
    ['MG Road', '560001', bengaluru],
    ['Indiranagar', '560038', bengaluru],
    ['Begumpet', '500016', hyderabad],
    ['Hitech City', '500081', hyderabad],
    ['T Nagar', '600017', chennai],
    ['Pune Camp', '411001', pune],
    ['Park Street', '700016', kolkata],
    ['Navrangpura', '380009', ahmedabad],
  ];

  for (const [name, pin, z] of areaSeeds) {
    await db
      .prepare('INSERT INTO areas VALUES (?, ?, ?, ?) ON CONFLICT (postal_code) DO NOTHING')
      .run(nanoid(), name, pin, z);
  }

  // -------------------------------------------------------------------------
  // Rate cards
  // -------------------------------------------------------------------------

  const rateCardSeeds = [
    ['B2C', 'INTRA', 55, 18],
    ['B2C', 'INTER', 85, 25],
    ['B2B', 'INTRA', 45, 14],
    ['B2B', 'INTER', 70, 20],
  ];

  for (const [type, kind, base, extra] of rateCardSeeds) {
    await db
      .prepare('INSERT INTO rate_cards VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT (service_type, rate_kind) DO NOTHING')
      .run(nanoid(), type, kind, 1, base, extra);
  }

  // -------------------------------------------------------------------------
  // COD surcharges
  // -------------------------------------------------------------------------

  const codSurchargeSeeds = [
    ['B2C', 35],
    ['B2B', 20],
  ];

  for (const [type, amount] of codSurchargeSeeds) {
    await db
      .prepare('INSERT INTO cod_surcharges (id, service_type, amount, active) VALUES (?, ?, ?, 1) ON CONFLICT (service_type) DO NOTHING')
      .run(nanoid(), type, amount);
  }

  // -------------------------------------------------------------------------
  // Agent availability, home zone and starting coordinates
  // -------------------------------------------------------------------------

  const agentLocationSeeds = [
    [agents[0], south, 28.529, 77.219],
    [agents[1], gurgaon, 28.421, 77.073],
    [agents[2], north, 28.704, 77.102],
    [agents[3], south, 28.544, 77.205],
    [agents[4], gurgaon, 28.435, 77.091],
    [agents[5], north, 28.723, 77.122],
    [agents[6], mumbai, 19.076, 72.878],
    [agents[7], bengaluru, 12.972, 77.594],
    [agents[8], hyderabad, 17.385, 78.487],
    [agents[9], chennai, 13.083, 80.271],
    [agents[10], pune, 18.520, 73.857],
    [agents[11], kolkata, 22.573, 88.363],
    [agents[12], ahmedabad, 23.022, 72.571],
  ];

  for (const [id, z, lat, lng] of agentLocationSeeds) {
    await db.prepare('INSERT INTO agents VALUES (?, ?, ?, ?, ?, 0) ON CONFLICT (user_id) DO NOTHING').run(id, z, lat, lng, 1);
  }

  // -------------------------------------------------------------------------
  // Demo orders covering each stage of the delivery lifecycle
  // -------------------------------------------------------------------------

  async function demoOrder(tracking, pickup, pin1, drop, pin2, status, agentId = null) {
    if (await db.prepare('SELECT id FROM orders WHERE tracking_no = ?').get(tracking)) return;

    const id = nanoid();
    const pz = (await db.prepare('SELECT zone_id FROM areas WHERE postal_code = ?').get(pin1)).zone_id;
    const dz = (await db.prepare('SELECT zone_id FROM areas WHERE postal_code = ?').get(pin2)).zone_id;
    const created = now;

    await db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, tracking, customer, admin,
      pickup, pin1, drop, pin2,
      pz, dz,
      30, 20, 15, 2, 2,
      'B2C', 'PREPAID', 85,
      status, agentId, null, null,
      created, created
    );

    await db
      .prepare('INSERT INTO tracking_events (order_id, status, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, 'CREATED', 'Demo order created', admin, created);

    if (agentId) {
      await db
        .prepare('INSERT INTO tracking_events (order_id, status, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, 'ASSIGNED', 'Assigned to delivery agent', admin, created);
    }

    if (status === 'DELIVERED') {
      await db
        .prepare('INSERT INTO tracking_events (order_id, status, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, 'DELIVERED', 'Delivered successfully', agentId || admin, created);
    }
  }

  await demoOrder('SS-DEMO-1001', 'Saket', '110017', 'DLF Phase 3', '122002', 'CREATED');
  await demoOrder('SS-DEMO-1002', 'Hauz Khas', '110016', 'Saket', '110017', 'PICKED_UP', agents[0]);
  await demoOrder('SS-DEMO-1003', 'Rohini', '110085', 'Pitampura', '110034', 'DELIVERED', agents[2]);
  await demoOrder('SS-DEMO-1004', 'DLF Phase 3', '122002', 'Sector 56', '122011', 'DELIVERED', agents[1]);

  console.log(
    'Seed complete. Register a new customer in the app, or use admin@swiftship.demo / Demo@123. ' +
    'Demo agents: agent1@swiftship.demo through agent13@swiftship.demo / Demo@123'
  );

  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});