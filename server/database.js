/**
 * SQLite 数据库封装（better-sqlite3，全部同步 API）
 * 所有写入均使用参数化 prepared statement，符合安全规范
 */
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.resolve(__dirname, '..', 'data', 'resource_insight.db');

// 确保目录存在
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      unit       TEXT NOT NULL,
      category   TEXT NOT NULL,
      color      TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS consumption_monthly (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      product    TEXT NOT NULL,
      month      TEXT NOT NULL,
      customer   TEXT NOT NULL,
      value      REAL NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(product, month, customer)
    );
    CREATE INDEX IF NOT EXISTS idx_cm_product_month ON consumption_monthly(product, month);
    CREATE INDEX IF NOT EXISTS idx_cm_product_cust  ON consumption_monthly(product, customer);

    CREATE TABLE IF NOT EXISTS consumption_daily (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      product    TEXT NOT NULL,
      date       TEXT NOT NULL,
      customer   TEXT NOT NULL,
      value      REAL NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(product, date, customer)
    );
    CREATE INDEX IF NOT EXISTS idx_cd_product_date ON consumption_daily(product, date);

    CREATE TABLE IF NOT EXISTS task_logs (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      task_type  TEXT NOT NULL,
      product    TEXT,
      level      TEXT DEFAULT 'info',
      message    TEXT,
      detail     TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_tl_created ON task_logs(created_at DESC);
  `);
}

/**
 * 增量迁移：给 consumption_monthly 增加云霄相关字段（idempotent）
 * 对应变更：openspec/changes/integrate-yunxiao-data-source/design.md §5
 * SQLite 不支持 IF NOT EXISTS for ADD COLUMN，因此先查 PRAGMA table_info
 */
function applyMigrations() {
  const cols = db
    .prepare('PRAGMA table_info(consumption_monthly)')
    .all()
    .map((c) => c.name);
  const additions = [
    { name: 'app_id', ddl: 'TEXT' },
    { name: 'uin', ddl: 'TEXT' },
    { name: 'instance_family', ddl: 'TEXT' },
    { name: 'region', ddl: 'TEXT' },
    { name: 'source', ddl: "TEXT DEFAULT 'mock'" },
    { name: 'raw_payload', ddl: 'TEXT' }
  ];
  for (const a of additions) {
    if (!cols.includes(a.name)) {
      // 字段名 / 类型来自上方白名单常量，不掺入用户输入；纯 DDL 无 SQL 注入风险
      db.exec(`ALTER TABLE consumption_monthly ADD COLUMN ${a.name} ${a.ddl}`);
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_cm_appid  ON consumption_monthly(product, app_id);
    CREATE INDEX IF NOT EXISTS idx_cm_source ON consumption_monthly(source);
  `);
}

initSchema();
applyMigrations();

// ============ Products ============
const stmtUpsertProduct = db.prepare(`
  INSERT INTO products (id, name, unit, category, color)
  VALUES (@id, @name, @unit, @category, @color)
  ON CONFLICT(id) DO UPDATE SET
    name=excluded.name, unit=excluded.unit,
    category=excluded.category, color=excluded.color,
    updated_at=CURRENT_TIMESTAMP
`);
const stmtListProducts = db.prepare('SELECT * FROM products ORDER BY rowid ASC');

function upsertProduct(p) {
  stmtUpsertProduct.run({
    id: p.id,
    name: p.name,
    unit: p.unit,
    category: p.category,
    color: p.color || null
  });
}
function listProducts() {
  return stmtListProducts.all();
}

// ============ Monthly ============
// 升级版 upsert：兼容云霄真实数据写入 6 个新字段；mock 路径传 null/默认即可
const stmtUpsertMonthly = db.prepare(`
  INSERT INTO consumption_monthly
    (product, month, customer, value, app_id, uin, instance_family, region, source, raw_payload)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(product, month, customer) DO UPDATE SET
    value           = excluded.value,
    app_id          = COALESCE(excluded.app_id, consumption_monthly.app_id),
    uin             = COALESCE(excluded.uin, consumption_monthly.uin),
    instance_family = COALESCE(excluded.instance_family, consumption_monthly.instance_family),
    region          = COALESCE(excluded.region, consumption_monthly.region),
    source          = excluded.source,
    raw_payload     = excluded.raw_payload,
    updated_at      = CURRENT_TIMESTAMP
`);
const txUpsertMonthlyBatch = db.transaction((rows) => {
  for (const r of rows) {
    stmtUpsertMonthly.run(
      r.product,
      r.month,
      r.customer,
      r.value,
      r.app_id,
      r.uin,
      r.instance_family,
      r.region,
      r.source,
      r.raw_payload
    );
  }
});

/**
 * 批量写入月度快照
 * @param {Array<object>} rows  支持字段：product/month/customer/value
 *   + 可选: app_id / uin / instance_family / region / source / raw_payload
 */
function upsertMonthlyBatch(rows) {
  const normalized = rows
    .filter((r) => r && r.customer && r.month)
    .map((r) => ({
      product: String(r.product),
      month: String(r.month),
      customer: String(r.customer).trim().slice(0, 64),
      value: Number(r.value) || 0,
      app_id: r.app_id ? String(r.app_id) : null,
      uin: r.uin ? String(r.uin) : null,
      instance_family: r.instance_family ? String(r.instance_family) : null,
      region: r.region ? String(r.region) : null,
      source: r.source ? String(r.source) : 'mock',
      raw_payload: r.raw_payload ? String(r.raw_payload).slice(0, 16000) : null
    }));
  if (normalized.length === 0) return 0;
  txUpsertMonthlyBatch(normalized);
  return normalized.length;
}

const stmtMonthlyByProductMonth = db.prepare(
  'SELECT customer, value FROM consumption_monthly WHERE product = ? AND month = ? ORDER BY value DESC'
);
const stmtMonthlyByProduct = db.prepare(
  'SELECT month, customer, value FROM consumption_monthly WHERE product = ? ORDER BY month ASC, value DESC'
);
const stmtMonthsByProduct = db.prepare(
  'SELECT DISTINCT month FROM consumption_monthly WHERE product = ? ORDER BY month ASC'
);
const stmtTotalByMonth = db.prepare(
  'SELECT month, SUM(value) AS total FROM consumption_monthly WHERE product = ? GROUP BY month ORDER BY month ASC'
);
const stmtCustomersByMonth = db.prepare(
  'SELECT COUNT(DISTINCT customer) AS cnt FROM consumption_monthly WHERE product = ? AND month = ?'
);
const stmtMonthlyValuesByCustomer = db.prepare(
  `SELECT month, value FROM consumption_monthly
   WHERE product = ? AND customer = ? AND month <= ?
   ORDER BY month DESC LIMIT ?`
);

function getMonthly(product, month) {
  return stmtMonthlyByProductMonth.all(String(product), String(month));
}
function getAllMonthly(product) {
  return stmtMonthlyByProduct.all(String(product));
}
function getMonths(product) {
  return stmtMonthsByProduct.all(String(product)).map((r) => r.month);
}
function getTotalsByMonth(product) {
  return stmtTotalByMonth.all(String(product));
}
function countCustomers(product, month) {
  const r = stmtCustomersByMonth.get(String(product), String(month));
  return r ? r.cnt : 0;
}
function getCustomerHistory(product, customer, beforeMonth, limit = 6) {
  return stmtMonthlyValuesByCustomer.all(String(product), String(customer), String(beforeMonth), Number(limit));
}

// ============ Logs ============
const stmtLog = db.prepare(`
  INSERT INTO task_logs (task_type, product, level, message, detail)
  VALUES (?, ?, ?, ?, ?)
`);
const stmtListLogs = db.prepare('SELECT * FROM task_logs ORDER BY id DESC LIMIT ?');

function writeLog({ task_type, product = null, level = 'info', message = '', detail = null }) {
  stmtLog.run(task_type, product, level, String(message).slice(0, 500), detail ? String(detail).slice(0, 1000) : null);
}
function listLogs(limit = 100) {
  return stmtListLogs.all(Number(limit));
}

// ============ Stats ============
const stmtCountAllRows = db.prepare('SELECT COUNT(*) AS cnt FROM consumption_monthly');
function countAllRows() {
  return stmtCountAllRows.get().cnt;
}

module.exports = {
  db,
  upsertProduct,
  listProducts,
  upsertMonthlyBatch,
  getMonthly,
  getAllMonthly,
  getMonths,
  getTotalsByMonth,
  countCustomers,
  getCustomerHistory,
  writeLog,
  listLogs,
  countAllRows
};
