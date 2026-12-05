const $ = s => document.querySelector(s);
const fmt = n => Number(n).toLocaleString('fr-FR') + ' FCFA';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CMD = ['nouvelle','en préparation','prête','livrée','annulée'];
const RES = ['en attente','confirmée','annulée'];
let contenu = null;

async function api(path, opt = {}) {
  const r = await fetch(path, { method: opt.method || 'GET', headers: { 'Content-Type': 'application/json' }, body: opt.body, credentials: 'same-origin' });
  const d = await r.json().catch(() => ({ ok: false }));
  d.status = r.status;
  return d;
}
function afficherConnexion(msg = '') {
  $('#msg').textContent = msg;
  $('#connexion').hidden = false; $('#barre').hidden = true;
  document.querySelectorAll('[data-section]').forEach(s => s.hidden = true);
}
function montrer(nom) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === nom));
  document.querySelectorAll('[data-section]').forEach(s => s.hidden = s.id !== 't-' + nom);
  if (nom === 'carte' || nom === 'galerie' || nom === 'infos') chargerContenu();
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => montrer(b.dataset.tab)));

// Compression : image redimensionnée, format JPEG, pour rester légère
async function compresser(file) {
  const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = URL.createObjectURL(file); });
  for (const [max, q] of [[900, .8], [700, .7], [560, .6]]) {
    const r = Math.min(1, max / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const d = c.toDataURL('image/jpeg', q).split(',')[1];
    if (d.length <= 700000) return d;
  }
  throw new Error('Image trop lourde');
}
async function envoyerPhoto(cle, file) {
  const donnees = await compresser(file);
  return api('/api/admin/photo', { method: 'POST', body: JSON.stringify({ cle, type: 'image/jpeg', donnees }) });
}

// SUIVI (commandes et réservations)
async function chargerSuivi() {
  const d = await api('/api/admin/resume');
  if (d.status === 401) { afficherConnexion(); return; }
  if (!d.ok) return;
  const today = new Date().toISOString().slice(0, 10);
  const cmds = d.commandes, resas = d.reservations;
  $('#cmds').innerHTML = cmds.map(c => `<tr><td>${esc(c.created_at)}</td><td><b>${esc(c.nom)}</b><br>${esc(c.tel)}</td>
      <td>${esc(c.mode)}${c.adresse ? '<br>' + esc(c.adresse) : ''}<br><small>${esc(c.paiement)}</small></td>
      <td>${c.lignes.map(l => `${l.q} × ${esc(l.n)}`).join('<br>')}${c.note ? '<br><i>' + esc(c.note) + '</i>' : ''}</td>
      <td>${fmt(c.total)}</td><td>${select(CMD, c.statut, c.id, 'commande')}</td></tr>`).join('') || '<tr><td colspan="6">Aucune commande</td></tr>';
  $('#resas').innerHTML = resas.map(r => `<tr><td>${esc(r.created_at)}</td><td><b>${esc(r.nom)}</b><br>${esc(r.tel)}</td>
      <td>${esc(r.date)} · ${esc(r.heure)}</td><td>${esc(r.personnes)}</td><td>${esc(r.note)}</td><td>${select(RES, r.statut, r.id, 'reservation')}</td></tr>`).join('') || '<tr><td colspan="6">Aucune réservation</td></tr>';
  const ca = cmds.filter(c => c.statut !== 'annulée').reduce((s, c) => s + c.total, 0);
  $('#kCmd').textContent = cmds.filter(c => (c.created_at || '').startsWith(today)).length;
  $('#kCA').textContent = fmt(ca);
  $('#kRes').textContent = resas.length;
  $('#kNew').textContent = cmds.filter(c => c.statut === 'nouvelle').length + resas.filter(r => r.statut === 'en attente').length;
}
function select(opts, val, id, type) {
  return `<select data-id="${id}" data-type="${type}">${opts.map(o => `<option${o === val ? ' selected' : ''}>${o}</option>`).join('')}</select> <button data-save="${type}" data-id="${id}">OK</button>`;
}

// CONTENU (carte, galerie, infos)
async function chargerContenu() {
  const d = await api('/api/admin/contenu');
  if (d.status === 401) { afficherConnexion(); return; }
  if (!d.ok) return;
  contenu = d;
  const cats = [...new Set(d.plats.map(p => p.categorie))];
  $('#cats').innerHTML = cats.map(c => `<option value="${esc(c)}">`).join('');
  $('#listePlats').innerHTML = d.plats.map(p => `<tr>
      <td>${p.ordre}</td><td>${esc(p.categorie)}</td><td><b>${esc(p.nom)}</b><br><small>${esc(p.description)}</small></td>
      <td>${fmt(p.prix)}</td><td>${p.a_photo ? '✓' : '—'}</td><td>${p.visible ? 'Oui' : 'Non'}</td>
      <td><button class="sec" data-edit="${p.id}">Modifier</button></td></tr>`).join('') || '<tr><td colspan="7">Aucun plat</td></tr>';
  $('#listeGal').innerHTML = d.galerie.map(g => `<tr><td>${g.ordre}</td><td>${esc(g.legende)}</td><td>${g.a_photo ? '✓' : '—'}</td>
      <td><button class="sec" data-egal="${g.id}">Modifier</button> <button class="danger" data-dgal="${g.id}">Supprimer</button></td></tr>`).join('') || '<tr><td colspan="4">Aucune photo</td></tr>';
  const r = d.reglages;
  for (const [id, cle] of [['rNom','nom'],['rAdresse','adresse'],['rMaps','lien_maps'],['rTel1','tel1'],['rTel2','tel2'],['rWa','whatsapp'],['rHoraires','horaires'],['rLivraison','livraison'],['rAccueil','accueil_texte']]) {
    if (document.activeElement !== $('#' + id)) $('#' + id).value = r[cle] || '';
  }
  for (const c of ['logo', 'facade']) {
    const img = $(c === 'logo' ? '#aLogo' : '#aFacade');
    img.hidden = !d.photos[c];
    img.src = d.photos[c] ? `/api/photo/${c}?v=${Date.now()}` : '';
    $(c === 'logo' ? '#retirerLogo' : '#retirerFacade').hidden = !d.photos[c];
  }
}
function viderFormPlat() {
  $('#platId').value = ''; $('#platCat').value = ''; $('#platNom').value = ''; $('#platPrix').value = '';
  $('#platOrdre').value = '0'; $('#platDesc').value = ''; $('#platVisible').value = '1'; $('#platPhoto').value = '';
}
$('#nouveauPlat').addEventListener('click', viderFormPlat);
document.addEventListener('click', async e => {
  const t = e.target;
  const ok = async (f) => { try { await f(); } catch (err) { alert('Erreur : ' + err.message); } };
  if (t.dataset.edit) {
    const p = contenu.plats.find(x => x.id == t.dataset.edit);
    $('#platId').value = p.id; $('#platCat').value = p.categorie; $('#platNom').value = p.nom;
    $('#platPrix').value = p.prix; $('#platOrdre').value = p.ordre; $('#platDesc').value = p.description || '';
    $('#platVisible').value = p.visible ? '1' : '0';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  if (t.dataset.egal) {
    const g = contenu.galerie.find(x => x.id == t.dataset.egal);
    $('#galId').value = g.id; $('#galLeg').value = g.legende; $('#galOrdre').value = g.ordre;
  }
  if (t.dataset.dgal) {
    if (!confirm('Supprimer cette photo de la galerie ?')) return;
    await api('/api/admin/galerie/supprimer', { method: 'POST', body: JSON.stringify({ id: t.dataset.dgal }) });
    chargerContenu();
  }
  if (t.dataset.save) {
    const sel = document.querySelector(`select[data-type="${t.dataset.save}"][data-id="${t.dataset.id}"]`);
    const r = await api('/api/admin/statut', { method: 'POST', body: JSON.stringify({ type: t.dataset.save, id: t.dataset.id, statut: sel.value }) });
    t.textContent = r.ok ? '✓' : 'Erreur';
    setTimeout(() => t.textContent = 'OK', 1200);
  }
  if (t.id === 'supprimerPlat') {
    if (!$('#platId').value) return;
    if (!confirm('Supprimer ce plat et sa photo ?')) return;
    await api('/api/admin/plat/supprimer', { method: 'POST', body: JSON.stringify({ id: $('#platId').value }) });
    viderFormPlat(); chargerContenu();
  }
  if (t.id === 'nouvelleGal') { $('#galId').value = ''; $('#galLeg').value = ''; $('#galOrdre').value = '0'; $('#galPhoto').value = ''; }
  if (t.id === 'retirerLogo' || t.id === 'retirerFacade') {
    const c = t.id === 'retirerLogo' ? 'logo' : 'facade';
    await api('/api/admin/photo/supprimer', { method: 'POST', body: JSON.stringify({ cle: c }) });
    chargerContenu();
  }
});

$('#formPlat').addEventListener('submit', async e => {
  e.preventDefault();
  const body = { id: $('#platId').value || undefined, categorie: $('#platCat').value, nom: $('#platNom').value,
    prix: $('#platPrix').value, ordre: $('#platOrdre').value, description: $('#platDesc').value, visible: $('#platVisible').value === '1' };
  const r = await api('/api/admin/plat', { method: 'POST', body: JSON.stringify(body) });
  if (!r.ok) { $('#platMsg').className = 'err'; $('#platMsg').textContent = r.erreur || 'Enregistrement impossible'; return; }
  const f = $('#platPhoto').files[0];
  if (f) {
    try {
      const p = await envoyerPhoto('plat-' + r.id, f);
      if (!p.ok) throw new Error(p.erreur);
    } catch (err) { $('#platMsg').className = 'err'; $('#platMsg').textContent = 'Plat enregistré, photo refusée : ' + err.message; chargerContenu(); return; }
  }
  $('#platMsg').className = 'ok'; $('#platMsg').textContent = 'Enregistré.';
  $('#platId').value = r.id; $('#platPhoto').value = '';
  chargerContenu();
});

$('#formGal').addEventListener('submit', async e => {
  e.preventDefault();
  const r = await api('/api/admin/galerie', { method: 'POST', body: JSON.stringify({ id: $('#galId').value || undefined, legende: $('#galLeg').value, ordre: $('#galOrdre').value }) });
  if (!r.ok) { $('#galMsg').className = 'err'; $('#galMsg').textContent = r.erreur; return; }
  const f = $('#galPhoto').files[0];
  if (f) {
    try { const p = await envoyerPhoto('galerie-' + r.id, f); if (!p.ok) throw new Error(p.erreur); }
    catch (err) { $('#galMsg').className = 'err'; $('#galMsg').textContent = 'Légende enregistrée, photo refusée : ' + err.message; chargerContenu(); return; }
  }
  $('#galMsg').className = 'ok'; $('#galMsg').textContent = 'Enregistré.';
  $('#galId').value = ''; $('#galPhoto').value = '';
  chargerContenu();
});

$('#formInfos').addEventListener('submit', async e => {
  e.preventDefault();
  const valeurs = { nom: $('#rNom').value, adresse: $('#rAdresse').value, lien_maps: $('#rMaps').value, tel1: $('#rTel1').value,
    tel2: $('#rTel2').value, whatsapp: $('#rWa').value, horaires: $('#rHoraires').value, livraison: $('#rLivraison').value, accueil_texte: $('#rAccueil').value };
  const r = await api('/api/admin/reglages', { method: 'POST', body: JSON.stringify({ valeurs }) });
  $('#infosMsg').className = r.ok ? 'ok' : 'err';
  $('#infosMsg').textContent = r.ok ? 'Infos enregistrées.' : 'Enregistrement impossible.';
});
for (const [id, cle] of [['#fLogo', 'logo'], ['#fFacade', 'facade']]) {
  $(id).addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    $('#photoMsg').className = 'ok'; $('#photoMsg').textContent = 'Envoi en cours…';
    try {
      const p = await envoyerPhoto(cle, f);
      if (!p.ok) throw new Error(p.erreur);
      $('#photoMsg').textContent = 'Photo enregistrée.';
    } catch (err) { $('#photoMsg').className = 'err'; $('#photoMsg').textContent = 'Refusée : ' + err.message; }
    e.target.value = ''; chargerContenu();
  });
}

$('#entrer').addEventListener('click', async () => {
  $('#msg').textContent = '';
  const r = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ code: $('#code').value }) });
  if (r.ok) { $('#code').value = ''; afficherAccueil(); }
  else $('#msg').textContent = r.erreur || 'Connexion impossible.';
});
$('#code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#entrer').click(); });
$('#sortir').addEventListener('click', async () => { await api('/api/admin/logout', { method: 'POST' }); afficherConnexion('Vous êtes déconnecté.'); });
function afficherAccueil() {
  $('#connexion').hidden = true; $('#barre').hidden = false; montrer('suivi'); chargerSuivi();
}
setInterval(() => { if (!$('#t-suivi').hidden && !$('#barre').hidden) chargerSuivi(); }, 30000);
(async () => { const d = await api('/api/admin/resume'); if (d.status === 401) afficherConnexion(); else afficherAccueil(); })();
