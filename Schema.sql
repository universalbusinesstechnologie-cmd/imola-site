CREATE TABLE IF NOT EXISTS commandes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT DEFAULT (datetime('now')),
  nom TEXT NOT NULL,
  tel TEXT NOT NULL,
  mode TEXT NOT NULL,
  adresse TEXT,
  paiement TEXT,
  note TEXT,
  lignes TEXT NOT NULL,
  total INTEGER NOT NULL,
  statut TEXT NOT NULL DEFAULT 'nouvelle'
);
CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT DEFAULT (datetime('now')),
  nom TEXT NOT NULL,
  tel TEXT NOT NULL,
  date TEXT NOT NULL,
  heure TEXT NOT NULL,
  personnes TEXT,
  note TEXT,
  statut TEXT NOT NULL DEFAULT 'en attente'
);

-- Sécurité de l'espace gérant
CREATE TABLE IF NOT EXISTS tentatives (
  ip TEXT PRIMARY KEY,
  echecs INTEGER NOT NULL DEFAULT 0,
  bloque_jusqu INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  expire INTEGER NOT NULL
);

-- Contenu géré depuis l'espace gérant
CREATE TABLE IF NOT EXISTS plats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  categorie TEXT NOT NULL,
  nom TEXT NOT NULL,
  description TEXT,
  prix INTEGER NOT NULL,
  ordre INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS photos (
  cle TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  donnees TEXT NOT NULL,
  maj TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reglages (
  cle TEXT PRIMARY KEY,
  valeur TEXT
);
CREATE TABLE IF NOT EXISTS galerie (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  legende TEXT NOT NULL,
  ordre INTEGER NOT NULL DEFAULT 0
);
