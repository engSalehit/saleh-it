// Mobile menu toggle
const toggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('.site-header nav');
if (toggle && nav) {
  toggle.addEventListener('click', () => nav.classList.toggle('open'));
  nav.querySelectorAll('a').forEach(link =>
    link.addEventListener('click', () => nav.classList.remove('open'))
  );
}

// Reveal sections on scroll
const items = document.querySelectorAll('.section, .project-card, .stat, .timeline li');
items.forEach(el => el.classList.add('reveal'));

const observer = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  });
}, { threshold: 0.15 });

items.forEach(el => observer.observe(el));

// Count-up numbers in the stats
document.querySelectorAll('[data-count]').forEach(el => {
  const target = Number(el.dataset.count);
  let current = 0;
  const step = Math.max(1, Math.ceil(target / 60));
  const timer = setInterval(() => {
    current += step;
    if (current >= target) {
      current = target;
      clearInterval(timer);
    }
    el.textContent = current + (target >= 100 ? '+' : '');
  }, 25);
});

// Digital matrix rain background
(() => {
  const canvas = document.createElement('canvas');
  canvas.id = 'digital-rain';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const chars = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789';
  const fontSize = 15;
  const colSpacing = 22;
  let width = 0;
  let height = 0;
  let drops = [];
  let speeds = [];

  function init() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cols = Math.ceil(width / colSpacing);
    const rows = height / fontSize;
    drops = Array.from({ length: cols }, () => Math.random() * rows * 1.3 - rows * 0.3);
    speeds = Array.from({ length: cols }, () => 0.45 + Math.random() * 0.55);

    ctx.fillStyle = '#07080d';
    ctx.fillRect(0, 0, width, height);
  }

  init();
  window.addEventListener('resize', init);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastTime = 0;
  const frameInterval = 52; // ~19fps for smooth, calm digital rain

  function draw(now) {
    if (!reducedMotion) requestAnimationFrame(draw);
    if (now - lastTime < frameInterval) return;
    lastTime = now;

    // Gentle dark fade for smooth glowing trails
    ctx.fillStyle = 'rgba(7, 8, 13, 0.08)';
    ctx.fillRect(0, 0, width, height);

    ctx.font = `${fontSize}px "JetBrains Mono", monospace`;

    for (let i = 0; i < drops.length; i++) {
      const x = i * colSpacing;
      const y = drops[i] * fontSize;

      if (y > 0 && y < height + fontSize) {
        const char = chars[Math.floor(Math.random() * chars.length)];
        // Electric indigo/blue streams with occasional bright teal-blue heads
        const isTeal = i % 7 === 0;
        ctx.fillStyle = isTeal ? 'rgba(94, 234, 212, 0.72)' : 'rgba(99, 118, 255, 0.82)';
        ctx.fillText(char, x, y);
      }

      drops[i] += speeds[i];

      if (y > height && Math.random() > 0.975) {
        drops[i] = Math.random() * -18;
        speeds[i] = 0.45 + Math.random() * 0.55;
      }
    }
  }

  requestAnimationFrame(draw);
})();

// Visitor counter & click analytics (Cloudflare Pages Functions + D1)
(() => {
  if (location.protocol === 'file:') return;

  let visitorId = '';
  try {
    visitorId = sessionStorage.getItem('saleh_vid');
    if (!visitorId) {
      visitorId = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      sessionStorage.setItem('saleh_vid', visitorId);
    }
  } catch {
    visitorId = 'v_' + Math.random().toString(36).slice(2);
  }

  const counterWrap = document.getElementById('visit-counter');
  const counterNum = document.getElementById('visit-count');

  function showCount(total) {
    if (!counterWrap || !counterNum || typeof total !== 'number') return;
    counterNum.textContent = total.toLocaleString();
    counterWrap.hidden = false;
  }

  let alreadyCounted = false;
  try { alreadyCounted = sessionStorage.getItem('saleh_counted') === '1'; } catch {}

  if (!alreadyCounted) {
    let ref = '';
    try {
      if (document.referrer) {
        const u = new URL(document.referrer);
        if (u.hostname !== location.hostname) ref = u.hostname;
      }
    } catch {}

    fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'visit',
        visitorId,
        page: location.pathname || '/',
        referrer: ref
      })
    })
      .then(r => r.json())
      .then(data => {
        if (data && data.ok && data.configured) {
          try { sessionStorage.setItem('saleh_counted', '1'); } catch {}
          showCount(data.totalVisits);
        }
      })
      .catch(() => {});
  } else {
    fetch('/api/track')
      .then(r => r.json())
      .then(data => {
        if (data && data.ok && data.configured) showCount(data.totalVisits);
      })
      .catch(() => {});
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('a, button');
    if (!el || el.classList.contains('menu-toggle')) return;

    const label = (
      el.getAttribute('data-track') ||
      el.getAttribute('aria-label') ||
      el.textContent ||
      ''
    ).replace(/\s+/g, ' ').trim().slice(0, 100);

    if (!label) return;

    const payload = JSON.stringify({
      type: 'click',
      visitorId,
      page: location.pathname || '/',
      label,
      target: el.getAttribute('href') || ''
    });

    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/track', new Blob([payload], { type: 'application/json' }));
    } else {
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true
      }).catch(() => {});
    }
  });
})();
