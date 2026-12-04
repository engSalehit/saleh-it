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
    )`)
  ]);
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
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

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return json({ ok: false, error: 'Database (DB) is not bound yet in Cloudflare Pages.' }, 503);
  }
  const statsKey = env.STATS_KEY || env['STATS-KEY'];
  if (!statsKey) {
    return json({ ok: false, error: 'STATS_KEY secret is not configured yet in Cloudflare Pages.' }, 503);
  }

  const providedKey = request.headers.get('x-stats-key') || '';
  if (!timingSafeEqual(providedKey, statsKey)) {
    return json({ ok: false, error: 'Invalid passphrase' }, 401);
  }

  try {
    await ensureSchema(env.DB);

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [
      totalsRow,
      todayRow,
      clicksTotalRow,
      topClicksRes,
      topCountriesRes,
      recentVisitsRes,
      recentClicksRes
    ] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS totalVisits, COUNT(DISTINCT visitor_id) AS uniqueVisitors FROM visits').first(),
      env.DB.prepare('SELECT COUNT(*) AS todayVisits FROM visits WHERE created_at >= ?').bind(since24h).first(),
      env.DB.prepare('SELECT COUNT(*) AS totalClicks FROM clicks').first(),
      env.DB.prepare('SELECT label, COUNT(*) AS count FROM clicks GROUP BY label ORDER BY count DESC LIMIT 15').all(),
      env.DB.prepare('SELECT country, COUNT(*) AS count FROM visits GROUP BY country ORDER BY count DESC LIMIT 10').all(),
      env.DB.prepare('SELECT id, visitor_id, page, country, city, device, referrer, created_at FROM visits ORDER BY id DESC LIMIT 40').all(),
      env.DB.prepare('SELECT visitor_id, page, label, target, created_at FROM clicks ORDER BY id DESC LIMIT 250').all()
    ]);

    const clicksByVisitor = {};
    for (const c of (recentClicksRes.results || [])) {
      if (!clicksByVisitor[c.visitor_id]) clicksByVisitor[c.visitor_id] = [];
      clicksByVisitor[c.visitor_id].push({
        label: c.label,
        target: c.target,
        page: c.page,
        created_at: c.created_at
      });
    }

    const recentVisitors = (recentVisitsRes.results || []).map(v => ({
      ...v,
      clicks: (clicksByVisitor[v.visitor_id] || []).slice().reverse()
    }));

    return json({
      ok: true,
      summary: {
        totalVisits: totalsRow?.totalVisits || 0,
        uniqueVisitors: totalsRow?.uniqueVisitors || 0,
        todayVisits: todayRow?.todayVisits || 0,
        totalClicks: clicksTotalRow?.totalClicks || 0
      },
      topClicks: topClicksRes.results || [],
      topCountries: topCountriesRes.results || [],
      recentVisitors
    });
  } catch (err) {
    return json({ ok: false, error: 'Failed to read analytics data.' }, 500);
  }
}
