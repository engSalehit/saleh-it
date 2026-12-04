async function ensureSchema(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_id TEXT NOT NULL,
      page TEXT NOT NULL,
      country TEXT,
      city TEXT,
      device TEXT,
      referrer TEXT,
      created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS clicks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_id TEXT NOT NULL,
      page TEXT NOT NULL,
      label TEXT NOT NULL,
      target TEXT,
      country TEXT,
      device TEXT,
      created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_visits_created ON visits(created_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_clicks_visitor ON clicks(visitor_id)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_clicks_created ON clicks(created_at)`)
  ]);
}

function getDevice(ua) {
  if (!ua) return 'Desktop';
  return /Mobi|Android|iPhone|iPad|iPod|Mobile/i.test(ua) ? 'Mobile' : 'Desktop';
}

function isBot(ua) {
  if (!ua) return false;
  return /bot|crawl|spider|slurp|facebookexternalhit|bingpreview|lighthouse|headless|curl|wget|python-requests/i.test(ua);
}

function cleanText(val, max = 140) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export async function onRequestGet({ env }) {
  if (!env.DB) {
    return json({ ok: false, configured: false, totalVisits: 0 });
  }
  try {
    await ensureSchema(env.DB);
    const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM visits').first();
    return json({ ok: true, configured: true, totalVisits: row?.total || 0 });
  } catch (err) {
    return json({ ok: false, error: 'db_error' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return json({ ok: false, configured: false, totalVisits: 0 });
  }

  const ua = request.headers.get('user-agent') || '';
  if (isBot(ua)) {
    return json({ ok: true, ignored: true });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const type = body?.type === 'click' ? 'click' : 'visit';
  const visitorId = cleanText(body?.visitorId, 64) || 'anon';
  const page = cleanText(body?.page, 180) || '/';
  const country = cleanText(request.cf?.country || 'Unknown', 16);
  const city = cleanText(request.cf?.city || '', 64);
  const device = getDevice(ua);
  const now = new Date().toISOString();

  try {
    await ensureSchema(env.DB);

    if (type === 'visit') {
      const referrer = cleanText(body?.referrer, 200);
      await env.DB.prepare(
        'INSERT INTO visits (visitor_id, page, country, city, device, referrer, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).bind(visitorId, page, country, city, device, referrer, now).run();

      const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM visits').first();
      return json({ ok: true, configured: true, totalVisits: row?.total || 0 });
    }

    const label = cleanText(body?.label, 120);
    if (!label) return json({ ok: false, error: 'missing_label' }, 400);
    const target = cleanText(body?.target, 200);

    await env.DB.prepare(
      'INSERT INTO clicks (visitor_id, page, label, target, country, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).bind(visitorId, page, label, target, country, device, now).run();

    return json({ ok: true, configured: true });
  } catch (err) {
    return json({ ok: false, error: 'db_error' }, 500);
  }
}
