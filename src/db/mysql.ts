import mysql, { Pool, RowDataPacket } from 'mysql2/promise';
import { MemoryUserRecord } from '../middleware/auth.ts';

let mysqlPool: Pool | null = null;
let mysqlReady = false;

export function isMysqlConfigured(): boolean {
  return Boolean(process.env.MYSQL_URL || process.env.MYSQL_HOST);
}

async function getMysqlPool(): Promise<Pool | null> {
  if (!isMysqlConfigured()) return null;
  if (!mysqlPool) {
    mysqlPool = process.env.MYSQL_URL
      ? mysql.createPool(process.env.MYSQL_URL)
      : mysql.createPool({
          host: process.env.MYSQL_HOST || '127.0.0.1',
          port: Number(process.env.MYSQL_PORT || 3306),
          user: process.env.MYSQL_USER || 'root',
          password: process.env.MYSQL_PASSWORD || '',
          database: process.env.MYSQL_DATABASE || 'bookloop',
          waitForConnections: true,
          connectionLimit: 10,
        });
  }

  if (!mysqlReady) {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS users (
        uid VARCHAR(128) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        email VARCHAR(190) NOT NULL UNIQUE,
        password_hash TEXT,
        avatar_url TEXT NOT NULL,
        college VARCHAR(150) NOT NULL,
        university VARCHAR(100) NOT NULL,
        branch VARCHAR(40) NOT NULL,
        semester INT NOT NULL DEFAULT 2,
        role VARCHAR(40) NOT NULL DEFAULT 'reader',
        books_shared INT NOT NULL DEFAULT 0,
        books_read INT NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    mysqlReady = true;
  }

  return mysqlPool;
}

function rowToMemoryUser(row: RowDataPacket): MemoryUserRecord {
  return {
    uid: String(row.uid),
    name: String(row.name),
    email: String(row.email),
    passwordHash: row.password_hash ? String(row.password_hash) : undefined,
    avatarUrl: String(row.avatar_url || ''),
    college: String(row.college || 'VTU Engineering Hub'),
    university: String(row.university || 'VTU'),
    branch: String(row.branch || 'AIML'),
    semester: Number(row.semester || 2),
    role: String(row.role || 'reader'),
    booksShared: Number(row.books_shared || 0),
    booksRead: Number(row.books_read || 0),
  };
}

export async function mysqlFindUserByUid(uid: string): Promise<MemoryUserRecord | null> {
  const pool = await getMysqlPool();
  if (!pool) return null;
  const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM users WHERE uid = ? LIMIT 1', [uid]);
  return rows[0] ? rowToMemoryUser(rows[0]) : null;
}

export async function mysqlFindUserByEmail(email: string): Promise<MemoryUserRecord | null> {
  const pool = await getMysqlPool();
  if (!pool) return null;
  const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM users WHERE email = ? LIMIT 1', [
    email.trim().toLowerCase(),
  ]);
  return rows[0] ? rowToMemoryUser(rows[0]) : null;
}

export async function mysqlUpsertUser(user: MemoryUserRecord): Promise<MemoryUserRecord | null> {
  const pool = await getMysqlPool();
  if (!pool) return null;
  const normalizedEmail = user.email.trim().toLowerCase();
  await pool.query(
    `INSERT INTO users (uid, name, email, password_hash, avatar_url, college, university, branch, semester, role, books_shared, books_read)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       name = VALUES(name),
       avatar_url = VALUES(avatar_url),
       college = VALUES(college),
       university = VALUES(university),
       branch = VALUES(branch),
       semester = VALUES(semester),
       role = VALUES(role),
       books_shared = VALUES(books_shared),
       books_read = VALUES(books_read)`,
    [
      user.uid,
      user.name,
      normalizedEmail,
      user.passwordHash || null,
      user.avatarUrl || '',
      user.college || 'VTU Engineering Hub',
      user.university || 'VTU',
      user.branch || 'AIML',
      user.semester || 2,
      user.role || 'reader',
      user.booksShared || 0,
      user.booksRead || 0,
    ]
  );
  return { ...user, email: normalizedEmail };
}
