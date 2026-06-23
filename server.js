// server.js - Express server. Serves static UI + JSON API.
// Backed by MySQL (TiDB) in production, in-memory for local preview.

const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const db = require('./db');

const PORT = parseInt(process.env.PORT || '3000', 10);
// Derive a per-deploy secret from DATABASE_URL when present (unique per published page).
const crypto = require('crypto');
const JWT_SECRET = process.env.JWT_SECRET
  || (process.env.DATABASE_URL
        ? crypto.createHash('sha256').update('eco|' + process.env.DATABASE_URL).digest('hex')
        : 'eco-reportes-dev-secret-change-me');
const COOKIE_NAME = 'eco_token';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 }, // 5 MB per file, 5 files
});

// ----- helpers -----
function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
}

function authRequired(req, res, next) {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'no_auth' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) { return res.status(401).json({ error: 'bad_token' }); }
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) return res.status(403).json({ error: 'forbidden' });
    next();
  };
}

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id, email: u.email, name: u.name, role: u.role,
    avg_rating: Number(u.avg_rating) || 0, ratings_count: u.ratings_count || 0,
  };
}

// ----- AUTH -----
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, name, role } = req.body || {};
    if (!email || !password || !name || !['ciudadano', 'tecnico'].includes(role)) {
      return res.status(400).json({ error: 'invalid_input' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'password_too_short' });
    const exists = await db.getUserByEmail(email);
    if (exists) return res.status(409).json({ error: 'email_taken' });
    const hash = await bcrypt.hash(password, 10);
    const u = await db.createUser({ email: email.toLowerCase(), password_hash: hash, name, role });
    const token = signToken(u);
    res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400000 });
    res.json({ user: sanitizeUser(u) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server_error' }); }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'invalid_input' });
    const u = await db.getUserByEmail(email);
    if (!u) return res.status(401).json({ error: 'invalid_credentials' });
    const ok = await bcrypt.compare(password, u.password_hash);
    if (!ok) return res.status(401).json({ error: 'invalid_credentials' });
    const token = signToken(u);
    res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400000 });
    res.json({ user: sanitizeUser(u) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server_error' }); }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

app.get('/api/auth/me', authRequired, async (req, res) => {
  const u = await db.getUserById(req.user.id);
  res.json({ user: sanitizeUser(u) });
});

// ----- REPORTS -----
app.post('/api/reports', authRequired, requireRole('ciudadano'), upload.array('photos', 5), async (req, res) => {
  try {
    const { title, description, latitude, longitude, address, commission_usd } = req.body;
    if (!title || !description || !latitude || !longitude) {
      return res.status(400).json({ error: 'invalid_input' });
    }
    const r = await db.createReport({
      citizen_id: req.user.id,
      title: String(title).slice(0, 180),
      description: String(description).slice(0, 2000),
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
      address: (address || '').slice(0, 255),
      commission_usd: Math.max(0, parseFloat(commission_usd || '0')),
    });
    if (req.files && req.files.length) {
      for (const f of req.files) {
        await db.addPhoto({ report_id: r.id, mime: f.mimetype, data: f.buffer });
      }
    }
    // Notify all technicians
    const techs = await db.listTechnicians();
    for (const t of techs) {
      await db.pushNotification({
        user_id: t.id, type: 'nuevo_reporte',
        message: `Nuevo reporte: ${r.title} ($${Number(r.commission_usd).toFixed(2)} USD)`,
        report_id: r.id,
      });
    }
    res.json({ report: r });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server_error' }); }
});

app.get('/api/reports', authRequired, async (req, res) => {
  try {
    const role = req.user.role;
    const tab = (req.query.tab || 'all').toString();
    let opts = {};
    if (role === 'ciudadano') {
      opts.citizen_id = req.user.id;
      if (tab === 'pendiente' || tab === 'aceptado' || tab === 'culminado') opts.status = tab;
    } else {
      if (tab === 'disponibles') opts.status = 'pendiente';
      else if (tab === 'mios') opts.technician_id = req.user.id;
      else if (tab === 'aceptado' || tab === 'culminado') { opts.technician_id = req.user.id; opts.status = tab; }
      else opts.includeOpen = req.user.id;
    }
    const rows = await db.listReports(opts);
    const enriched = await Promise.all(rows.map(async (r) => {
      const photoIds = await db.getPhotoIdsByReport(r.id);
      const citizen = await db.getUserById(r.citizen_id);
      const technician = r.technician_id ? await db.getUserById(r.technician_id) : null;
      const rating = await db.getRatingForReport(r.id);
      return {
        ...r,
        commission_usd: Number(r.commission_usd),
        photoIds,
        citizen: sanitizeUser(citizen),
        technician: sanitizeUser(technician),
        rating: rating ? { stars: rating.stars, comment: rating.comment } : null,
      };
    }));
    res.json({ reports: enriched });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server_error' }); }
});

app.get('/api/reports/:id', authRequired, async (req, res) => {
  const r = await db.getReport(req.params.id);
  if (!r) return res.status(404).json({ error: 'not_found' });
  const photoIds = await db.getPhotoIdsByReport(r.id);
  const citizen = await db.getUserById(r.citizen_id);
  const technician = r.technician_id ? await db.getUserById(r.technician_id) : null;
  const rating = await db.getRatingForReport(r.id);
  res.json({
    report: {
      ...r,
      commission_usd: Number(r.commission_usd),
      photoIds,
      citizen: sanitizeUser(citizen),
      technician: sanitizeUser(technician),
      rating: rating ? { stars: rating.stars, comment: rating.comment } : null,
    }
  });
});

app.post('/api/reports/:id/accept', authRequired, requireRole('tecnico'), async (req, res) => {
  const r = await db.acceptReport(req.params.id, req.user.id);
  if (!r) return res.status(400).json({ error: 'cannot_accept' });
  await db.pushNotification({
    user_id: r.citizen_id, type: 'aceptado',
    message: `Tu reporte "${r.title}" fue aceptado por ${req.user.name}`,
    report_id: r.id,
  });
  res.json({ report: r });
});

app.post('/api/reports/:id/complete', authRequired, requireRole('tecnico'), async (req, res) => {
  const r = await db.completeReport(req.params.id, req.user.id);
  if (!r) return res.status(400).json({ error: 'cannot_complete' });
  await db.pushNotification({
    user_id: r.citizen_id, type: 'culminado',
    message: `Tu reporte "${r.title}" fue culminado. ¡Califica al técnico!`,
    report_id: r.id,
  });
  res.json({ report: r });
});

app.post('/api/reports/:id/rate', authRequired, requireRole('ciudadano'), async (req, res) => {
  const { stars, comment } = req.body || {};
  const s = parseInt(stars, 10);
  if (!(s >= 1 && s <= 5)) return res.status(400).json({ error: 'invalid_stars' });
  const r = await db.getReport(req.params.id);
  if (!r) return res.status(404).json({ error: 'not_found' });
  if (r.citizen_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });
  if (r.status !== 'culminado') return res.status(400).json({ error: 'not_completed' });
  const existing = await db.getRatingForReport(r.id);
  if (existing) return res.status(409).json({ error: 'already_rated' });
  await db.rateReport({
    report_id: r.id, citizen_id: req.user.id,
    technician_id: r.technician_id, stars: s, comment: (comment || '').slice(0, 500),
  });
  await db.pushNotification({
    user_id: r.technician_id, type: 'calificacion',
    message: `Recibiste ${s}★ por "${r.title}"`,
    report_id: r.id,
  });
  res.json({ ok: true });
});

// ----- PHOTOS -----
app.get('/api/photos/:id', async (req, res) => {
  const p = await db.getPhoto(req.params.id);
  if (!p) return res.status(404).end();
  res.setHeader('Content-Type', p.mime || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.end(p.data);
});

// ----- NOTIFICATIONS -----
app.get('/api/notifications', authRequired, async (req, res) => {
  const list = await db.listNotifications(req.user.id);
  const unread = await db.unreadCount(req.user.id);
  res.json({ notifications: list, unread });
});

app.post('/api/notifications/read', authRequired, async (req, res) => {
  await db.markNotificationsRead(req.user.id);
  res.json({ ok: true });
});

// ----- SPA fallback -----
app.get(['/app', '/login', '/register'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

(async () => {
  if (db.migrate) {
    try { await db.migrate(); console.log('DB migrated'); }
    catch (e) { console.error('Migration failed', e); }
  }
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EcoReportes server on http://0.0.0.0:${PORT}`);
  });
})();
