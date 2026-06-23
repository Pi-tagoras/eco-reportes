// db.memory.js - In-memory fallback for local preview only.
// Resets on process restart. Photos kept as Buffer.

let nextId = { user: 1, report: 1, photo: 1, rating: 1, notif: 1 };
const users = new Map();        // id -> user
const usersByEmail = new Map(); // email -> user
const reports = new Map();      // id -> report
const photos = new Map();       // id -> photo {report_id, mime, data}
const ratings = [];             // list
const notifications = [];       // list

async function createUser({ email, password_hash, name, role }) {
  const id = nextId.user++;
  const u = {
    id, email, password_hash, name, role,
    avg_rating: 0, ratings_count: 0,
    created_at: new Date().toISOString(),
  };
  users.set(id, u);
  usersByEmail.set(email.toLowerCase(), u);
  return u;
}

async function getUserByEmail(email) {
  return usersByEmail.get(email.toLowerCase()) || null;
}

async function getUserById(id) {
  return users.get(Number(id)) || null;
}

async function createReport({ citizen_id, title, description, latitude, longitude, address, commission_usd }) {
  const id = nextId.report++;
  const r = {
    id, citizen_id, technician_id: null,
    title, description, latitude, longitude, address,
    commission_usd, status: 'pendiente',
    created_at: new Date().toISOString(),
    accepted_at: null, completed_at: null,
  };
  reports.set(id, r);
  return r;
}

async function addPhoto({ report_id, mime, data }) {
  const id = nextId.photo++;
  photos.set(id, { id, report_id, mime, data });
  return id;
}

async function getPhotoIdsByReport(report_id) {
  const ids = [];
  for (const [pid, p] of photos) if (p.report_id === report_id) ids.push(pid);
  return ids;
}

async function getPhoto(id) {
  return photos.get(Number(id)) || null;
}

async function listReports({ status, citizen_id, technician_id, includeOpen } = {}) {
  let list = [...reports.values()];
  if (status) list = list.filter(r => r.status === status);
  if (citizen_id) list = list.filter(r => r.citizen_id === citizen_id);
  if (technician_id) list = list.filter(r => r.technician_id === technician_id);
  if (includeOpen) list = list.filter(r => r.status === 'pendiente' || r.technician_id === includeOpen);
  list.sort((a, b) => b.id - a.id);
  return list;
}

async function getReport(id) {
  return reports.get(Number(id)) || null;
}

async function acceptReport(report_id, technician_id) {
  const r = reports.get(Number(report_id));
  if (!r || r.status !== 'pendiente') return null;
  r.technician_id = technician_id;
  r.status = 'aceptado';
  r.accepted_at = new Date().toISOString();
  return r;
}

async function completeReport(report_id, technician_id) {
  const r = reports.get(Number(report_id));
  if (!r || r.status !== 'aceptado' || r.technician_id !== technician_id) return null;
  r.status = 'culminado';
  r.completed_at = new Date().toISOString();
  return r;
}

async function rateReport({ report_id, citizen_id, technician_id, stars, comment }) {
  const id = nextId.rating++;
  const rec = { id, report_id, citizen_id, technician_id, stars, comment, created_at: new Date().toISOString() };
  ratings.push(rec);
  // recompute tech average
  const tRatings = ratings.filter(r => r.technician_id === technician_id);
  const avg = tRatings.reduce((s, r) => s + r.stars, 0) / tRatings.length;
  const tech = users.get(technician_id);
  if (tech) { tech.avg_rating = avg; tech.ratings_count = tRatings.length; }
  const r = reports.get(report_id);
  if (r) r.rated = true;
  return rec;
}

async function getRatingForReport(report_id) {
  return ratings.find(r => r.report_id === report_id) || null;
}

async function listTechnicians() {
  return [...users.values()].filter(u => u.role === 'tecnico');
}

async function pushNotification({ user_id, type, message, report_id }) {
  const id = nextId.notif++;
  notifications.push({
    id, user_id, type, message, report_id,
    read_at: null, created_at: new Date().toISOString(),
  });
  return id;
}

async function listNotifications(user_id) {
  return notifications
    .filter(n => n.user_id === user_id)
    .sort((a, b) => b.id - a.id)
    .slice(0, 50);
}

async function markNotificationsRead(user_id) {
  const now = new Date().toISOString();
  notifications.forEach(n => { if (n.user_id === user_id && !n.read_at) n.read_at = now; });
}

async function unreadCount(user_id) {
  return notifications.filter(n => n.user_id === user_id && !n.read_at).length;
}

module.exports = {
  createUser, getUserByEmail, getUserById,
  createReport, listReports, getReport, acceptReport, completeReport,
  addPhoto, getPhotoIdsByReport, getPhoto,
  rateReport, getRatingForReport,
  listTechnicians,
  pushNotification, listNotifications, markNotificationsRead, unreadCount,
};
