// db.js — Selecciona el backend de datos.
// Prioridad: MySQL/TiDB (DATABASE_URL) > archivos JSON locales (por defecto) > memoria.

let backend;
if (process.env.DATABASE_URL) {
  backend = require('./db.mysql');
  console.log('[db] usando MySQL/TiDB');
} else if (process.env.USE_MEMORY_DB === '1') {
  backend = require('./db.memory');
  console.log('[db] usando memoria volátil');
} else {
  backend = require('./db.file');
  console.log('[db] usando archivos locales en ./data');
}

module.exports = backend;
