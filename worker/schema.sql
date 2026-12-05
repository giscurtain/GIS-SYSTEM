PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  second_phone TEXT,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

CREATE TABLE IF NOT EXISTS quotations (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  quotation_date TEXT NOT NULL,
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  advance REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  notes TEXT,
  terms TEXT,
  status TEXT NOT NULL DEFAULT 'Draft',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  display_ref TEXT UNIQUE,
  historical_ref TEXT,
  installation_charges REAL NOT NULL DEFAULT 0,
  transport_charges REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_quotations_customer ON quotations(customer_id);

CREATE TABLE IF NOT EXISTS quotation_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  qty REAL NOT NULL,
  rate REAL NOT NULL,
  amount REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  quotation_id TEXT NOT NULL UNIQUE REFERENCES quotations(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  invoice_date TEXT NOT NULL,
  subtotal REAL NOT NULL,
  discount REAL NOT NULL,
  total REAL NOT NULL,
  advance REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Issued',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  display_ref TEXT UNIQUE,
  historical_ref TEXT,
  installation_charges REAL NOT NULL DEFAULT 0,
  transport_charges REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  qty REAL NOT NULL,
  rate REAL NOT NULL,
  amount REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS quotation_sequences (quotation_date TEXT PRIMARY KEY, last_sequence INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS manual_invoices (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  invoice_date TEXT NOT NULL,
  subtotal REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  advance REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  notes TEXT,
  terms TEXT,
  status TEXT NOT NULL DEFAULT 'Issued',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  display_ref TEXT UNIQUE,
  historical_ref TEXT,
  installation_charges REAL NOT NULL DEFAULT 0,
  transport_charges REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS manual_invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id TEXT NOT NULL REFERENCES manual_invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  qty REAL NOT NULL,
  rate REAL NOT NULL,
  amount REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS invoice_sequences (invoice_date TEXT PRIMARY KEY,last_sequence INTEGER NOT NULL DEFAULT 0);
