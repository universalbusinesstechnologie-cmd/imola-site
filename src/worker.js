const STATUTS_CMD = ['nouvelle', 'en préparation', 'prête', 'livrée', 'annulée'];
const STATUTS_RES = ['en attente', 'confirmée', 'annulée'];
const REGLAGES = ['nom', 'adresse', 'lien_maps', 'tel1', 'tel2', 'whatsapp', 'horaires', 'livraison', 'accueil_texte'];
const TYPES_IMG = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO = 700000; // caractères base64 (environ 500 Ko)
// Site public hébergé sur Netlify : seules ces adresses peuvent appeler l'API
const ORIGINES_SITE = ['https://imola-resto.vercel.app'];
const MAX_ECHECS = 5;
const BLOCAGE_MS = 15 * 60 * 1000;
const SESSION_MS = 8 * 3600 * 1000;

const json = (d, s = 200, extra = {}) => new Response(JSON.stringify(d), {
  status: s,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
});
const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const body = async (req) => { try { return await req.json(); } catch { return null; } };

// Empreinte SHA-256 (hexadécimal) : on ne compare jamais le code en clair
const sha256 = async (s) => {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
};
// Comparaison à temps constant : le temps de réponse ne révèle pas où le code diffère
const egalConstant = (a, b) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
const jeton = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const cookie = (req, nom) => {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + nom + '=([^;]+)'));
  return m ? m[1] : '';
};
const enTetes = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
  'cache-control': 'no-store',
};
const avecCors = (req, r) => {
  const o = req.headers.get('origin') || '';
  if (!ORIGINES_SITE.includes(o)) return r;
  const h = new Headers(r.headers);
  h.set('Access-Control-Allow-Origin', o);
  h.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  h.set('Access-Control-Allow-Headers', 'Content-Type');
  h.set('Vary', 'Origin');
  return new Response(r.body, { status: r.status, headers: h });
};
// En-têtes de sécurité du site public (pages et fichiers statiques)
const enTetesPublic = (r) => {
  const h = new Headers(r.headers);
  h.set('strict-transport-security', 'max-age=31536000');
  h.set('x-frame-options', 'DENY');
  h.set('x-content-type-options', 'nosniff');
  h.set('referrer-policy', 'strict-origin-when-cross-origin');
  h.set('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://wa.me; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://wa.me");
  return new Response(r.body, { status: r.status, headers: h });
};
const securise = (r) => {
  const h = new Headers(r.headers);
  Object.entries(enTetes).forEach(([k, v]) => h.set(k, v));
  return new Response(r.body, { status: r.status, headers: h });
};

async function sessionValide(req, env) {
  const t = cookie(req, 'imola_admin');
  if (!t) return false;
  const r = await env.DB.prepare('SELECT expire FROM sessions WHERE hash = ?').bind(await sha256(t)).first();
  return !!r && r.expire > Date.now();
}

async function connexion(req, env) {
  const now = Date.now();
  const ip = req.headers.get('cf-connecting-ip') || 'inconnu';
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 16) {
    return json({ ok: false, erreur: 'Configuration incomplète' }, 500);
  }
  const t = await env.DB.prepare('SELECT echecs, bloque_jusqu FROM tentatives WHERE ip = ?').bind(ip).first();
  if (t && t.bloque_jusqu > now) {
    return json({ ok: false, erreur: 'Trop de tentatives. Réessayez dans 15 minutes.' }, 429, { 'retry-after': '900' });
  }
  const b = await body(req);
  const code = txt(b && b.code, 200);
  const ok = egalConstant(await sha256(code), await sha256(env.ADMIN_TOKEN));
  if (!ok) {
    const echecs = (t ? t.echecs : 0) + 1;
    const bloque = echecs >= MAX_ECHECS ? now + BLOCAGE_MS : 0;
    const e = bloque ? 0 : echecs;
    await env.DB.prepare(
      'INSERT INTO tentatives (ip, echecs, bloque_jusqu) VALUES (?, ?, ?) ON CONFLICT(ip) DO UPDATE SET echecs = ?, bloque_jusqu = ?'
    ).bind(ip, e, bloque, e, bloque).run();
    await new Promise((r) => setTimeout(r, 600)); // ralentit les essais automatiques
    return json({ ok: false, erreur: 'Code incorrect' }, 401);
  }
  await env.DB.prepare('DELETE FROM tentatives WHERE ip = ?').bind(ip).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expire < ?').bind(now).run();
  const token = jeton();
  await env.DB.prepare('INSERT INTO sessions (hash, expire) VALUES (?, ?)').bind(await sha256(token), now + SESSION_MS).run();
  return json({ ok: true }, 200, {
    'set-cookie': `imola_admin=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_MS / 1000}`,
  });
}

async function deconnexion(req, env) {
  const t = cookie(req, 'imola_admin');
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha256(t)).run();
  return json({ ok: true }, 200, { 'set-cookie': 'imola_admin=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
}

const ADMIN_HTML = "<!doctype html>\n<html lang=\"fr\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta name=\"robots\" content=\"noindex, nofollow\">\n<title>Espace gérant · Imola</title>\n<style>\nbody{font-family:Inter,system-ui,sans-serif;margin:0;background:#FFF8EE;color:#1F2A37}\nheader{background:#fff;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;border-bottom:3px solid #FF8A1F;position:sticky;top:0;z-index:5}\nh1{font-family:Georgia,serif;margin:0;font-size:20px;color:#C2410C}\nnav{display:flex;gap:8px;flex-wrap:wrap}\nmain{padding:18px;max-width:1100px;margin:auto}\nh2{font-size:18px;margin:6px 0 10px}\nh3{font-size:15px;margin:16px 0 8px;color:#C2410C}\n.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:20px}\n.k{background:#fff;border-radius:14px;padding:14px;box-shadow:0 4px 14px rgba(0,0,0,.06);font-size:14px}\n.k b{display:block;font-size:22px;color:#D9480F;margin-top:4px}\n.wrap{overflow-x:auto;margin-bottom:20px}\ntable{width:100%;border-collapse:collapse;background:#fff;border-radius:14px;overflow:hidden;font-size:14px}\nth,td{padding:9px;text-align:left;border-bottom:1px solid #f3e7d6;vertical-align:top}\nth{background:#FFF1E6}\nselect,button,input,textarea{font:inherit;padding:9px 10px;border-radius:10px;border:2px solid #FF8A1F;background:#fff;color:#1F2A37}\ntextarea{width:100%;box-sizing:border-box;min-height:70px}\nbutton{background:#FF8A1F;font-weight:600;cursor:pointer}\nbutton.sec{background:#fff}\nbutton.danger{background:#fff;border-color:#b91c1c;color:#b91c1c}\nbutton:disabled{opacity:.5}\n.tab{background:#fff}\n.tab.on{background:#FF8A1F}\n.form{background:#fff;border-radius:16px;padding:16px;box-shadow:0 4px 14px rgba(0,0,0,.06);display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));align-items:end}\n.form label{display:grid;gap:4px;font-size:13px;font-weight:600}\n.form .pleine{grid-column:1/-1}\n.actions{display:flex;gap:8px;flex-wrap:wrap}\n.apercu{width:120px;height:90px;object-fit:cover;border-radius:10px;background:#FFF1E6}\n.login{max-width:340px;margin:12vh auto;background:#fff;padding:24px;border-radius:18px;box-shadow:0 8px 24px rgba(0,0,0,.08)}\n.login input{width:100%;margin:10px 0;box-sizing:border-box}\n.err{color:#b91c1c;min-height:1.2em}\n.ok{color:#15803d;min-height:1.2em}\n[hidden]{display:none!important}\n</style>\n</head>\n<body>\n<header>\n  <h1>Espace gérant · Imola</h1>\n  <nav id=\"barre\" hidden>\n    <button class=\"tab on\" data-tab=\"suivi\">Suivi</button>\n    <button class=\"tab\" data-tab=\"carte\">Carte</button>\n    <button class=\"tab\" data-tab=\"galerie\">Galerie</button>\n    <button class=\"tab\" data-tab=\"infos\">Infos du site</button>\n    <button class=\"sec\" id=\"sortir\">Se déconnecter</button>\n  </nav>\n</header>\n<main>\n  <section id=\"connexion\" class=\"login\">\n    <h2 style=\"margin:0 0 6px\">Connexion</h2>\n    <p>Entrez le code d'accès. Après 5 essais erronés, l'accès est suspendu 15 minutes.</p>\n    <input id=\"code\" type=\"password\" placeholder=\"Code d'accès\" autocomplete=\"current-password\">\n    <button id=\"entrer\">Entrer</button>\n    <p id=\"msg\" class=\"err\"></p>\n  </section>\n\n  <!-- SUIVI -->\n  <section id=\"t-suivi\" data-section hidden>\n    <div class=\"cards\">\n      <div class=\"k\">Commandes aujourd'hui<b id=\"kCmd\">0</b></div>\n      <div class=\"k\">Chiffre (hors annulées)<b id=\"kCA\">0</b></div>\n      <div class=\"k\">Réservations<b id=\"kRes\">0</b></div>\n      <div class=\"k\">À traiter<b id=\"kNew\">0</b></div>\n    </div>\n    <h2>Commandes</h2>\n    <div class=\"wrap\"><table>\n      <thead><tr><th>Reçue (UTC)</th><th>Client</th><th>Service</th><th>Plats</th><th>Total</th><th>Statut</th></tr></thead>\n      <tbody id=\"cmds\"></tbody>\n    </table></div>\n    <h2>Réservations</h2>\n    <div class=\"wrap\"><table>\n      <thead><tr><th>Reçue (UTC)</th><th>Client</th><th>Pour le</th><th>Personnes</th><th>Demande</th><th>Statut</th></tr></thead>\n      <tbody id=\"resas\"></tbody>\n    </table></div>\n  </section>\n\n  <!-- CARTE -->\n  <section id=\"t-carte\" data-section hidden>\n    <h2>Carte</h2>\n    <p>Choisissez un plat dans la liste pour le modifier, ou créez-en un nouveau. Le numéro d'ordre détermine l'ordre d'affichage ; les plats de même catégorie se suivent.</p>\n    <div class=\"actions\" style=\"margin-bottom:12px\"><button id=\"nouveauPlat\" class=\"sec\">+ Nouveau plat</button></div>\n    <form class=\"form\" id=\"formPlat\">\n      <input type=\"hidden\" id=\"platId\">\n      <label>Catégorie<input id=\"platCat\" list=\"cats\" required placeholder=\"Ex. Pâtes\"></label>\n      <datalist id=\"cats\"></datalist>\n      <label>Nom du plat<input id=\"platNom\" required></label>\n      <label>Prix (FCFA)<input id=\"platPrix\" type=\"number\" min=\"0\" step=\"50\" required></label>\n      <label>Ordre d'affichage<input id=\"platOrdre\" type=\"number\" step=\"10\" value=\"0\"></label>\n      <label class=\"pleine\">Description<textarea id=\"platDesc\"></textarea></label>\n      <label><span>Afficher sur le site</span><select id=\"platVisible\"><option value=\"1\">Oui</option><option value=\"0\">Non (masqué)</option></select></label>\n      <label>Photo (facultatif)<input id=\"platPhoto\" type=\"file\" accept=\"image/*\"></label>\n      <div class=\"pleine actions\">\n        <button type=\"submit\">Enregistrer le plat</button>\n        <button type=\"button\" class=\"danger\" id=\"supprimerPlat\">Supprimer</button>\n        <span id=\"platMsg\" class=\"ok\"></span>\n      </div>\n    </form>\n    <div class=\"wrap\" style=\"margin-top:16px\"><table>\n      <thead><tr><th>Ordre</th><th>Catégorie</th><th>Plat</th><th>Prix</th><th>Photo</th><th>Visible</th><th></th></tr></thead>\n      <tbody id=\"listePlats\"></tbody>\n    </table></div>\n  </section>\n\n  <!-- GALERIE -->\n  <section id=\"t-galerie\" data-section hidden>\n    <h2>Galerie « En image »</h2>\n    <p>Ajoutez les photos du diaporama. Elles apparaissent une à une sur la page d'accueil, dans l'ordre indiqué.</p>\n    <form class=\"form\" id=\"formGal\">\n      <input type=\"hidden\" id=\"galId\">\n      <label>Légende<input id=\"galLeg\" required placeholder=\"Ex. Pizza garnie\"></label>\n      <label>Ordre<input id=\"galOrdre\" type=\"number\" step=\"10\" value=\"0\"></label>\n      <label>Photo<input id=\"galPhoto\" type=\"file\" accept=\"image/*\"></label>\n      <div class=\"actions\"><button type=\"submit\">Enregistrer</button><button type=\"button\" class=\"sec\" id=\"nouvelleGal\">Nouvelle photo</button><span id=\"galMsg\" class=\"ok\"></span></div>\n    </form>\n    <div class=\"wrap\" style=\"margin-top:16px\"><table>\n      <thead><tr><th>Ordre</th><th>Légende</th><th>Photo</th><th></th></tr></thead>\n      <tbody id=\"listeGal\"></tbody>\n    </table></div>\n  </section>\n\n  <!-- INFOS -->\n  <section id=\"t-infos\" data-section hidden>\n    <h2>Infos du site</h2>\n    <form class=\"form\" id=\"formInfos\">\n      <label>Nom du restaurant<input id=\"rNom\"></label>\n      <label>Adresse<input id=\"rAdresse\"></label>\n      <label>Lien Google Maps<input id=\"rMaps\" placeholder=\"https://www.google.com/maps/...\"></label>\n      <label>Téléphone 1<input id=\"rTel1\"></label>\n      <label>Téléphone 2<input id=\"rTel2\"></label>\n      <label>Numéro WhatsApp (sans +, ex. 221778288117)<input id=\"rWa\"></label>\n      <label>Horaires<input id=\"rHoraires\"></label>\n      <label>Zone de livraison<input id=\"rLivraison\"></label>\n      <label class=\"pleine\">Texte d'accueil<textarea id=\"rAccueil\"></textarea></label>\n      <div class=\"pleine actions\"><button type=\"submit\">Enregistrer les infos</button><span id=\"infosMsg\" class=\"ok\"></span></div>\n    </form>\n    <h3>Photos</h3>\n    <div class=\"form\">\n      <label>Logo (en-tête et accueil)<input id=\"fLogo\" type=\"file\" accept=\"image/*\"></label>\n      <div><img id=\"aLogo\" class=\"apercu\" alt=\"\" hidden><button class=\"sec danger\" id=\"retirerLogo\" hidden>Retirer le logo</button></div>\n      <label>Façade (section Infos)<input id=\"fFacade\" type=\"file\" accept=\"image/*\"></label>\n      <div><img id=\"aFacade\" class=\"apercu\" alt=\"\" hidden><button class=\"sec danger\" id=\"retirerFacade\" hidden>Retirer la façade</button></div>\n      <span id=\"photoMsg\" class=\"ok pleine\"></span>\n    </div>\n  </section>\n</main>\n<script src=\"/admin.js\" defer></script>\n</body>\n</html>\n";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        if (req.method === 'OPTIONS') return avecCors(req, new Response(null, { status: 204 }));
        return avecCors(req, await api(req, env, url));
      }
      if (url.pathname === '/admin' || url.pathname === '/admin/') {
        return securise(new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
      }
      if (url.pathname === '/admin.html') {
        return Response.redirect(new URL('/admin', url).toString(), 301);
      }
      return enTetesPublic(await env.ASSETS.fetch(req));
    } catch (e) {
      return json({ ok: false, erreur: 'Erreur serveur' }, 500);
    }
  },
};

const cleValide = (c) => /^[a-z0-9-]{1,60}$/.test(c || '');
const entier = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

// Photo autorisée : logo, façade, plat existant, ou galerie existante
async function cleAutorisee(env, c) {
  if (c === 'logo' || c === 'facade') return true;
  const m = c.match(/^(plat|galerie)-(\d+)$/);
  if (!m) return false;
  const table = m[1] === 'plat' ? 'plats' : 'galerie';
  return !!(await env.DB.prepare(`SELECT id FROM ${table} WHERE id = ?`).bind(Number(m[2])).first());
}

async function api(req, env, url) {
  const p = url.pathname, m = req.method;

  // Public : contenu du site
  if (p === '/api/site' && m === 'GET') {
    const reg = {};
    for (const r of (await env.DB.prepare('SELECT cle, valeur FROM reglages').all()).results) reg[r.cle] = r.valeur;
    const plats = (await env.DB.prepare(
      'SELECT id, categorie, nom, description, prix, (SELECT COUNT(*) FROM photos WHERE cle = \'plat-\' || plats.id) AS a_photo FROM plats WHERE visible = 1 ORDER BY ordre, id'
    ).all()).results;
    const galerie = (await env.DB.prepare(
      'SELECT id, legende, (SELECT COUNT(*) FROM photos WHERE cle = \'galerie-\' || galerie.id) AS a_photo FROM galerie ORDER BY ordre, id'
    ).all()).results.filter((g) => g.a_photo).map((g) => ({ url: `/api/photo/galerie-${g.id}`, legende: g.legende }));
    const photos = {};
    for (const c of ['logo', 'facade']) {
      if (await env.DB.prepare('SELECT cle FROM photos WHERE cle = ?').bind(c).first()) photos[c] = `/api/photo/${c}`;
    }
    return json({
      ok: true, reglages: reg, photos, galerie,
      plats: plats.map((x) => ({ id: x.id, categorie: x.categorie, nom: x.nom, description: x.description, prix: x.prix, img: x.a_photo ? `/api/photo/plat-${x.id}` : '' })),
    }, 200, { 'cache-control': 'no-cache' });
  }

  // Public : une photo
  if (p.startsWith('/api/photo/') && m === 'GET') {
    const c = p.slice('/api/photo/'.length);
    if (!cleValide(c)) return json({ ok: false }, 404);
    const r = await env.DB.prepare('SELECT type, donnees FROM photos WHERE cle = ?').bind(c).first();
    if (!r) return json({ ok: false, erreur: 'Photo introuvable' }, 404);
    const octets = Uint8Array.from(atob(r.donnees), (x) => x.charCodeAt(0));
    return new Response(octets, { headers: { 'content-type': r.type, 'cache-control': 'public, max-age=3600' } });
  }

  // Client : enregistrer une commande (le total est recalculé par le serveur)
  if (p === '/api/commandes' && m === 'POST') {
    const b = await body(req);
    if (!b) return json({ ok: false, erreur: 'Requête invalide' }, 400);
    const mode = b.mode === 'retrait' ? 'retrait' : 'livraison';
    const nom = txt(b.nom, 100), tel = txt(b.tel, 30);
    const demandes = (Array.isArray(b.lignes) ? b.lignes : []).slice(0, 40);
    if (!nom || !tel || !demandes.length) return json({ ok: false, erreur: 'Champs manquants' }, 400);
    const lignes = [];
    let total = 0;
    for (const l of demandes) {
      const nomPlat = txt(l && l.n, 120);
      const q = Math.round(Number(l && l.q));
      if (!nomPlat || !Number.isFinite(q) || q < 1 || q > 50) return json({ ok: false, erreur: 'Quantité invalide' }, 400);
      const plat = await env.DB.prepare('SELECT nom, prix FROM plats WHERE nom = ? AND visible = 1').bind(nomPlat).first();
      if (!plat) return json({ ok: false, erreur: 'Plat indisponible : ' + nomPlat }, 400);
      lignes.push({ n: plat.nom, q, p: plat.prix });
      total += plat.prix * q;
    }
    if (total <= 0) return json({ ok: false, erreur: 'Total invalide' }, 400);
    const adresse = mode === 'livraison' ? txt(b.adresse, 200) : '';
    if (mode === 'livraison' && !adresse) return json({ ok: false, erreur: 'Adresse requise' }, 400);
    const r = await env.DB.prepare(
      'INSERT INTO commandes (nom, tel, mode, adresse, paiement, note, lignes, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(nom, tel, mode, adresse, txt(b.paiement, 60), txt(b.note, 300), JSON.stringify(lignes), total).run();
    return json({ ok: true, id: r.meta.last_row_id, total });
  }

  // Client : enregistrer une réservation
  if (p === '/api/reservations' && m === 'POST') {
    const b = await body(req);
    if (!b) return json({ ok: false, erreur: 'Requête invalide' }, 400);
    const nom = txt(b.nom, 100), tel = txt(b.tel, 30), date = txt(b.date, 10), heure = txt(b.heure, 5);
    if (!nom || !tel || !date || !heure) return json({ ok: false, erreur: 'Champs manquants' }, 400);
    const r = await env.DB.prepare(
      'INSERT INTO reservations (nom, tel, date, heure, personnes, note) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(nom, tel, date, heure, txt(b.personnes, 10), txt(b.note, 300)).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }

  // Espace gérant : connexion et déconnexion
  if (p === '/api/admin/login' && m === 'POST') return connexion(req, env);
  if (p === '/api/admin/logout' && m === 'POST') return deconnexion(req, env);

  // Espace gérant : le reste exige une session valide
  if (p.startsWith('/api/admin/')) {
    if (!(await sessionValide(req, env))) return json({ ok: false, erreur: 'Session expirée' }, 401);
    return adminApi(req, env, p, m);
  }

  return json({ ok: false, erreur: 'Introuvable' }, 404);
}

async function adminApi(req, env, p, m) {
  const b = (await body(req)) || {};

  if (p === '/api/admin/resume' && m === 'GET') {
    const c = await env.DB.prepare('SELECT * FROM commandes ORDER BY id DESC LIMIT 100').all();
    const r = await env.DB.prepare('SELECT * FROM reservations ORDER BY id DESC LIMIT 100').all();
    return json({
      ok: true,
      commandes: c.results.map((x) => ({ ...x, lignes: JSON.parse(x.lignes || '[]') })),
      reservations: r.results,
    });
  }

  if (p === '/api/admin/statut' && m === 'POST') {
    const id = Number(b.id);
    if (b.type === 'commande' && STATUTS_CMD.includes(b.statut)) {
      await env.DB.prepare('UPDATE commandes SET statut = ? WHERE id = ?').bind(b.statut, id).run();
    } else if (b.type === 'reservation' && STATUTS_RES.includes(b.statut)) {
      await env.DB.prepare('UPDATE reservations SET statut = ? WHERE id = ?').bind(b.statut, id).run();
    } else {
      return json({ ok: false, erreur: 'Données invalides' }, 400);
    }
    return json({ ok: true });
  }

  // Contenu : tout ce qui est géré depuis l'espace gérant
  if (p === '/api/admin/contenu' && m === 'GET') {
    const reg = {};
    for (const r of (await env.DB.prepare('SELECT cle, valeur FROM reglages').all()).results) reg[r.cle] = r.valeur;
    const plats = (await env.DB.prepare(
      'SELECT id, categorie, nom, description, prix, ordre, visible, (SELECT COUNT(*) FROM photos WHERE cle = \'plat-\' || plats.id) AS a_photo FROM plats ORDER BY ordre, id'
    ).all()).results;
    const galerie = (await env.DB.prepare(
      'SELECT id, legende, ordre, (SELECT COUNT(*) FROM photos WHERE cle = \'galerie-\' || galerie.id) AS a_photo FROM galerie ORDER BY ordre, id'
    ).all()).results;
    const photos = {};
    for (const c of ['logo', 'facade']) {
      photos[c] = !!(await env.DB.prepare('SELECT cle FROM photos WHERE cle = ?').bind(c).first());
    }
    return json({ ok: true, reglages: reg, plats, galerie, photos });
  }

  if (p === '/api/admin/plat' && m === 'POST') {
    const nom = txt(b.nom, 120), categorie = txt(b.categorie, 60), description = txt(b.description, 300);
    const prix = entier(b.prix, 0, 10000000), ordre = entier(b.ordre ?? 0, -100000, 100000) ?? 0;
    if (!nom || !categorie || prix === null) return json({ ok: false, erreur: 'Nom, catégorie et prix obligatoires' }, 400);
    const visible = b.visible === false ? 0 : 1;
    if (b.id) {
      await env.DB.prepare('UPDATE plats SET categorie = ?, nom = ?, description = ?, prix = ?, ordre = ?, visible = ? WHERE id = ?')
        .bind(categorie, nom, description, prix, ordre, visible, Number(b.id)).run();
      return json({ ok: true, id: Number(b.id) });
    }
    const r = await env.DB.prepare('INSERT INTO plats (categorie, nom, description, prix, ordre, visible) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(categorie, nom, description, prix, ordre, visible).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }

  if (p === '/api/admin/plat/supprimer' && m === 'POST') {
    const id = Number(b.id);
    await env.DB.prepare('DELETE FROM plats WHERE id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM photos WHERE cle = ?').bind('plat-' + id).run();
    return json({ ok: true });
  }

  if (p === '/api/admin/galerie' && m === 'POST') {
    const legende = txt(b.legende, 120), ordre = entier(b.ordre ?? 0, -100000, 100000) ?? 0;
    if (!legende) return json({ ok: false, erreur: 'Légende obligatoire' }, 400);
    if (b.id) {
      await env.DB.prepare('UPDATE galerie SET legende = ?, ordre = ? WHERE id = ?').bind(legende, ordre, Number(b.id)).run();
      return json({ ok: true, id: Number(b.id) });
    }
    const r = await env.DB.prepare('INSERT INTO galerie (legende, ordre) VALUES (?, ?)').bind(legende, ordre).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }

  if (p === '/api/admin/galerie/supprimer' && m === 'POST') {
    const id = Number(b.id);
    await env.DB.prepare('DELETE FROM galerie WHERE id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM photos WHERE cle = ?').bind('galerie-' + id).run();
    return json({ ok: true });
  }

  if (p === '/api/admin/reglages' && m === 'POST') {
    const v = b.valeurs || {};
    for (const k of REGLAGES) {
      if (k in v) await env.DB.prepare('INSERT OR REPLACE INTO reglages (cle, valeur) VALUES (?, ?)').bind(k, txt(v[k], 400)).run();
    }
    return json({ ok: true });
  }

  if (p === '/api/admin/photo' && m === 'POST') {
    const c = String(b.cle || '');
    if (!cleValide(c) || !(await cleAutorisee(env, c))) return json({ ok: false, erreur: 'Emplacement inconnu' }, 400);
    if (!TYPES_IMG.includes(b.type)) return json({ ok: false, erreur: 'Format non accepté (JPG, PNG ou WebP)' }, 400);
    const d = String(b.donnees || '');
    if (!d || d.length > MAX_PHOTO) return json({ ok: false, erreur: 'Photo trop lourde, choisissez une image plus petite' }, 400);
    await env.DB.prepare('INSERT OR REPLACE INTO photos (cle, type, donnees, maj) VALUES (?, ?, ?, datetime(\'now\'))').bind(c, b.type, d).run();
    return json({ ok: true });
  }

  if (p === '/api/admin/photo/supprimer' && m === 'POST') {
    const c = String(b.cle || '');
    if (!cleValide(c)) return json({ ok: false, erreur: 'Emplacement invalide' }, 400);
    await env.DB.prepare('DELETE FROM photos WHERE cle = ?').bind(c).run();
    return json({ ok: true });
  }

  return json({ ok: false, erreur: 'Introuvable' }, 404);
}
