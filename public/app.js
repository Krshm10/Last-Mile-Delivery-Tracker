const API = '/api';

let token = localStorage.token;
let user = JSON.parse(localStorage.user || 'null');
let orders = [];
let cfg = {};
let view = 'overview';

const $ = (s) => document.querySelector(s);

const api = async (p, o = {}) => {
  const r = await fetch(API + p, {
    ...o,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...o.headers
    }
  });

  const d = await r.json();

  if (!r.ok) {
    throw Error(d.error || 'Request failed');
  }

  return d;
};

const tag = (s) =>
  `<span class="tag ${
    s === 'DELIVERED'
      ? 'delivered'
      : s === 'FAILED'
      ? 'failed'
      : s.includes('TRANSIT')
      ? 'transit'
      : ''
  }">${s.replaceAll('_', ' ')}</span>`;

const greeting = () => {
  const h = new Date().getHours();

  return h < 12
    ? 'Good morning'
    : h < 17
    ? 'Good afternoon'
    : h < 22
    ? 'Good evening'
    : 'Hello';
};


function login() {
  document.body.innerHTML = `
    <div class="login">
      <form class="loginbox" id="login">
        <h1>Swift<span style="color:#5d3df5">Ship</span></h1>

        <p class="sub">
          Sign in to manage your deliveries.
        </p>

        <label class="field">
          EMAIL
          <input
            required
            name="email"
            type="email"
            placeholder="you@example.com"
          >
        </label>

        <br>

        <label class="field">
          PASSWORD
          <input
            required
            name="password"
            type="password"
            placeholder="Your password"
          >
        </label>

        <div class="error"></div>

        <button
          class="btn"
          style="width:100%;margin-top:18px"
        >
          Sign in
        </button>

        <p
          class="sub"
          style="text-align:center"
        >
          New customer?
          <a href="#" id="showRegister">
            Create an account
          </a>
        </p>

        <div class="hint">
          <b>Account types</b><br>
          Customer: create your own account above.
          Agent: sign in with your admin-provided account.<br>

          Customer demo : customer@swiftshift.demo /Demo@123<br>
          Admin demo: admin@swiftship.demo / Demo@123<br>
          Agent demo: agent1@swiftship.demo / Demo@123

        </div>
      </form>
    </div>
  `;

  $('#login').onsubmit = async (e) => {
    e.preventDefault();

    try {
      const d = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify(
          Object.fromEntries(new FormData(e.target))
        )
      });

      token = d.token;
      user = d.user;

      localStorage.token = token;
      localStorage.user = JSON.stringify(user);

      await render();
    } catch (x) {
      $('.error').textContent = x.message;
    }
  };

  $('#showRegister').onclick = (e) => {
    e.preventDefault();
    register();
  };
}


function register() {
  document.body.innerHTML = `
    <div class="login">
      <form class="loginbox" id="register">
        <h1>Create your account</h1>

        <p class="sub">
          Register as a customer to place and track deliveries.
        </p>

        <label class="field">
          FULL NAME
          <input
            required
            name="name"
            placeholder="Your name"
          >
        </label>

        <br>

        <label class="field">
          EMAIL
          <input
            required
            name="email"
            type="email"
            placeholder="you@example.com"
          >
        </label>

        <br>

        <label class="field">
          PHONE
          <input
            name="phone"
            placeholder="+919876543210"
          >
        </label>

        <br>

        <label class="field">
          PASSWORD
          <input
            required
            name="password"
            type="password"
            minlength="6"
            placeholder="At least 6 characters"
          >
        </label>

        <div class="error"></div>

        <button
          class="btn"
          style="width:100%;margin-top:18px"
        >
          Register and sign in
        </button>

        <p
          class="sub"
          style="text-align:center"
        >
          Already registered?
          <a href="#" id="showLogin">
            Sign in
          </a>
        </p>
      </form>
    </div>
  `;

  $('#register').onsubmit = async (e) => {
    e.preventDefault();

    try {
      const data = Object.fromEntries(
        new FormData(e.target)
      );

      await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data)
      });

      const d = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: data.email,
          password: data.password
        })
      });

      token = d.token;
      user = d.user;

      localStorage.token = token;
      localStorage.user = JSON.stringify(user);

      await render();
    } catch (x) {
      $('.error').textContent = x.message;
    }
  };

  $('#showLogin').onclick = (e) => {
    e.preventDefault();
    login();
  };
}


const table = (x) => `
  <table class="table">
    <thead>
      <tr>
        <th>Tracking</th>
        <th>Route</th>
        <th>Type</th>
        <th>Status</th>
        <th>Charge</th>
      </tr>
    </thead>

    <tbody>
      ${
        x.map(
          (o) => `
            <tr class="order" data-id="${o.id}">
              <td>
                <b>${o.tracking_no}</b>
                <br>
                <span class="label">
                  ${new Date(o.created_at).toLocaleDateString()}
                </span>
              </td>

              <td>
                ${o.pickup_zone || '—'}
                →
                ${o.drop_zone || '—'}
              </td>

              <td>
                ${o.order_type} · ${o.payment_type}
              </td>

              <td>
                ${tag(o.status)}
              </td>

              <td>
                <b>₹${o.charge}</b>
              </td>
            </tr>
          `
        ).join('') ||
        '<tr><td colspan="5">No orders yet.</td></tr>'
      }
    </tbody>
  </table>
`;


function overview() {
  const active = orders.filter(
    (o) => !['DELIVERED', 'FAILED'].includes(o.status)
  ).length;

  const done = orders.filter(
    (o) => o.status === 'DELIVERED'
  ).length;

  const available = cfg.myAgent?.available;

  return `
    <div class="top">
      <div>
        <h1>
          ${
            user.role === 'AGENT'
              ? 'My delivery work'
              : `${greeting()}, ${user.name.split(' ')[0]}`
          }
        </h1>

        <div class="sub">
          ${
            user.role === 'CUSTOMER'
              ? 'Your completed deliveries and success rate appear here.'
              : user.role === 'AGENT'
              ? `You are currently <b>${
                  available ? 'available' : 'unavailable'
                }</b>. Open an assigned order and update it as you complete each step.`
              : 'Create orders, auto-assign agents, and monitor delivery outcomes.'
          }
        </div>
      </div>

      ${
        user.role !== 'AGENT'
          ? '<button class="btn" id="newOrder">+ Create order</button>'
          : `<button class="btn ${
              available ? 'warn' : 'ghost'
            }" id="availability">
              Mark ${available ? 'unavailable' : 'available'}
            </button>`
      }
    </div>

    <div class="cards">
      <div class="card">
        <div class="label">
          ${user.role === 'AGENT' ? 'My assigned' : 'Total shipments'}
        </div>

        <div class="metric">
          ${orders.length}
        </div>

        <div class="trend">
          Live records
        </div>
      </div>

      <div class="card">
        <div class="label">
          Active deliveries
        </div>

        <div class="metric">
          ${active}
        </div>

        <div class="trend">
          In progress
        </div>
      </div>

      <div class="card">
        <div class="label">
          Delivered / completed
        </div>

        <div class="metric">
          ${done}
        </div>

        <div class="trend">
          Successful deliveries
        </div>
      </div>

      <div class="card">
        <div class="label">
          Success rate
        </div>

        <div class="metric">
          ${orders.length ? Math.round((done / orders.length) * 100) : '—'}%
        </div>

        <div class="trend">
          Completed ÷ all orders
        </div>
      </div>
    </div>

    <div class="grid">
      <div class="panel">
        <h2>Recent orders</h2>
        ${table(orders.slice(0, 7))}
      </div>

      <div class="panel">
        <h2>What to do next</h2>

        ${
          user.role === 'AGENT'
            ? '<p class="sub">Open an order and select <b>Picked Up</b>, <b>In Transit</b>, <b>Out for Delivery</b>, then <b>Delivered</b>.</p>'
            : user.role === 'ADMIN'
            ? '<p class="sub">Open a created order, select <b>Auto-assign agent</b>, then agents can progress it to delivered.</p>'
            : '<p class="sub">Create an order, then watch its tracking timeline. A delivered status raises your success rate.</p>'
        }

        <button class="btn ghost" data-view="help">
          Open help guide
        </button>
      </div>
    </div>
  `;
}


function tracking() {
  return `
    <div class="top">
      <div>
        <h1>Tracking</h1>

        <div class="sub">
          Click a shipment to inspect its immutable delivery timeline.
        </div>
      </div>
    </div>

    <div class="panel">
      <h2>Shipment tracking</h2>

      ${
        orders
          .map(
            (o) => `
              <div class="route order" data-id="${o.id}">
                <span class="dot"></span>

                <div>
                  <b>${o.tracking_no}</b>
                  <br>

                  <span class="label">
                    ${o.pickup_address} → ${o.drop_address}
                  </span>
                </div>

                <small>
                  ${tag(o.status)}
                </small>
              </div>
            `
          )
          .join('') || '<p class="sub">No shipments to track.</p>'
      }
    </div>
  `;
}


function agents() {
  return `
    <div class="top">
      <div>
        <h1>Delivery agents</h1>

        <div class="sub">
          Six available demo agents are ready to receive auto-assigned orders.
        </div>
      </div>
    </div>

    <div class="panel">
      <table class="table">
        <thead>
          <tr>
            <th>Agent</th>
            <th>Zone</th>
            <th>Availability</th>
            <th>Active orders</th>
            <th>Location</th>
          </tr>
        </thead>

        <tbody>
          ${cfg.agents
            .map(
              (a) => `
                <tr>
                  <td>
                    <b>${a.name}</b>
                    <br>
                    <span class="label">
                      ${a.email}
                    </span>
                  </td>

                  <td>
                    ${a.zone_name || 'Unassigned'}
                  </td>

                  <td>
                    ${
                      a.available
                        ? '<span class="tag delivered">Available</span>'
                        : '<span class="tag failed">Unavailable</span>'
                    }
                  </td>

                  <td>
                    ${a.active_orders}
                  </td>

                  <td>
                    ${
                      a.latitude
                        ? `${a.latitude.toFixed(3)}, ${a.longitude.toFixed(3)}`
                        : 'Not shared'
                    }
                  </td>
                </tr>
              `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}


function settings() {
  const zones = cfg.zones
    .map(
      (z) => `
        <li>
          ${z.name}
          <span class="label">
            — ${z.description || 'No description'}
          </span>
        </li>
      `
    )
    .join('');

  const areas = cfg.areas
    .map(
      (a) => `
        <tr>
          <td>${a.postal_code}</td>
          <td>${a.name}</td>
          <td>
            ${
              cfg.zones.find((z) => z.id === a.zone_id)?.name ||
              '—'
            }
          </td>
          <td>
            <button
              class="btn ghost editArea"
              data-id="${a.id}"
            >
              Edit
            </button>
          </td>
        </tr>
      `
    )
    .join('');

  const rates = cfg.rateCards
    .map(
      (r) => `
        <tr>
          <td>${r.service_type}</td>
          <td>${r.rate_kind}</td>

          <td>
            <input
              class="rate"
              data-id="${r.id}"
              data-field="baseWeight"
              type="number"
              step=".1"
              value="${r.base_weight}"
            >
          </td>

          <td>
            ₹
            <input
              class="rate"
              data-id="${r.id}"
              data-field="basePrice"
              type="number"
              step=".01"
              value="${r.base_price}"
            >
          </td>

          <td>
            ₹
            <input
              class="rate"
              data-id="${r.id}"
              data-field="additionalPricePerKg"
              type="number"
              step=".01"
              value="${r.additional_price_per_kg}"
            >
          </td>

          <td>
            <button
              class="btn ghost saveRate"
              data-id="${r.id}"
            >
              Save
            </button>
          </td>
        </tr>
      `
    )
    .join('');

  return `
    <div class="top">
      <div>
        <h1>Configuration</h1>

        <div class="sub">
          Correct saved postal codes and control which zone prices a route uses.
        </div>
      </div>
    </div>

    <div class="grid">
      <div class="panel">
        <h2>Operational zones</h2>

        <ul
          class="label"
          style="line-height:2"
        >
          ${zones}
        </ul>

        <form class="form" id="zoneForm">
          <label class="field">
            ZONE NAME
            <input
              required
              name="name"
              placeholder="Hyderabad Central"
            >
          </label>

          <label class="field">
            DESCRIPTION
            <input
              name="description"
              placeholder="Optional"
            >
          </label>

          <button class="btn">
            Add zone
          </button>
        </form>
      </div>

      <div class="panel">
        <h2>Assign postal code</h2>

        <p class="sub">
          New valid postal codes auto-map by region; use this for a precise mapping.
        </p>

        <form class="form" id="areaForm">
          <label class="field">
            AREA NAME
            <input
              required
              name="name"
              placeholder="Begumpet"
            >
          </label>

          <label class="field">
            POSTAL CODE
            <input
              required
              name="postalCode"
              pattern="[0-9]{6}"
              placeholder="500016"
            >
          </label>

          <label class="field wide">
            ZONE

            <select required name="zoneId">
              ${cfg.zones
                .map(
                  (z) =>
                    `<option value="${z.id}">${z.name}</option>`
                )
                .join('')}
            </select>
          </label>

          <button class="btn">
            Assign area
          </button>
        </form>
      </div>
    </div>

    <div
      class="panel"
      style="margin-top:18px"
    >
      <h2>Saved postal-code areas</h2>

      <table class="table">
        <thead>
          <tr>
            <th>Postal code</th>
            <th>Area</th>
            <th>Zone</th>
            <th></th>
          </tr>
        </thead>

        <tbody>
          ${areas}
        </tbody>
      </table>
    </div>

    <div
      class="panel"
      style="margin-top:18px"
    >
      <h2>Rate cards</h2>

      <p class="sub">
        Changes apply to every new quote; existing orders retain their confirmed price.
      </p>

      <table class="table">
        <thead>
          <tr>
            <th>Service</th>
            <th>Route</th>
            <th>Base weight (kg)</th>
            <th>Base price</th>
            <th>Extra / kg</th>
            <th></th>
          </tr>
        </thead>

        <tbody>
          ${rates}
        </tbody>
      </table>
    </div>
  `;
}


function help() {
  let role =
    user.role === 'ADMIN'
      ? `
        <ol>
          <li>
            Go to <b>Orders</b> and open a CREATED shipment.
          </li>

          <li>
            Choose <b>Auto-assign agent</b>. The local-zone agent with the smallest workload is preferred.
          </li>

          <li>
            Sign out and log in as the assigned agent (see Delivery agents).
          </li>

          <li>
            Move the order through delivery statuses. Use Configuration to correct postal mappings.
          </li>
        </ol>
      `
      : user.role === 'AGENT'
      ? `
        <ol>
          <li>
            Orders shows only orders assigned to you.
          </li>

          <li>
            Open one order and use the next status button.
          </li>

          <li>
            Press Delivered only after completion; it updates the completed count and success rate.
          </li>

          <li>
            Toggle availability on Overview when you cannot take new work.
          </li>
        </ol>
      `
      : `
        <ol>
          <li>
            Create an order and calculate the charge before confirming.
          </li>

          <li>
            Orders and Tracking show only your own delivery records.
          </li>

          <li>
            Once an agent marks Delivered, your completed count and success rate update.
          </li>

          <li>
            If delivery fails, open the order and reschedule it.
          </li>
        </ol>
      `;

  return `
    <div class="top">
      <div>
        <h1>Help & workflow</h1>

        <div class="sub">
          A quick guide for your ${user.role.toLowerCase()} account.
        </div>
      </div>
    </div>

    <div class="panel">
      <h2>How to use SwiftShip</h2>

      ${role}

      <p class="sub">
        Customers should create their own account.
        One admin demo is retained for testing:
        admin@swiftship.demo / Demo@123.
        There are also twelve demo delivery agents,
        agent1@swiftship.demo through agent12@swiftship.demo,
        all with password Demo@123.
      </p>
    </div>
  `;
}


async function render() {
  if (!token) {
    return login();
  }

  [orders, cfg] = await Promise.all([
    api('/orders'),
    api('/config')
  ]);

  if (user.role === 'ADMIN') {
    cfg.agents = await api('/agents');
  }

  if (user.role === 'AGENT') {
    cfg.myAgent = await api('/agents/me');
  }

  const nav = [
    ['overview', '▦', 'Overview'],
    ['orders', '◫', 'Orders'],
    ['tracking', '◎', 'Tracking'],
    ...(user.role === 'ADMIN'
      ? [
          ['agents', '♙', 'Delivery agents'],
          ['config', '⚙', 'Configuration']
        ]
      : []),
    ['help', '?', 'Help']
  ];

  const body =
    view === 'overview'
      ? overview()
      : view === 'orders'
      ? `
        <div class="top">
          <div>
            <h1>Orders</h1>

            <div class="sub">
              ${
                user.role === 'AGENT'
                  ? 'Orders assigned to you.'
                  : 'Every shipment, charge and delivery state.'
              }
            </div>
          </div>

          ${
            user.role !== 'AGENT'
              ? '<button class="btn" id="newOrder">+ Create order</button>'
              : ''
          }
        </div>

        <div class="panel">
          ${table(orders)}
        </div>
      `
      : view === 'tracking'
      ? tracking()
      : view === 'agents'
      ? agents()
      : view === 'config'
      ? settings()
      : help();

  document.body.innerHTML = `
    <div class="shell">
      <aside class="side">
        <div class="brand">
          Swift<span>Ship</span>
        </div>

        <nav class="nav">
          ${nav
            .map(
              (n) => `
                <button
                  class="${view === n[0] ? 'active' : ''}"
                  data-view="${n[0]}"
                >
                  ${n[1]} &nbsp; ${n[2]}
                </button>
              `
            )
            .join('')}
        </nav>

        <div class="profile">
          <b>${user.name}</b>
          <br>

          <span>${user.role}</span>

          <br>

          <button
            id="logout"
            style="margin-top:12px;background:none;border:0;color:#aeb8cc;padding:0;cursor:pointer"
          >
            Sign out
          </button>
        </div>
      </aside>

      <section class="content">
        ${body}
      </section>
    </div>
  `;

  document.querySelectorAll('[data-view]').forEach((b) => {
    b.onclick = () => {
      view = b.dataset.view;
      render();
    };
  });

  document.querySelectorAll('.order').forEach((x) => {
    x.onclick = () => details(x.dataset.id);
  });

  document.querySelectorAll('.editArea').forEach((x) => {
    x.onclick = () => areaModal(x.dataset.id);
  });

  document.querySelectorAll('.saveRate').forEach((x) => {
    x.onclick = () => saveRate(x.dataset.id);
  });

  $('#newOrder')?.addEventListener(
    'click',
    orderModal
  );

  $('#availability')?.addEventListener(
    'click',
    async () => {
      const next = !cfg.myAgent.available;

      await api('/agents/me/availability', {
        method: 'PATCH',
        body: JSON.stringify({
          available: next
        })
      });

      alert(
        `You are now marked ${
          next ? 'available' : 'unavailable'
        } for assignments.`
      );

      render();
    }
  );

  $('#logout').onclick = () => {
    localStorage.clear();
    token = null;
    login();
  };

  $('#zoneForm') &&
    ($('#zoneForm').onsubmit = addZone);

  $('#areaForm') &&
    ($('#areaForm').onsubmit = addArea);
}


async function addZone(e) {
  e.preventDefault();

  try {
    await api('/admin/zones', {
      method: 'POST',
      body: JSON.stringify(
        Object.fromEntries(
          new FormData(e.target)
        )
      )
    });

    render();
  } catch (x) {
    alert(x.message);
  }
}


async function addArea(e) {
  e.preventDefault();

  try {
    await api('/admin/areas', {
      method: 'POST',
      body: JSON.stringify(
        Object.fromEntries(
          new FormData(e.target)
        )
      )
    });

    render();
  } catch (x) {
    alert(x.message);
  }
}


async function saveRate(id) {
  const card = cfg.rateCards.find(
    (r) => r.id === id
  );

  const values = {
    baseWeight: card.base_weight,
    basePrice: card.base_price,
    additionalPricePerKg:
      card.additional_price_per_kg
  };

  document
    .querySelectorAll(`.rate[data-id="${id}"]`)
    .forEach((i) => {
      values[i.dataset.field] = Number(i.value);
    });

  try {
    await api('/admin/rate-cards/' + id, {
      method: 'PUT',
      body: JSON.stringify(values)
    });

    alert(
      'Rate card saved. New quotes will use these values.'
    );

    render();
  } catch (x) {
    alert(x.message);
  }
}


function areaModal(id) {
  const a = cfg.areas.find(
    (x) => x.id === id
  );

  const d = document.createElement('div');

  d.className = 'modal';

  d.innerHTML = `
    <div class="dialog">
      <h2>Edit saved postal area</h2>

      <form class="form" id="editForm">
        <label class="field">
          AREA NAME
          <input
            required
            name="name"
            value="${a.name}"
          >
        </label>

        <label class="field">
          POSTAL CODE
          <input
            required
            name="postalCode"
            value="${a.postal_code}"
            pattern="[0-9]{6}"
          >
        </label>

        <label class="field wide">
          ZONE

          <select name="zoneId">
            ${cfg.zones
              .map(
                (z) =>
                  `<option value="${z.id}" ${
                    z.id === a.zone_id
                      ? 'selected'
                      : ''
                  }>${z.name}</option>`
              )
              .join('')}
          </select>
        </label>

        <div class="actions wide">
          <button
            type="button"
            class="btn ghost cancel"
          >
            Cancel
          </button>

          <button class="btn">
            Save changes
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.append(d);

  $('.cancel').onclick = () => d.remove();

  $('#editForm').onsubmit = async (e) => {
    e.preventDefault();

    try {
      await api('/admin/areas/' + id, {
        method: 'PUT',
        body: JSON.stringify(
          Object.fromEntries(
            new FormData(e.target)
          )
        )
      });

      d.remove();
      render();
    } catch (x) {
      alert(x.message);
    }
  };
}


function orderModal() {
  const d = document.createElement('div');

  d.className = 'modal';

  d.innerHTML = `
    <div class="dialog">
      <h2>Create a shipment</h2>

      <p class="sub">
        Any valid 6-digit postal codes work.
        Different regions use inter-zone pricing.
      </p>

      <form class="form" id="orderForm">
        <label class="field wide">
          PICKUP ADDRESS
          <input required name="pickupAddress">
        </label>

        <label class="field">
          PICKUP POSTAL CODE
          <input
            required
            name="pickupPostalCode"
            value="110017"
            pattern="[0-9]{6}"
          >
        </label>

        <label class="field">
          DROP POSTAL CODE
          <input
            required
            name="dropPostalCode"
            value="122002"
            pattern="[0-9]{6}"
          >
        </label>

        <label class="field wide">
          DROP ADDRESS
          <input required name="dropAddress">
        </label>

        <label class="field">
          LENGTH (CM)
          <input
            required
            name="lengthCm"
            type="number"
            value="30"
          >
        </label>

        <label class="field">
          BREADTH (CM)
          <input
            required
            name="breadthCm"
            type="number"
            value="20"
          >
        </label>

        <label class="field">
          HEIGHT (CM)
          <input
            required
            name="heightCm"
            type="number"
            value="15"
          >
        </label>

        <label class="field">
          ACTUAL WEIGHT (KG)
          <input
            required
            name="actualWeight"
            type="number"
            step=".1"
            value="2"
          >
        </label>

        <label class="field">
          ORDER TYPE

          <select name="orderType">
            <option>B2C</option>
            <option>B2B</option>
          </select>
        </label>

        <label class="field">
          PAYMENT TYPE

          <select name="paymentType">
            <option>PREPAID</option>
            <option>COD</option>
          </select>
        </label>

        <div class="quote"></div>

        <div class="actions wide">
          <button
            type="button"
            class="btn ghost cancel"
          >
            Cancel
          </button>

          <button
            type="button"
            class="btn ghost preview"
          >
            Calculate charge
          </button>

          <button class="btn">
            Confirm order
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.append(d);

  const f = $('#orderForm');

  const data = () =>
    Object.fromEntries(
      new FormData(f)
    );

  $('.cancel').onclick = () => d.remove();

  $('.preview').onclick = async () => {
    try {
      const q = await api('/quotes', {
        method: 'POST',
        body: JSON.stringify(data())
      });

      const e = $('.quote');

      e.style.display = 'block';

      e.innerHTML = `
        <strong>₹${q.total}</strong>
        &nbsp;
        Billable: ${q.billableWeight} kg
        <span class="label">
          (${q.rateKind.toLowerCase()}-zone ·
          Freight ₹${q.freight}${
            q.codSurcharge
              ? ` + COD ₹${q.codSurcharge}`
              : ''
          })
        </span>
      `;

      f.dataset.quoted = 1;
    } catch (x) {
      alert(x.message);
    }
  };

  f.onsubmit = async (e) => {
    e.preventDefault();

    if (!f.dataset.quoted) {
      return $('.preview').click();
    }

    try {
      await api('/orders', {
        method: 'POST',
        body: JSON.stringify(data())
      });

      d.remove();
      render();
    } catch (x) {
      alert(x.message);
    }
  };
}


async function details(id) {
  const o = await api('/orders/' + id);

  const next = {
    CREATED: 'PICKED_UP',
    RESCHEDULED: 'PICKED_UP',
    PICKED_UP: 'IN_TRANSIT',
    IN_TRANSIT: 'OUT_FOR_DELIVERY',
    OUT_FOR_DELIVERY: 'DELIVERED'
  }[o.status];

  const agents = cfg.agents || [];

  const d = document.createElement('div');

  d.className = 'modal';

  d.innerHTML = `
    <div class="dialog">
      <h2>
        ${o.tracking_no}
        ${tag(o.status)}
      </h2>

      <p class="sub">
        ${o.pickup_address}
        →
        ${o.drop_address}
      </p>

      <div
        class="panel"
        style="box-shadow:none"
      >
        <h2>Tracking timeline</h2>

        ${o.events
          .map(
            (e) => `
              <div class="route">
                <span class="dot"></span>

                <div>
                  <b>
                    ${e.status.replaceAll('_', ' ')}
                  </b>

                  <br>

                  <span class="label">
                    ${e.note || 'Status updated'}
                    ·
                    ${e.actor_name || 'System'}
                  </span>
                </div>

                <small>
                  ${new Date(
                    e.created_at
                  ).toLocaleString()}
                </small>
              </div>
            `
          )
          .join('')}
      </div>

      ${
        user.role === 'ADMIN' &&
        !o.assigned_agent_id
          ? `
            <div
              class="panel"
              style="margin-top:14px;box-shadow:none"
            >
              <h2>Assign delivery agent</h2>

              <p class="sub">
                Unavailable agents are shown but cannot be selected.
                Auto-assignment considers available agents only.
              </p>

              <div
                class="actions"
                style="justify-content:flex-start"
              >
                <select id="manualAgent">
                  ${agents
                    .map(
                      (a) => `
                        <option
                          value="${a.id}"
                          ${a.available ? '' : 'disabled'}
                        >
                          ${a.name}
                          —
                          ${a.zone_name || 'No zone'}
                          ·
                          ${
                            a.available
                              ? 'Available'
                              : 'Unavailable'
                          }
                          (${a.active_orders} active)
                        </option>
                      `
                    )
                    .join('')}
                </select>

                <button
                  class="btn ghost"
                  id="manualAssign"
                >
                  Assign selected
                </button>

                <button
                  class="btn"
                  id="assign"
                >
                  Auto-assign best agent
                </button>
              </div>
            </div>
          `
          : ''
      }

      <div class="actions">
        ${
          user.role === 'AGENT' && next
            ? `
              <button class="btn" id="next">
                Mark ${next.replaceAll('_', ' ')}
              </button>
            `
            : ''
        }

        ${
          user.role === 'AGENT' &&
          !['DELIVERED', 'FAILED'].includes(o.status)
            ? `
              <button
                class="btn warn"
                id="failed"
              >
                Mark failed
              </button>
            `
            : ''
        }

        ${
          user.role === 'CUSTOMER' &&
          o.status === 'FAILED'
            ? `
              <button
                class="btn"
                id="reschedule"
              >
                Reschedule
              </button>
            `
            : ''
        }

        <button class="btn ghost close">
          Close
        </button>
      </div>
    </div>
  `;

  document.body.append(d);

  $('.close').onclick = () => d.remove();

  $('#assign')?.addEventListener(
    'click',
    async () => {
      await api('/orders/' + id + '/assign', {
        method: 'POST',
        body: '{}'
      });

      d.remove();
      render();
    }
  );

  $('#manualAssign')?.addEventListener(
    'click',
    async () => {
      await api('/orders/' + id + '/assign', {
        method: 'POST',
        body: JSON.stringify({
          agentId: $('#manualAgent').value
        })
      });

      d.remove();
      render();
    }
  );

  $('#next')?.addEventListener(
    'click',
    async () => {
      await api('/orders/' + id + '/status', {
        method: 'PATCH',
        body: JSON.stringify({
          status: next,
          note: 'Updated by delivery agent'
        })
      });

      d.remove();
      render();
    }
  );

  $('#failed')?.addEventListener(
    'click',
    async () => {
      const reason =
        prompt('Failure reason:') ||
        'Delivery attempt unsuccessful';

      await api('/orders/' + id + '/status', {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'FAILED',
          reason
        })
      });

      d.remove();
      render();
    }
  );

  $('#reschedule')?.addEventListener(
    'click',
    async () => {
      const date = prompt(
        'New delivery date (YYYY-MM-DD):'
      );

      if (date) {
        await api('/orders/' + id + '/reschedule', {
          method: 'POST',
          body: JSON.stringify({
            scheduledDate: date
          })
        });

        d.remove();
        render();
      }
    }
  );
}


render().catch(() => {
  localStorage.clear();
  token = null;
  login();
});