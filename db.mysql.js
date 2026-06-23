// db.mysql.js - MySQL/TiDB backend used in production (process.env.DATABASE_URL set).

const mysql = require('mysql2/promise');

const url = process.env.DATABASE_URL;
const pool = mysql.createPool({ uri: url, connectionLimit: 5 });

async function migrate() {
  await pool.execute(`CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    name VARCHAR(120) NOT NULL,
    role ENUM('ciudadano','tecnico') NOT NULL,
    avg_rating FLOAT NOT NULL DEFAULT 0,
    ratings_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    citizen_id INT NOT NULL,
    technician_id INT NULL,
    title VARCHAR(180) NOT NULL,
    description TEXT NOT NULL,
    latitude DOUBLE NOT NULL,
    longitude DOUBLE NOT NULL,
    address VARCHAR(255),
    commission_usd DECIMAL(10,2) NOT NULL DEFAULT 0,
    status ENUM('pendiente','aceptado','culminado') NOT NULL DEFAULT 'pendiente',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    accepted_at TIMESTAMP NULL,
    completed_at TIMESTAMP NULL,
    INDEX idx_status (status),
    INDEX idx_citizen (citizen_id),
    INDEX idx_tech (technician_id)
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS photos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    report_id INT NOT NULL,
    mime VARCHAR(80) NOT NULL,
    data LONGBLOB NOT NULL,
    INDEX idx_report (report_id)
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS ratings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    report_id INT NOT NULL UNIQUE,
    citizen_id INT NOT NULL,
    technician_id INT NOT NULL,
    stars TINYINT NOT NULL,
    comment TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    type VARCHAR(40) NOT NULL,
    message VARCHAR(255) NOT NULL,
    report_id INT,
    read_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_user (user_id, read_at)
  )`);
}

async function createUser({ email, password_hash, name, role }) {
  const [r] = await pool.execute(
    `INSERT INTO users (email,password_hash,name,role) VALUES (?,?,?,?)`,
    [email, password_hash, name, role]
  );
  return getUserById(r.insertId);
}

async function getUserByEmail(email) {
  const [rows] = await pool.execute(`SELECT * FROM users WHERE email=?`, [email.toLowerCase()]);
  return rows[0] || null;
}
async function getUserById(id) {
  const [rows] = await pool.execute(`SELECT * FROM users WHERE id=?`, [id]);
  return rows[0] || null;
}

async function createReport({ citizen_id, title, description, latitude, longitude, address, commission_usd }) {
  const [r] = await pool.execute(
    `INSERT INTO reports (citizen_id,title,description,latitude,longitude,address,commission_usd)
     VALUES (?,?,?,?,?,?,?)`,
    [citizen_id, title, description, latitude, longitude, address || '', commission_usd]
  );
  return getReport(r.insertId);
}

async function addPhoto({ report_id, mime, data }) {
  const [r] = await pool.execute(`INSERT INTO photos (report_id,mime,data) VALUES (?,?,?)`,
    [report_id, mime, data]);
  return r.insertId;
}

async function getPhotoIdsByReport(report_id) {
  const [rows] = await pool.execute(`SELECT id FROM photos WHERE report_id=?`, [report_id]);
  return rows.map(r => r.id);
}

async function getPhoto(id) {
  const [rows] = await pool.execute(`SELECT * FROM photos WHERE id=?`, [id]);
  return rows[0] || null;
}

async function listReports({ status, citizen_id, technician_id, includeOpen } = {}) {
  const where = [];
  const params = [];
  if (status) { where.push(`status=?`); params.push(status); }
  if (citizen_id) { where.push(`citizen_id=?`); params.push(citizen_id); }
  if (technician_id) { where.push(`technician_id=?`); params.push(technician_id); }
  if (includeOpen) {
    where.push(`(status='pendiente' OR technician_id=?)`);
    params.push(includeOpen);
  }
  const sql = `SELECT * FROM reports ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 200`;
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function getReport(id) {
  const [rows] = await pool.execute(`SELECT * FROM reports WHERE id=?`, [id]);
  return rows[0] || null;
}

async function acceptReport(report_id, technician_id) {
  const [r] = await pool.execute(
    `UPDATE reports SET technician_id=?, status='aceptado', accepted_at=NOW()
     WHERE id=? AND status='pendiente'`,
    [technician_id, report_id]);
  if (!r.affectedRows) return null;
  return getReport(report_id);
}

async function completeReport(report_id, technician_id) {
  const [r] = await pool.execute(
    `UPDATE reports SET status='culminado', completed_at=NOW()
     WHERE id=? AND status='aceptado' AND technician_id=?`,
    [report_id, technician_id]);
  if (!r.affectedRows) return null;
  return getReport(report_id);
}

async function rateReport({ report_id, citizen_id, technician_id, stars, comment }) {
  await pool.execute(
    `INSERT INTO ratings (report_id,citizen_id,technician_id,stars,comment) VALUES (?,?,?,?,?)`,
    [report_id, citizen_id, technician_id, stars, comment || '']);
  const [agg] = await pool.execute(
    `SELECT AVG(stars) avg, COUNT(*) c FROM ratings WHERE technician_id=?`, [technician_id]);
  await pool.execute(`UPDATE users SET avg_rating=?, ratings_count=? WHERE id=?`,
    [agg[0].avg, agg[0].c, technician_id]);
}

async function getRatingForReport(report_id) {
  const [rows] = await pool.execute(`SELECT * FROM ratings WHERE report_id=?`, [report_id]);
  return rows[0] || null;
}

async function listTechnicians() {
  const [rows] = await pool.execute(`SELECT * FROM users WHERE role='tecnico'`);
  return rows;
}

async function pushNotification({ user_id, type, message, report_id }) {
  const [r] = await pool.execute(
    `INSERT INTO notifications (user_id,type,message,report_id) VALUES (?,?,?,?)`,
    [user_id, type, message, report_id || null]);
  return r.insertId;
}

async function listNotifications(user_id) {
  const [rows] = await pool.execute(
    `SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50`, [user_id]);
  return rows;
}

async function markNotificationsRead(user_id) {
  await pool.execute(`UPDATE notifications SET read_at=NOW() WHERE user_id=? AND read_at IS NULL`, [user_id]);
}

async function unreadCount(user_id) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read_at IS NULL`, [user_id]);
  return rows[0].c;
}

module.exports = {
  migrate,
  createUser, getUserByEmail, getUserById,
  createReport, listReports, getReport, acceptReport, completeReport,
  addPhoto, getPhotoIdsByReport, getPhoto,
  rateReport, getRatingForReport,
  listTechnicians,
  pushNotification, listNotifications, markNotificationsRead, unreadCount,
};
