const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');

let pool;

function getSslConfig(host) {
  const isAiven = host.includes('aivencloud');
  const caFromEnv = process.env.DB_CA_CERT
    ? process.env.DB_CA_CERT.replace(/\\n/g, '\n')
    : null;
  const caPath = path.join(__dirname, 'ca.pem');
  const caFromFile =
    !caFromEnv && fs.existsSync(caPath) ? fs.readFileSync(caPath, 'utf8') : null;
  const ca = caFromEnv || caFromFile;

  if (ca) {
    return { ca, rejectUnauthorized: true };
  }
  if (isAiven) {
    return { rejectUnauthorized: true };
  }
  return undefined;
}

async function seedAdmin() {
  const adminReg = (process.env.ADMIN_REG_NUMBER || 'ADMIN001').trim();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@12345';
  const passwordHash = await bcrypt.hash(adminPassword, 10);

  // Adjust column names below if your users table uses different names
  await pool.query(
    `INSERT IGNORE INTO users (full_name, reg_number, password_hash, role)
     VALUES (?, ?, ?, ?)`,
    ['System Administrator', adminReg, passwordHash, 'admin']
  );
}

async function createTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      full_name VARCHAR(120) NOT NULL,
      reg_number VARCHAR(60) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      role VARCHAR(30) NOT NULL DEFAULT 'student',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Add any other CREATE TABLE IF NOT EXISTS statements your app needs here

  await seedAdmin();
}

async function initDB() {
  const host = (process.env.DB_HOST || '127.0.0.1').trim();
  const port = parseInt((process.env.DB_PORT || '3306').trim(), 10);
  const user = (process.env.DB_USER || 'root').trim();
  const password = process.env.DB_PASSWORD || '';
  const database = (process.env.DB_NAME || 'attendance_db').trim();
  const ssl = getSslConfig(host);

  if (!host.includes('aivencloud')) {
    const bootstrapConn = await mysql.createConnection({
      host,
      port,
      user,
      password,
      ssl,
      connectTimeout: 15000,
    });
    try {
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '``')}\``
      );
    } finally {
      await bootstrapConn.end();
    }
  }

  pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    ssl,
    connectTimeout: 15000,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  });

  const conn = await pool.getConnection();
  await conn.release();

  await createTables();
  console.log('MySQL database connected and tables ready.');
}

function getPool() {
  return pool;
}

module.exports = {
  initDB,
  getPool,
};
