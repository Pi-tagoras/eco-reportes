// db.file.js — Persistencia local en disco para uso sin servidor de base de datos.
// Guarda metadatos en data/db.json y fotografías en data/photos/<id>.bin

const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PHOTO_DIR, { recursive: true });

let db = {
  nextId: { user: 1, report: 1, photo: 1, rating: 1, notif: 1 },
  users: [],
  reports: [],
  photos: [],          // { id, report_id, mime, file }
  ratings: [],
  notifications: [],
};

function load() {
  if (!fs.existsSync(DATA_FILE)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    db = Object.assign(db, parsed);
  } catch (e) {
    console.warn('[db.file] No se pudo leer db.json, comenzando vacío:', e.message);
  }
}
let writePending = null;
function save() {
  if (writePending) return;
  writePending = setTimeout(() => {
    writePending = null;
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DATA_FILE);
  }, 50);
}
load();

function nid(k) { db.nextId[k] = (db.nextId[k] || 1); const v = db.nextId[k]++; save(); return v; }

// ----- USERS -----
async function createUser({ email, password_hash, name, role }) {
  const id = nid('user');
  const u = { id, email: email.toLowerCase(), password_hash, name, role,
              avg_rating: 0, ratings_count: 0, created_at: new Date().toISOString() };
  db.users.push(u); save(); return u;
}
async function getUserByEmail(email) {
  return db.users.find(u => u.email === String(email).toLowerCase()) || null;
}
async function getUserById(id) {
  return db.users.find(u => u.id === Number(id)) || null;
}
async function listTechnicians() { return db.users.filter(u => u.role === 'tecnico'); }

// ----- REPORTS -----
async function createReport(d) {
  const id = nid('report');
  const r = {
    id, citizen_id: d.citizen_id, technician_id: null,
    title: d.title, description: d.description,
    latitude: Number(d.latitude), longitude: Number(d.longitude),
    address: d.address || '', commission_usd: Number(d.commission_usd) || 0,
    status: 'pendiente', created_at: new Date().toISOString(),
    accepted_at: null, completed_at: null,
  };
  db.reports.push(r); save(); return r;
}
async function listReports({ status, citizen_id, technician_id, includeOpen } = {}) {
  let list = [...db.reports];
  if (status) list = list.filter(r => r.status === status);
  if (citizen_id) list = list.filter(r => r.citizen_id === citizen_id);
  if (technician_id) list = list.filter(r => r.technician_id === technician_id);
  if (includeOpen) list = list.filter(r => r.status === 'pendiente' || r.technician_id === includeOpen);
  return list.sort((a, b) => b.id - a.id);
}
async function getReport(id) { return db.reports.find(r => r.id === Number(id)) || null; }
async function acceptReport(report_id, tech_id) {
  const r = await getReport(report_id);
  if (!r || r.status !== 'pendiente') return null;
  r.technician_id = tech_id; r.status = 'aceptado'; r.accepted_at = new Date().toISOString();
  save(); return r;
}
async function completeReport(report_id, tech_id) {
  const r = await getReport(report_id);
  if (!r || r.status !== 'aceptado' || r.technician_id !== tech_id) return null;
  r.status = 'culminado'; r.completed_at = new Date().toISOString();
  save(); return r;
}

// ----- PHOTOS -----
async function addPhoto({ report_id, mime, data }) {
  const id = nid('photo');
  const file = path.join(PHOTO_DIR, `${id}.bin`);
  fs.writeFileSync(file, data);
  db.photos.push({ id, report_id, mime, file: `${id}.bin` }); save();
  return id;
}
async function getPhotoIdsByReport(report_id) {
  return db.photos.filter(p => p.report_id === report_id).map(p => p.id);
}
async function getPhoto(id) {
  const p = db.photos.find(x => x.id === Number(id));
  if (!p) return null;
  try { return { ...p, data: fs.readFileSync(path.join(PHOTO_DIR, p.file)) }; }
  catch (e) { return null; }
}

// ----- RATINGS -----
async function rateReport({ report_id, citizen_id, technician_id, stars, comment }) {
  const id = nid('rating');
  db.ratings.push({ id, report_id, citizen_id, technician_id,
    stars, comment: comment || '', created_at: new Date().toISOString() });
  const r = db.ratings.filter(x => x.technician_id === technician_id);
  const avg = r.reduce((s, x) => s + x.stars, 0) / r.length;
  const tech = db.users.find(u => u.id === technician_id);
  if (tech) { tech.avg_rating = avg; tech.ratings_count = r.length; }
  save();
}
async function getRatingForReport(report_id) {
  return db.ratings.find(r => r.report_id === Number(report_id)) || null;
}

// ----- NOTIFICATIONS -----
async function pushNotification({ user_id, type, message, report_id }) {
  const id = nid('notif');
  db.notifications.push({ id, user_id, type, message, report_id: report_id || null,
    read_at: null, created_at: new Date().toISOString() });
  save(); return id;
}
async function listNotifications(user_id) {
  return db.notifications.filter(n => n.user_id === user_id)
    .sort((a, b) => b.id - a.id).slice(0, 50);
}
async function markNotificationsRead(user_id) {
  const now = new Date().toISOString();
  db.notifications.forEach(n => { if (n.user_id === user_id && !n.read_at) n.read_at = now; });
  save();
}
async function unreadCount(user_id) {
  return db.notifications.filter(n => n.user_id === user_id && !n.read_at).length;
}

module.exports = {
  createUser, getUserByEmail, getUserById, listTechnicians,
  createReport, listReports, getReport, acceptReport, completeReport,
  addPhoto, getPhotoIdsByReport, getPhoto,
  rateReport, getRatingForReport,
  pushNotification, listNotifications, markNotificationsRead, unreadCount,
};
