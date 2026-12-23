// ---------- Archivio locale ----------
const apriDB = () => new Promise((ok, no) => { const r = indexedDB.open('stipendi', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let _db; const db = () => _db ||= apriDB();
const kv = async (modo, f) => { const t = (await db()).transaction('kv', modo), r = f(t.objectStore('kv')); return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };
const leggi = k => kv('readonly', s => s.get(k)), scrivi = (k, v) => kv('readwrite', s => s.put(v, k)), togli = k => kv('readwrite', s => s.delete(k));

// ---------- Stato dell'app ----------
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// Preferenze di sola visualizzazione (nessun dato personale), utili anche a schermata bloccata.
const P = { tema: 'auto', nascondi: false }; try { Object.assign(P, JSON.parse(localStorage.getItem('stipendi-pref'))); } catch {}
const scuro = () => P.tema === 'auto' ? matchMedia('(prefers-color-scheme:dark)').matches : P.tema === 'scuro';
function applicaPref(salvaP) {
  if (salvaP) try { localStorage.setItem('stipendi-pref', JSON.stringify(P)); } catch {}
  const h = document.documentElement; if (P.tema === 'auto') delete h.dataset.theme; else h.dataset.theme = P.tema === 'scuro' ? 'dark' : 'light';
  h.classList.toggle('celati', P.nascondi);
  for (const [id, su, t] of [['occhio', P.nascondi, P.nascondi ? 'Mostra gli importi' : 'Nascondi gli importi'], ['tema', scuro(), scuro() ? 'Passa al tema chiaro' : 'Passa al tema scuro']]) { const b = $('#' + id); b.setAttribute('aria-label', t); b.title = t; b.classList.toggle('su', su); }
}
const fEv = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }), fE = { format: n => P.nascondi ? '••••' : fEv.format(n) }, f0 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' }), f1 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1, useGrouping: 'always' });
const eur = n => fE.format(n || 0) + ' €', seg = (n, f = fE) => (n > 0 && !(f === fE && P.nascondi) ? '+' : '') + f.format(n);
const pct = n => n == null || !Number.isFinite(n) ? '–' : seg(Math.abs(n) < .05 ? 0 : n, f1) + '%';
const cls = n => n > 0.004 ? 'up' : n < -0.004 ? 'dn' : '';
const fmtMis = (n, mis) => n == null ? '–' : mis === 'perc' ? f1.format(n) + '%' : mis === 'giorni' || mis === 'kmtot' ? f1.format(n) : fE.format(n);
let oggi = new Date();
let S = null, DK = null, V = null, fileH = null, fileOk = false;
let vista = 'panoramica', anno = oggi.getFullYear(), mens = oggi.getMonth() + 1, mis = 'netto', modoG = 'mese', tab = 'mesi', modoT = 'val', nota = '';
const root = $('#app'), conSottile = 'showOpenFilePicker' in window;
const nomeV = id => S.voci.l.find(v => v.id === id)?.n || id;

let tT; function toast(t, annulla) {
  const e = $('#toast'); e.hidden = false; e.innerHTML = `<span>${esc(t)}</span>${annulla ? '<button>Annulla</button>' : ''}`;
  if (annulla) $('button', e).onclick = () => { e.hidden = true; annulla(); };
  clearTimeout(tT); tT = setTimeout(() => e.hidden = true, annulla ? 9000 : 4500);
}
// Finestra di dialogo: restituisce i valori dei campi, o null se annullata.
function chiedi({ t, html = '', ok = 'Continua', no = 'Annulla', prova }) {
  return new Promise(fine => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog"><h2>${esc(t)}</h2>${html}<p class="err" role="alert" hidden></p><div class="row"><button class="p" type="submit">${esc(ok)}</button>${no ? `<button type="button" data-no>${esc(no)}</button>` : ''}</div></form>`;
    document.body.append(d); let ris = null;
    d.addEventListener('close', () => { d.remove(); fine(ris); });
    if (no) $('[data-no]', d).onclick = () => d.close(); else d.addEventListener('cancel', e => e.preventDefault());
    $('form', d).onsubmit = async e => {
      e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)), b = $('.p', d); b.disabled = true;
      try { ris = prova ? await prova(v) || v : v; d.close(); } catch (x) { ris = null; const p = $('.err', d); p.textContent = x.message || 'Non riuscito.'; p.hidden = false; }
      b.disabled = false;
    };
    d.showModal();
  });
}

// ---------- Salvataggio: dispositivo, poi file su MEGA ----------
let coda = Promise.resolve(), tF, inSospeso = false;
const stato = t => { nota = t; const e = $('#stato'); if (e) e.textContent = t; };
function salva() {
  inSospeso = true; stato('Salvataggio…');
  const lavoro = async () => {
    if (!DK) return;
    const v = await leggi('vault'); // un'altra finestra può aver scritto nel frattempo
    if (v) { V = v; try { const altro = await decifraStato(DK, v.data); S = unisci(S, altro); } catch { throw new Error('archivio cambiato in un’altra finestra'); } }
    V.data = await cifraStato(DK, S); await scrivi('vault', V); inSospeso = false; stato(fileOk ? 'Salvato, aggiorno il file…' : 'Salvato');
    if (fileOk) { clearTimeout(tF); tF = setTimeout(sincronizza, 1200); }
  };
  return coda = coda.then(lavoro).catch(e => { stato('Non salvato'); toast('Salvataggio non riuscito: ' + e.message); });
}
const busta = async () => JSON.stringify({ app: 'stipendi', formato: 1, chiave: V.code, dati: await cifraStato(DK, S) });
function leggiBusta(t) { let o; try { o = JSON.parse(t); } catch { throw new Error('Questo file non è un archivio di Stipendi.'); } if (o.app !== 'stipendi' || !o.chiave || !o.dati) throw new Error('Questo file non è un archivio di Stipendi.'); return o; }
const sincronizza = () => coda = coda.then(async () => {
  if (!fileH || !DK || !fileOk) return;
  try {
    const t = await (await fileH.getFile()).text();
    if (t.trim()) {
      const o = leggiBusta(t); let R;
      try { R = await decifraStato(DK, o.dati); } catch { fileOk = false; stato('File di un altro archivio'); toast('Il file collegato usa un’altra chiave: ricollegalo dalle Opzioni.'); return; }
      const prima = JSON.stringify(S); S = unisci(S, R);
      if (JSON.stringify(S) !== prima) { V.data = await cifraStato(DK, S); await scrivi('vault', V); if (!document.activeElement?.closest('.campi,.opz')) disegna(); }
      if (JSON.stringify(S) === JSON.stringify(unisci(R, S)) && JSON.stringify(R) === JSON.stringify(S)) { stato('File aggiornato'); return; }
    }
    const w = await fileH.createWritable(); await w.write(await busta()); await w.close(); stato('Salvato anche nel file');
  } catch (e) { fileOk = false; stato('File non raggiungibile'); if (vista === 'impostazioni') disegna(); }
});
async function permessoFile(chiediPermesso) {
  if (!fileH) return false;
  const o = { mode: 'readwrite' }; let p = await fileH.queryPermission(o);
  if (p !== 'granted' && chiediPermesso) try { p = await fileH.requestPermission(o); } catch {}
  return fileOk = p === 'granted';
}
function cambia(f, msg) { const prima = { ...S, m: { ...S.m } }; f(); salva(); disegna(); if (msg) toast(msg, () => { // annulla = nuova modifica, così vale anche sugli altri dispositivi
  const t = Date.now(); for (const k of new Set([...Object.keys(S.m), ...Object.keys(prima.m)])) if (S.m[k] !== prima.m[k]) S.m[k] = { ...(prima.m[k] || { v: {} }), t };
  if (S.voci !== prima.voci) S.voci = { ...prima.voci, t }; salva(); disegna(); }); }

// ---------- Accesso ----------
const pinOk = p => { if (!/^\d{6,12}$/.test(p)) throw new Error('Il PIN deve avere da 6 a 12 cifre.'); if (/^(\d)\1+$/.test(p) || '01234567890123'.includes(p) || '9876543210987'.includes(p)) throw new Error('Questo PIN è troppo facile da indovinare.'); return p; };
const campoPin = (n, l, auto = 'off') => `<label>${l}<input id="${n}" name="${n}" type="password" inputmode="numeric" autocomplete="${auto}" maxlength="12" required></label>`;
async function creaArchivio(pin, dk, codice, dati, codeWrap) {
  V = { pin: await avvolgi(dk, pin), code: codeWrap || await avvolgi(dk, codice), cod: await cifra(dk, te.encode(codice)), data: await cifraStato(dk, dati) };
  await scrivi('vault', V); await togli('tentativi'); DK = dk; S = dati;
}
const mostraCodice = c => chiedi({ t: 'Il tuo codice di recupero', html: `<p>Serve per aprire l’archivio su un altro dispositivo o se dimentichi il PIN. <b>Senza PIN e senza codice i dati non si possono recuperare.</b></p><div class="cod">${esc(c)}</div><p class="dim">Scrivilo su carta o in un gestore di password, non nella stessa cartella MEGA del file.</p><label class="row" style="display:flex"><input type="checkbox" required style="min-height:22px;width:22px"> L’ho conservato</label>`, ok: 'Continua', no: '' });
function schermo(html) { $('nav').hidden = true; root.innerHTML = `<div class="lock"><div>${html}</div></div>`; $('input', root)?.focus(); }
const errL = t => { const e = $('.err', root); if (e) { e.textContent = t; e.hidden = !t; } };

function benvenuto() {
  schermo(`<h1>Stipendi</h1><p class="dim">I dati restano su questo dispositivo, cifrati. Scegli un PIN per proteggerli.</p>
  <form id="nuovo">${campoPin('pin', 'PIN (almeno 6 cifre)', 'new-password')}${campoPin('pin2', 'Ripeti il PIN', 'new-password')}<p class="err" role="alert" hidden></p><button class="p">Crea l’archivio</button></form>
  <button class="link" id="esiste">Ho già un file dell’app su MEGA</button>`);
  $('#nuovo').onsubmit = async e => {
    e.preventDefault(); const b = $('.p', root);
    try {
      const p = pinOk($('#pin').value); if (p !== $('#pin2').value) throw new Error('I due PIN non coincidono.');
      b.disabled = true; const c = nuovoCodice(), dk = await importaDK(caso(32));
      await creaArchivio(p, dk, pulisciCodice(c), nuovoStato()); await mostraCodice(c); entra();
    } catch (x) { errL(x.message); b.disabled = false; }
  };
  $('#esiste').onclick = async () => { const f = await prendiFile(); if (f && await adotta(f)) entra(); };
}
// Apre un file dal dispositivo; dove il browser lo consente resta collegato.
async function prendiFile() {
  if (conSottile) { try { const [h] = await showOpenFilePicker(); return { testo: await (await h.getFile()).text(), h }; } catch (e) { if (e.name !== 'AbortError') toast(e.message); return null; } }
  const f = await scegli(''); return f && { testo: await f.text() };
}
const scegli = accept => new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => ok(i.files[0]); i.oncancel = () => ok(null); i.click(); });
// Adotta la chiave di un file esistente e ne unisce i dati.
async function adotta({ testo, h }) {
  let o; try { o = leggiBusta(testo); } catch (e) { await chiedi({ t: 'File non riconosciuto', html: `<p>${esc(e.message)}</p>`, ok: 'Chiudi', no: '' }); return false; }
  const r = await chiedi({ t: 'Apri l’archivio', html: `<label>Codice di recupero<input id="cod" name="cod" autocomplete="off" autocapitalize="characters" required></label>${campoPin('pin', S ? 'PIN di questo dispositivo' : 'Scegli il PIN per questo dispositivo')}`, prova: async v => {
    let dk, R; const c = pulisciCodice(v.cod);
    if (S) { try { await svolgi(V.pin, v.pin); } catch { throw new Error('PIN non corretto.'); } } else pinOk(v.pin);
    try { dk = await svolgi(o.chiave, c); R = await decifraStato(dk, o.dati); } catch { throw new Error('Il codice di recupero non apre questo file.'); }
    await coda; await creaArchivio(v.pin, dk, c, S ? unisci(S, R) : R, o.chiave); return { ok: 1 };
  } });
  if (!r) return false;
  if (h) await collega(h);
  return true;
}
async function collega(h) { fileH = h; await scrivi('file', h); if (await permessoFile(true)) await sincronizza(); }

const bioDisponibile = async () => { try { return isSecureContext && location.protocol !== 'file:' && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } };
async function chiediPrf(b) {
  const c = await navigator.credentials.get({ publicKey: { challenge: caso(32), userVerification: 'required', allowCredentials: [{ type: 'public-key', id: unb64(b.id), transports: ['internal'] }], extensions: { prf: { eval: { first: unb64(b.s) } } } } });
  return c.getClientExtensionResults().prf?.results?.first;
}
async function attivaBio() {
  const s = caso(32);
  try {
    const c = await navigator.credentials.create({ publicKey: { challenge: caso(32), rp: { name: 'Stipendi' }, user: { id: caso(16), name: 'Archivio stipendi', displayName: 'Archivio stipendi' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, extensions: { prf: { eval: { first: s } } } } });
    const b = { id: b64(c.rawId), s: b64(s) }, x = c.getClientExtensionResults().prf;
    const prf = x?.results?.first || (x?.enabled && await chiediPrf(b));
    if (!prf) { await chiedi({ t: 'Impronta non utilizzabile qui', html: '<p>Questo browser riconosce l’impronta, ma non può usarla per proteggere la chiave dei dati. Un semplice controllo visivo sarebbe aggirabile, quindi su questo dispositivo resta il PIN.</p>', ok: 'Ho capito', no: '' }); return; }
    b.w = await cifra(await kDaPrf(prf), await crypto.subtle.exportKey('raw', DK));
    await coda; V.bio = b; await scrivi('vault', V); toast('Impronta attivata'); disegna();
  } catch (e) { toast(e.name === 'NotAllowedError' ? 'Attivazione annullata.' : 'Impronta non attivata: ' + e.message); }
}
async function sblocco() {
  schermo(`<h1>Stipendi</h1><form id="apri">${campoPin('pin', 'PIN', 'current-password')}<p class="err" role="alert" hidden></p><button class="p">Sblocca</button></form>
  ${V.bio ? '<button id="bio">Usa l’impronta</button>' : ''}<button class="link" id="perso">Ho dimenticato il PIN</button>`);
  $('#apri').onsubmit = async e => {
    e.preventDefault(); const b = $('.p', root), p = $('#pin').value, t = await leggi('tentativi') || { n: 0, fino: 0 };
    if (Date.now() < t.fino) return errL(`Troppi tentativi. Riprova tra ${Math.ceil((t.fino - Date.now()) / 1000)} secondi.`);
    b.disabled = true; permessoFile(true).catch(() => {});
    try { DK = await svolgi(V.pin, p); await togli('tentativi'); }
    catch { t.n++; if (t.n >= 5) t.fino = Date.now() + 30000 * 2 ** Math.min(t.n - 5, 7); await scrivi('tentativi', t); b.disabled = false; $('#pin').value = ''; $('#pin').focus(); return errL('PIN non corretto.'); }
    aprilo();
  };
  if (V.bio) $('#bio').onclick = async () => {
    try { const prf = await chiediPrf(V.bio); if (!prf) throw 0; DK = await importaDK(await decifra(await kDaPrf(prf), V.bio.w)); await togli('tentativi'); } catch { return errL('Impronta non riconosciuta. Usa il PIN.'); }
    aprilo();
  };
  $('#perso').onclick = async () => {
    const r = await chiedi({ t: 'Imposta un nuovo PIN', html: `<label>Codice di recupero<input id="cod" name="cod" autocomplete="off" autocapitalize="characters" required></label>${campoPin('npin', 'Nuovo PIN (almeno 6 cifre)', 'new-password')}`, prova: async v => {
      pinOk(v.npin); let dk; try { dk = await svolgi(V.code, pulisciCodice(v.cod)); } catch { throw new Error('Codice di recupero non corretto.'); }
      V.pin = await avvolgi(dk, v.npin); await scrivi('vault', V); await togli('tentativi'); DK = dk; return { ok: 1 };
    } });
    if (r) aprilo();
  };
}
async function aprilo() {
  try { S = await decifraStato(DK, V.data); } catch { DK = null; return errL('L’archivio è danneggiato. Usa “Ho già un file” dopo aver cancellato i dati del sito.'); }
  entra();
}
async function entra() {
  oggi = new Date();
  const a = anniConDati(S); if (a.length && !a.includes(anno)) anno = a.at(-1);
  if (a.length) mens = ultimoMese(S, anno) || (ultimoMese(S, anno, true) ? 1 : mens);
  vista = 'panoramica'; $('nav').hidden = false; stato(''); disegna(); attivita();
  if (fileH && await permessoFile(false)) sincronizza(); else if (fileH) stato('File da ricollegare');
}
let chiudo = false;
async function blocca() {
  if (!DK || chiudo) return; if (document.activeElement?.closest('.campi,.opz')) document.activeElement.blur();
  chiudo = true; $$('dialog').forEach(d => d.close()); schermo('<h1>Stipendi</h1><p class="dim">Salvo e blocco…</p>'); $('#toast').hidden = true; $('#tip').hidden = true;
  clearTimeout(tF); if (fileOk) sincronizza(); await Promise.race([coda, new Promise(f => setTimeout(f, 8000))]);
  DK = S = null; chiudo = false; V = await leggi('vault'); sblocco();
}
let ultima = Date.now(); const attivita = () => ultima = Date.now();
for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, attivita, { passive: true });
setInterval(() => { if (DK && Date.now() - ultima > 5 * 60000) blocca(); }, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && DK && Date.now() - ultima > 5 * 60000) blocca(); else if (!document.hidden && fileOk) sincronizza(); });
addEventListener('beforeunload', e => { if (inSospeso) e.preventDefault(); });

// ---------- Elementi comuni ----------
const anni = () => { const y = oggi.getFullYear(), d = anniConDati(S), a = Math.min(...d, anno, y) - 1, b = Math.max(...d, anno, y) + 1; return Array.from({ length: b - a + 1 }, (_, i) => b - i); };
const selAnno = () => `<label><span class="dim">Anno</span> <select id="anno">${anni().map(a => `<option${a === anno ? ' selected' : ''}>${a}</option>`).join('')}</select></label>`;
const selMis = voci => `<label><span class="dim">Valore</span> <select id="mis">${Object.entries(MISURE).map(([k, n]) => `<option value="${k}"${k === mis ? ' selected' : ''}>${n}</option>`).join('')}${voci ? `<optgroup label="Singole voci">${S.voci.l.map(v => `<option value="v:${esc(v.id)}"${mis === 'v:' + v.id ? ' selected' : ''}>${esc(v.n)}</option>`).join('')}</optgroup>` : ''}</select></label>`;
const segm = (id, sel, o) => `<div class="seg" id="${id}">${Object.entries(o).map(([k, n]) => `<button data-k="${k}" aria-pressed="${k === sel}">${n}</button>`).join('')}</div>`;
const lega = (id, f) => { const e = $('#' + id, root); if (e) e.onchange = () => { f(e.value); disegna(); $('#' + id, root)?.focus(); }; };
const legaSeg = (id, f) => $$('#' + id + ' button', root).forEach(b => b.onclick = () => { f(b.dataset.k); disegna(); });
const nomeM = m => MESI[m - 1];
const vuoto = () => `<div class="wrap vuoto"><h1>L’archivio è vuoto</h1><p>Porta qui lo storico dal tuo file Excel, oppure inserisci il primo cedolino. Il file viene letto su questo dispositivo e non viene inviato a nessuno.</p><div class="row"><button class="p" data-xls>Importa da Excel</button><button data-vai="mese">Inserisci un mese</button></div></div>`;

// ---------- Panoramica ----------
function daRegistrare() { // prossima busta non ancora inserita fino al mese corrente, e mesi da confermare
  const y = oggi.getFullYear(), fino = oggi.getMonth() + 1, out = []; let aperti = 0;
  for (const a of [y - 1, y]) { if (a < y && !ultimoMese(S, a)) continue; for (const k of ORDINE) {
    if (a === y && k > fino) break;
    const r = S.m[chiave(a, k)]; if (vuota(r) || r.st === 's') out.push([a, k]); } }
  for (const k in S.m) if (!vuota(S.m[k]) && !S.m[k].st) aperti++;
  return { out, aperti };
}
function vPanoramica() {
  const tutti = anniConDati(S); if (!tutti.length) return vuoto();
  const y = oggi.getFullYear(), m = oggi.getMonth() + 1, c = calcMese(S, y, m), ap = calcMese(S, y - 1, m), noto = (a, i) => a < y || (a === y && i <= m);
  const mesi = []; for (const a of tutti) for (let i = 1; i <= 12; i++) { const x = calcMese(S, a, i); if (x.piena && noto(a, i)) mesi.push({ a, i, x }); }
  if (!mesi.length) return vuoto();
  // periodo dei riepiloghi: da gennaio all'ultimo mese compilato, non oltre il mese in corso
  const { a: ys, i: ms } = mesi.at(-1), t = calcAnno(S, ys, ms), tp = calcAnno(S, ys - 1, ms), intero = calcAnno(S, ys), quanti = a => mesi.filter(z => z.a === a && z.i <= ms).length, sti = x => x.stima ? ', stima' : '';
  const roll = []; for (let i = 11; i < mesi.length; i++) { const p = mesi[i - 11], q = mesi[i]; if ((q.a - p.a) * 12 + q.i - p.i === 11) roll.push({ ...q, v: r2(mesi.slice(i - 11, i + 1).reduce((s, z) => s + z.x.netto, 0)) }); }
  const { out, aperti } = daRegistrare(), pros = out[0], vero = [...new Set(mesi.map(z => z.a))], daConf = mesi.filter(z => z.x.stima).length;
  const dl = (n, p) => p == null ? '' : `<span class="${cls(n - p)}">${seg(r2(n - p))}</span> <span class="dim">${pct(variaz(n, p))}</span>`;
  const best = mesi.filter(z => z.i !== 7 && z.i !== 12).reduce((b, z) => !b || z.x.netto > b.x.netto ? z : b, null), ann = vero.filter(a => mesi.some(z => z.a === a && z.i === 12)).map(a => ({ a, n: calcAnno(S, a).netto })).reduce((b, z) => !b || z.n > b.n ? z : b, null);
  const q = n => t.lordo > 0 ? Math.max(0, n / t.lordo * 100) : 0, parti = [['Netto', t.netto, '--blu'], ['Contributi', t.prev, '--amb'], ['Tasse', t.fisc, '--mag']], max = Math.max(...tutti.map(a => calcAnno(S, a).netto), 1);
  const tile = (n, v, s) => `<div class="tile"><p>${n}</p><b>${v}</b><p class="s dim">${s}</p></div>`;
  return `<div class="band"><div class="wrap largo"><h1>Panoramica</h1><div class="hero"><div><p>Netto di ${nomeM(m).toLowerCase()} ${y}${c.piena ? c.stima ? ', stima' : ', confermato' : ', non ancora inserito'}</p><div class="num">${c.piena ? eur(c.netto) : '–'}</div><dl class="kv"><div><dt>Su ${MESI[m - 1].toLowerCase()} ${y - 1}</dt><dd>${c.piena && ap.piena ? dl(c.netto, ap.netto) : '–'}</dd></div><div><dt>Da gennaio${ms < m || ys < y ? ` a ${MESI[ms - 1].toLowerCase()}` : ''} ${ys}</dt><dd>${eur(t.netto)}</dd></div><div><dt>Sullo stesso periodo ${ys - 1}</dt><dd>${tp.piena ? dl(t.netto, tp.netto) : '–'}</dd></div>${ms < 12 && intero.netto !== t.netto ? `<div><dt>Previsione a fine anno</dt><dd>${eur(intero.netto)}</dd></div>` : ''}</dl></div>
    ${roll.length > 1 ? graf('gRoll', 'Netto degli ultimi 12 mesi', { linea: 1, cat: roll.map((r, i) => r.i === 1 || (!i && r.i < 7) ? String(r.a) : ''), nomi: roll.map(r => `12 mesi fino a ${MESI[r.i - 1].toLowerCase()} ${r.a}`), serie: [{ n: 'Netto', c: '#ff5c97', v: roll.map(r => r.v) }] }) : '<p class="dim">Con almeno 12 mesi consecutivi qui vedrai l’andamento del netto.</p>'}</div></div></div>
  <div class="wrap largo"><section class="fare"><div><h2>${pros ? `Prossima busta: ${NOMI[pros[1]].toLowerCase()} ${pros[0]}` : 'Buste in pari'}</h2><p class="dim">${pros ? (statoM(pros[1], pros[0]) === 'st' ? `Stima ${eur(calcola(S, [chiave(...pros)]).netto)}. ` : 'Non ancora inserita. ') + (out.length > 1 ? (out.length === 2 ? 'Un’altra da registrare.' : `Altre ${out.length - 1} da registrare.`) : '') : 'Hai registrato tutto fino a oggi.'}${aperti ? ` Mesi inseriti ma non confermati: ${aperti}. Contano come stime; puoi confermarli tutti insieme in Opzioni.` : ''}</p></div>${pros ? `<button class="p" data-apri="${chiave(...pros)}">Registra</button>` : ''}</section>
  <section class="tiles">${tile(`Media mensile netta ${ys}`, eur(t.netto / quanti(ys)), `con le mensilità aggiuntive; ${ys - 1}: ${tp.piena ? eur(tp.netto / quanti(ys - 1)) : '–'}`)}${best ? tile('Mese più alto', eur(best.x.netto), `${MESI[best.i - 1].toLowerCase()} ${best.a}, esclusi luglio e dicembre${sti(best.x)}`) : ''}${ann ? tile('Anno migliore', eur(ann.n), `${ann.a}, tra gli anni completi${sti(calcAnno(S, ann.a))}`) : ''}${tile(`Netto dal ${vero[0]}`, eur(mesi.reduce((s, z) => s + z.x.netto, 0)), `${mesi.length} mesi${daConf ? `, ${daConf} da confermare` : ' confermati'}`)}</section>
  <div class="two"><section><h2>Netto per anno</h2><div class="bars">${tutti.slice().reverse().map(a => { const ca = calcAnno(S, a), n = ca.netto, p = calcAnno(S, a - 1, ultimoMese(S, a, true)), r = ca.stima ? calcola(S, ORDINE.map(k => chiave(a, k)).filter(k => S.m[k]?.st === 'ok')).netto : n; return `<div class="${a === y ? 'on' : ''}"><button class="link" data-anno="${a}">${a}</button><div class="b"><i style="width:${Math.max(0, r / max * 100)}%"></i>${ca.stima && n > r ? `<i class="tr" style="width:${(n - r) / max * 100}%"></i>` : ''}</div><span>${fE.format(n)}</span><span class="${p.piena ? cls(n - p.netto) : ''}">${p.piena ? pct(variaz(n, p.netto)) : ''}</span></div>`; }).join('')}</div><p class="dim s" style="margin-top:12px">Variazione sugli stessi mesi dell’anno precedente.${tutti.some(a => calcAnno(S, a).stima) ? ' La parte tratteggiata non è ancora confermata.' : ''}</p></section>
  <section><h2>Dove va il lordo del ${ys}</h2><div class="quota">${parti.map(([, n, k]) => `<i style="flex:${q(n)} 0 0;background:var(${k})"></i>`).join('')}</div><table style="margin-top:8px"><tbody>${parti.map(([n, v, k]) => `<tr><td><i class="pt" style="background:var(${k})"></i>${n}</td><td>${fE.format(v)}</td><td><b>${t.lordo ? f1.format(v / t.lordo * 100) + '%' : '–'}</b></td></tr>`).join('')}<tr class="net"><td>Lordo da gennaio</td><td>${fE.format(t.lordo)}</td><td></td></tr></tbody></table>${t.giorni ? `<h2 style="margin-top:28px">Trasferte ${ys}</h2><p style="margin-top:8px"><b>${f1.format(t.giorni)}</b> giorni e <b>${f0.format(t.kmtot)}</b> km da gennaio${tp.piena ? `; nello stesso periodo ${ys - 1} erano ${f1.format(tp.giorni)} e ${f0.format(tp.kmtot)}` : ''}.</p>` : ''}</section></div></div>`;
}

// ---------- Testata dell'anno ----------
function testaAnno() {
  const veri = ultimoMese(S, anno), m = veri || ultimoMese(S, anno, true), vv = c => valore(c, mis), nome = MISURE[mis], conSt = MESI.some((_, i) => calcMese(S, anno, i + 1).stima);
  const invito = anno >= oggi.getFullYear() && daStimare(S, anno).some(k => vuota(S.m[k])) ? `<button data-stima>Stima i mesi mancanti del ${anno}</button>` : '';
  const testa = `<div class="row sp"><h1>Anno ${anno}</h1><div class="row">${selMis(false)}${selAnno()}</div></div>`;
  if (!m) return `<div class="band"><div class="wrap largo">${testa}<p class="dim" style="margin-top:20px">Nel ${anno} non c’è ancora nessun cedolino.</p><div class="row" style="margin-top:16px">${invito}</div></div></div>`;
  const c = calcMese(S, anno, m), pr = m > 1 ? calcMese(S, anno, m - 1) : calcMese(S, anno - 1, 12), ap = calcMese(S, anno - 1, m);
  const y = calcAnno(S, anno, m), yp = calcAnno(S, anno - 1, m), quota = mis === 'perc';
  const rig = (t, a, b) => `<div><dt>${t}</dt><dd>${!b.piena || vv(a) == null || vv(b) == null ? '–' : `<span class="${cls(vv(a) - vv(b))}">${seg(vv(a) - vv(b), quota || mis === 'giorni' || mis === 'kmtot' ? f1 : fE)}</span> <span class="dim">${quota ? 'punti' : pct(variaz(vv(a), vv(b)))}</span>`}</dd></div>`;
  const intero = calcAnno(S, anno), intp = calcAnno(S, anno - 1);
  return `<div class="band"><div class="wrap largo">${testa}<div class="hero"><div>${veri ? '' : `<p>${nome}, previsione ${anno}</p><div class="num">${fmtMis(vv(intero), mis)}</div><dl class="kv">${rig(`Sul ${anno - 1}`, intero, intp)}</dl><p class="dim s">Sono tutte stime: diventano dati quando confermi i mesi.</p>`}<div${veri ? '' : ' hidden'}><p>${nome}, ${nomeM(m).toLowerCase()} ${anno}</p><div class="num">${fmtMis(vv(c), mis)}</div><dl class="kv">
    ${rig('Sul mese precedente', c, pr)}${rig(`Su ${MESI[m - 1].toLowerCase()} ${anno - 1}`, c, ap)}<div><dt>Da gennaio</dt><dd>${fmtMis(vv(y), mis)}</dd></div>${rig(`Sullo stesso periodo ${anno - 1}`, y, yp)}${conSt ? `<div><dt>Previsione a fine anno</dt><dd>${fmtMis(vv(intero), mis)}</dd></div>` : ''}</dl></div>${invito ? `<div class="row" style="margin-top:14px">${invito}</div>` : ''}</div>
    <div><div class="row sp"><div class="leg"><span><i style="background:#ff5c97"></i>${anno}</span><span><i style="background:#7f90c4"></i>${anno - 1}</span>${conSt ? '<span><i class="tr"></i>Stima</span>' : ''}</div>${quota ? '' : segm('modoG', modoG, { mese: 'Mese', prog: 'Progressivo' })}</div><svg class="ch" id="graf" role="img" aria-label="${esc(nome)} per mese, ${anno} e ${anno - 1}. I valori sono nella vista Confronto."></svg></div></div></div></div>`;
}
const inEuro = () => !['perc', 'giorni', 'kmtot'].includes(mis);
const asse = (v, euro) => euro && P.nascondi ? '••' : Math.abs(v) >= 10000 ? f1.format(v / 1000) + 'k' : f0.format(v);
// Grafici delle pagine: colonne (anche impilate) e linea. Ogni pagina registra i suoi in G.
let G = {};
const graf = (id, titolo, o) => { G[id] = o; return `<figure><div class="row sp"><h3>${titolo}</h3>${o.serie.length > 1 ? `<div class="leg">${o.serie.map(s => `<span><i style="background:${s.c}"></i>${s.n}</span>`).join('')}</div>` : ''}</div><svg class="ch" id="${id}" role="img" aria-label="${esc(titolo)}"></svg></figure>`; };
const grafici = () => { grafico(); for (const id in G) disegnaG(id, G[id]); };
function disegnaG(id, { cat, serie, st = [], linea, f = eur, euro = true, nomi = cat, scegli }) {
  const g = $('#' + id); if (!g || !S) return; const W = g.clientWidth - (linea ? 7 : 0), H = g.clientHeight, L = 46, B = 26, T = 12, N = cat.length; if (!W || !N) return;
  const su = cat.map((_, i) => serie.reduce((t, s) => t + Math.max(0, s.v[i] || 0), 0)), giu = cat.map((_, i) => serie.reduce((t, s) => t + Math.min(0, s.v[i] || 0), 0));
  let hi = Math.max(...su), lo = Math.min(...giu); if (linea) { const d = serie[0].v; hi = Math.max(...d); lo = Math.min(...d); lo = Math.max(0, lo - (hi - lo || hi) * .25); }
  const gr = (hi - lo || 1) / 4, e = 10 ** Math.floor(Math.log10(gr)), k = [1, 2, 2.5, 5, 10].map(x => x * e).find(x => x >= gr), y1 = Math.ceil(hi / k) * k || k, y0 = Math.floor(lo / k) * k;
  const Y = v => T + (y1 - v) / (y1 - y0) * (H - T - B), bw = (W - L) / N, X = i => L + bw * i; let h = '';
  for (let v = y0; v <= y1 + k / 9; v += k) h += `<line class="gr${Math.abs(v) < k / 9 ? ' z' : ''}" x1="${L}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 7}" y="${Y(v) + 4}" text-anchor="end">${asse(v, euro)}</text>`;
  let ult = -99; cat.forEach((c, i) => { const x = X(i) + bw / 2, t = bw < 30 && c.length === 3 && isNaN(c) ? c[0] : c; if (t && x - ult > (t.length * 8 + 4)) { h += `<text x="${Math.min(x, W - t.length * 4)}" y="${H - 6}" text-anchor="middle">${t}</text>`; ult = x; } });
  if (linea) { const p = serie[0].v.map((v, i) => [X(i) + bw / 2, Y(v)]), d = p.map(q => q.map(n => n.toFixed(1)).join()).join('L'); h += `<path d="M${d}L${p.at(-1)[0]} ${H - B}L${p[0][0]} ${H - B}Z" fill="${serie[0].c}" fill-opacity=".12"/><path d="M${d}" fill="none" stroke="${serie[0].c}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="${p.at(-1)[0]}" cy="${p.at(-1)[1]}" r="5" fill="${serie[0].c}"/>`; }
  else { const w = Math.min(34, bw * .66); cat.forEach((_, i) => { let a = 0, b = 0; serie.forEach(s => { const v = s.v[i]; if (!v) return; const da = v > 0 ? a : b, al = da + v; if (v > 0) a = al; else b = al; const y = Y(Math.max(da, al)), alt = Math.abs(Y(da) - Y(al)); h += `<rect x="${X(i) + (bw - w) / 2}" y="${y}" width="${w}" height="${Math.max(1, alt - (serie.length > 1 ? alt > 12 ? 2 : 1 : 0))}" rx="2" fill="${s.c}"${st[i] ? ` fill-opacity=".35" stroke="${s.c}" stroke-dasharray="3 3"` : ''}/>`; }); }); }
  g.innerHTML = h + `<rect class="hv" y="${T}" width="${Math.max(bw, 2)}" height="${H - T - B}" visibility="hidden"/>`;
  const tip = $('#tip'), hv = $('.hv', g), via = () => { tip.hidden = true; hv.setAttribute('visibility', 'hidden'); }, dove = ev => Math.floor((ev.clientX - g.getBoundingClientRect().left - L) / bw);
  g.onpointermove = g.onpointerdown = ev => {
    const i = dove(ev); if (i < 0 || i >= N) return via(); hv.setAttribute('x', X(i)); hv.setAttribute('visibility', 'visible'); tip.hidden = false;
    tip.innerHTML = `<b>${nomi[i]}</b>${st[i] ? ' (con stime)' : ''}${serie.map(s => `<br>${s.n}: ${s.v[i] == null ? '–' : f(s.v[i])}`).join('')}`;
    tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, ev.clientX + 14)) + 'px'; tip.style.top = Math.max(8, ev.clientY - tip.offsetHeight - 12) + 'px';
  };
  g.onpointerleave = via; if (scegli) { g.style.cursor = 'pointer'; g.onclick = ev => { const i = dove(ev); if (i >= 0 && i < N) { via(); scegli(i); } }; }
}
const lordoIn = C => [{ n: 'Netto', c: 'var(--blu)', v: C.map(c => c.netto) }, { n: 'Contributi', c: 'var(--amb)', v: C.map(c => c.prev) }, { n: 'Tasse', c: 'var(--mag)', v: C.map(c => c.fisc) }];
const pallino = v => `<i class="pt ${v.k === 'non' ? 'imp' : v.k}"></i>`;
function grafico() {
  const g = $('#graf'); if (!g || !S) return;
  const W = g.clientWidth, H = g.clientHeight, L = 52, B = 26, T = 14, m = ultimoMese(S, anno, true), prog = modoG === 'prog' && mis !== 'perc'; if (!W) return;
  const serie = (a, fino) => { let t = 0; return MESI.map((_, i) => { const c = calcMese(S, a, i + 1); if (i >= fino) return null; const v = valore(c, mis); if (prog) return r2(t += v || 0); return c.piena ? v : null; }); };
  const A = serie(anno, m), P = serie(anno - 1, ultimoMese(S, anno - 1, true)), sti = a => MESI.map((_, i) => calcMese(S, a, i + 1).stima), sA = sti(anno), sP = sti(anno - 1), tut = [...A, ...P].filter(n => n != null);
  const hi = Math.max(0, ...tut), lo = Math.min(0, ...tut), gr = (hi - lo || 1) / 4, e = 10 ** Math.floor(Math.log10(gr)), st = [1, 2, 2.5, 5, 10].map(k => k * e).find(k => k >= gr);
  const y1 = Math.ceil(hi / st) * st || st, y0 = Math.floor(lo / st) * st, Y = v => T + (y1 - v) / (y1 - y0) * (H - T - B), bw = (W - L) / 12, X = i => L + bw * i;
  let h = ''; for (let v = y0; v <= y1 + st / 9; v += st) h += `<line x1="${L}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#fff" stroke-opacity="${Math.abs(v) < st / 9 ? .5 : .14}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${asse(v, inEuro())}</text>`;
  MESI.forEach((n, i) => h += `<text x="${X(i) + bw / 2}" y="${H - 6}" text-anchor="middle">${W < 520 ? n[0] : n.slice(0, 3)}</text>`);
  const cA = '#ff5c97', cP = '#7f90c4';
  if (prog) for (const [d, c, s] of [[P, cP, sP], [A, cA, sA]]) { const p = d.map((v, i) => v == null ? null : [X(i) + bw / 2, Y(v), s[i]]).filter(Boolean); if (p.length) h += p.slice(1).map((q, i) => `<line x1="${p[i][0]}" y1="${p[i][1]}" x2="${q[0]}" y2="${q[1]}" stroke="${c}" stroke-width="2" stroke-linecap="round"${q[2] ? ' stroke-dasharray="2 6"' : ''}/>`).join('') + `<circle cx="${p.at(-1)[0]}" cy="${p.at(-1)[1]}" r="5" fill="${c}" stroke="#0b1f4b" stroke-width="2"/>`; }
  else { const w = Math.min(20, (bw - 8) / 2); [[P, cP, -w - 1, sP], [A, cA, 1, sA]].forEach(([d, c, dx, st]) => d.forEach((v, i) => { if (!v) return; const x = X(i) + bw / 2 + dx, a = Y(0), b = Y(v), k = Math.min(4, w / 2, Math.abs(a - b)), s = v > 0 ? 1 : -1; h += `<path fill="${c}"${st[i] ? ` fill-opacity=".3" stroke="${c}" stroke-dasharray="3 3"` : ''} d="M${x} ${a}V${b + k * s}Q${x} ${b} ${x + k} ${b}H${x + w - k}Q${x + w} ${b} ${x + w} ${b + k * s}V${a}Z"/>`; })); }
  g.innerHTML = h + `<rect id="hv" y="${T}" width="${bw}" height="${H - T - B}" fill="#fff" fill-opacity=".09" visibility="hidden"/>`;
  const tip = $('#tip'), via = () => { tip.hidden = true; $('#hv', g)?.setAttribute('visibility', 'hidden'); };
  g.onpointermove = g.onpointerdown = ev => {
    const i = Math.floor((ev.clientX - g.getBoundingClientRect().left - L) / bw); if (i < 0 || i > 11) return via();
    const r = $('#hv', g); r.setAttribute('x', X(i)); r.setAttribute('visibility', 'visible'); tip.hidden = false;
    tip.innerHTML = `<b>${nomeM(i + 1)}</b><br>${anno}: ${fmtMis(A[i], mis)}${sA[i] ? ' (stima)' : ''}<br>${anno - 1}: ${fmtMis(P[i], mis)}${sP[i] ? ' (stima)' : ''}${A[i] != null && P[i] != null ? `<br>Differenza: ${seg(A[i] - P[i])}` : ''}`;
    tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, ev.clientX + 14)) + 'px'; tip.style.top = Math.max(8, ev.clientY - tip.offsetHeight - 12) + 'px';
  };
  g.onpointerleave = via;
}

// ---------- Inserimento ----------
const k0 = () => chiave(anno, mens);
const hint = id => calcola(S, [chiave(anno - 1, mens)]).voci[id];
const statoM = (k, a = anno) => { const r = S.m[chiave(a, k)]; return vuota(r) ? '' : r.st === 'ok' ? 'ok' : r.st === 's' ? 'st' : 'ap'; };
const NOMI_ST = { '': 'Vuoto', ap: 'Stima, inserita da te', st: 'Stima', ok: 'Confermato' };
const chip = k => `${NOMI[k].slice(0, 3)}${statoM(k) === 'ok' ? ' ✓' : ''}`;
// Aggiunge le stime di un anno ai dati (dentro a "cambia", che permette di annullare).
function applicaStime(a) { const o = stima(S, a), t = Date.now(); for (const k in o) S.m[k] = { ...o[k], t, ...(S.m[k]?.nota && { nota: S.m[k].nota }) }; return Object.keys(o).length; }
function stimaAnno() { if (!Object.keys(stima(S, anno)).length) return toast('Per stimare serve almeno un mese già inserito con la retribuzione ordinaria.'); cambia(() => applicaStime(anno), `Mesi del ${anno} stimati`); }
const perCampo = n => n == null ? '' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2, useGrouping: false }).format(n);
const riga = (id, n, v, h) => `<div class="c"><label for="i-${esc(id)}">${esc(n)}</label><span class="pr">${h ? fE.format(h) : ''}</span><span class="in"><button class="pm" type="button" tabindex="-1" aria-label="Cambia segno">±</button><input id="i-${esc(id)}" data-c="${esc(id)}" inputmode="decimal" autocomplete="off" value="${perCampo(v)}"></span></div>`;
function vMese() {
  const r = S.m[k0()] || { v: {} }, div = S.voci.l.some(v => v.g && visibile(v, anno, r));
  const sez = (t, ks) => `<section><h3>${t}</h3>${S.voci.l.filter(v => ks.includes(v.k) && !v.g && (!AGGIUNTIVE[v.id] || AGGIUNTIVE[v.id] === mens || r.v[v.id])).map(v => v.id === 'base' && div ? `<div class="grp">${S.voci.l.filter(x => x.g && visibile(x, anno, r)).map(x => riga(x.id, x.n, r.v[x.id], hint(x.id))).join('')}${riga('base', 'Importo unico, se non lo suddividi', r.v.base, hint('base'))}<p class="dim s">Se la voce Paga base è vuota, le altre componenti si sommano all’importo unico.</p><div class="row sp"><b>${esc(v.n)}</b><b id="somma"></b></div></div>` : riga(v.id, v.n, r.v[v.id], hint(v.id)) + (v.id === 'patto' && S.par.patto ? '<p class="row s dim" id="fpatto"><span></span><button class="link" type="button">Applica</button></p>' : '')).join('')}</section>`;
  return `<div class="wrap"><div class="row sp"><h1>${NOMI[mens]} ${anno}</h1>${selAnno()}</div>
  <div class="mesi" id="mesi">${ORDINE.map(k => `<button data-k="${k}" class="${statoM(k)}" aria-pressed="${k === mens}" aria-label="${NOMI[k]}, ${NOMI_ST[statoM(k)].toLowerCase()}">${chip(k)}</button>`).join('')}</div>
  <div class="form"><div class="pan" id="tot"></div><div class="campi"><div class="stm" id="stm"><div><b></b><p class="s"></p></div><div class="row"><button class="p" id="conf">Conferma il mese</button><button id="riapri">Riapri</button><button id="stima">Stima i mesi mancanti del ${anno}</button></div></div><div class="row no" id="azioni"><button id="copia">Copia le voci fisse dal mese precedente</button><button id="svuota">Svuota</button></div>
  <p class="dim s">In grigio il valore di ${NOMI[mens].toLowerCase()} ${anno - 1}. Puoi scrivere anche una somma, per esempio 6,42+55.</p>
  ${sez('Retribuzione e rimborsi', ['imp', 'non', 'rim'])}${sez('Trattenute', ['prev', 'fisc'])}
  <section><h3>Imponibile</h3>${riga('_imp', 'Imponibile in busta, se diverso dal calcolo', r.imp)}</section>
  <section><h3>Nota</h3><textarea id="nota" aria-label="Nota del mese" style="margin-top:10px">${esc(r.nota || '')}</textarea></section></div></div></div>`;
}
function totali() {
  const e = $('#tot'); if (!e) return; const c = calcola(S, [k0()]), p = calcola(S, [chiave(anno - 1, mens)]), d = c.netto - p.netto;
  e.innerHTML = `<div class="riga"><div>Netto</div><div class="num">${eur(c.netto)}</div></div>${c.stima ? '<p class="s">Stima</p>' : ''}<dl class="kv">${[['Lordo', c.lordo], ['Imponibile', c.imponibile], ['Trattenute', c.tratt], ['Netto reale', c.reale], ['Netto senza rimborsi', c.senza]].map(([n, v]) => `<div><dt>${n}</dt><dd>${fE.format(v)}</dd></div>`).join('')}<div><dt>Tasse su imponibile</dt><dd>${fmtMis(c.perc, 'perc')}</dd></div><div><dt>Su ${anno - 1}</dt><dd class="${cls(d)}">${c.piena && p.piena ? seg(d) + ' (' + pct(variaz(c.netto, p.netto)) + ')' : '–'}</dd></div></dl>`;
  const r = S.m[k0()], st = statoM(mens), b = $('#stm'), ok = st === 'ok', divisa = suddivisa(r);
  b.className = 'stm ' + st; $('b', b).textContent = NOMI_ST[st] + (st === 'st' && r.ed ? ', modificata da te' : '');
  $('p', b).textContent = { '': 'Inserisci i dati della busta paga, oppure parti da una stima.', ap: 'Quando i dati sono definitivi, conferma il mese per bloccarlo.', st: 'Correggi gli importi quando arriva la busta paga, poi conferma.', ok: 'Il mese è bloccato. Riaprilo per modificarlo.' }[st];
  $('#conf').hidden = !st || ok; $('#riapri').hidden = !ok; $('#stima').hidden = !!st; $('#azioni').hidden = ok;
  $$('.campi input,.campi textarea,.campi .pm').forEach(i => i.disabled = ok); if (divisa) $('#i-base').disabled = true;
  if ($('#fpatto')) { const n = formulaPatto(S, r); $('#fpatto span').textContent = `${f1.format(S.par.patto)}% della retribuzione ordinaria: ${eur(n)}`; $('#fpatto button').hidden = ok || !n || Math.abs((r?.v.patto || 0) - n) < 0.011; }
  if ($('#somma')) $('#somma').textContent = eur(c.voci.base);
}
function modifica(f) { $('#toast').hidden = true; const r = structuredClone(S.m[k0()] || { v: {} }); if (r.st === 'ok') return; f(r); if (r.st === 's') r.ed = 1; r.t = Date.now(); S.m[k0()] = r; salva(); totali(); const b = $(`#mesi [data-k="${mens}"]`); if (b) b.className = statoM(mens); }
function dMese() {
  totali(); lega('anno', v => anno = +v); $$('#mesi button').forEach(b => b.onclick = () => { mens = +b.dataset.k; disegna(); $(`#mesi [data-k="${mens}"]`).focus(); });
  $$('.campi input').forEach(i => {
    i.onfocus = () => i.select();
    i.onchange = () => {
      const n = leggiNumero(i.value); i.setAttribute('aria-invalid', Number.isNaN(n)); if (Number.isNaN(n)) return toast('Numero non valido: usa per esempio 1234,56. Non è stato salvato.');
      i.value = perCampo(n);
      modifica(r => { const c = i.dataset.c;
        if (c === '_imp') { if (n == null) delete r.imp; else r.imp = n; } else { const prima = structuredClone(r); if (n) r.v[c] = n; else delete r.v[c]; if (c === 'base' || S.voci.l.some(v => v.id === c && v.g)) { seguiPatto(S, prima, r); if ($('#i-patto')) $('#i-patto').value = perCampo(r.v.patto); } } });
    };
    i.onkeydown = e => { if (e.key === 'Enter') { const a = $$('.campi input'); (a[a.indexOf(i) + 1] || i).focus(); if (a.at(-1) === i) i.blur(); } };
  });
  $$('.pm').forEach(b => { b.onpointerdown = e => e.preventDefault(); b.onclick = () => { const i = b.nextElementSibling; i.value = i.value.startsWith('-') ? i.value.slice(1) : '-' + i.value; i.dispatchEvent(new Event('change')); }; });
  if ($('#fpatto')) $('#fpatto button').onclick = () => { modifica(r => { r.v.patto = formulaPatto(S, r); }); $('#i-patto').value = perCampo(S.m[k0()].v.patto); };
  $('#nota').onchange = e => modifica(r => { if (e.target.value.trim()) r.nota = e.target.value.trim(); else delete r.nota; });
  $('#copia').onclick = () => {
    let a = anno, m = mens - 1; if (!m) { a--; m = 12; } const p = S.m[chiave(a, m)];
    const ids = [...RICORRENTI, ...S.voci.l.filter(v => v.g).map(v => v.id)].filter(id => p?.v[id] && !S.m[k0()]?.v[id]); if (!ids.length) return toast(`Niente da copiare da ${NOMI[m].toLowerCase()} ${a}.`);
    cambia(() => { const r = structuredClone(S.m[k0()] || { v: {} }); ids.forEach(id => r.v[id] = p.v[id]); if (r.st === 's') r.ed = 1; r.t = Date.now(); S.m[k0()] = r; }, `Copiate ${ids.length} voci da ${NOMI[m].toLowerCase()} ${a}`);
  };
  const segna = st => { const { st: _, ed, ...r } = structuredClone(S.m[k0()]); S.m[k0()] = { ...r, ...(st && { st }), t: Date.now() }; };
  $('#conf').onclick = () => cambia(() => { segna('ok'); for (const a of [anno, anno + 1]) if (ORDINE.some(k => { const r = S.m[chiave(a, k)]; return r?.st === 's' && !r.ed; })) { const prima = { ...S.m }, o = stima(S, a), t = Date.now(); for (const k in o) if (!vuota(prima[k])) S.m[k] = { ...o[k], t, ...(prima[k].nota && { nota: prima[k].nota }) }; } }, `${NOMI[mens]} ${anno} confermato`);
  $('#riapri').onclick = () => cambia(() => segna(''), `${NOMI[mens]} ${anno} riaperto`);
  $('#stima').onclick = stimaAnno;
  $('#svuota').onclick = () => cambia(() => S.m[k0()] = { v: {}, t: Date.now() }, `${NOMI[mens]} ${anno} svuotato`);
}

// ---------- Anno ----------
function vAnno() {
  const C = ORDINE.map(k => calcola(S, [chiave(anno, k)])), T = calcAnno(S, anno), n = MESI.filter((_, i) => calcMese(S, anno, i + 1).piena).length || 1;
  const r = (nome, f, c = '', fm = x => x ? fE.format(x) : '', pre = '') => `<tr class="${c}"><td>${pre}${esc(nome)}</td>${C.map(x => `<td${x.stima ? ' class="sti"' : ''}>${x.piena ? fm(f(x)) : ''}</td>`).join('')}<td><b>${fm(f(T))}</b></td><td>${fm === fp ? '' : fm(f(T) / n)}</td></tr>`, fp = x => x == null ? '–' : f1.format(x) + '%';
  const usate = ks => S.voci.l.filter(v => ks.includes(v.k) && T.voci[v.id]).map(v => r(v.n, x => x.voci[v.id], v.g ? 'cmp' : '', undefined, pallino(v))).join(''), z = (t, k) => `<tr class="sez ${k}"><td>${t}</td><td colspan="14"></td></tr>`;
  const note = ORDINE.map(k => [k, S.m[chiave(anno, k)]?.nota]).filter(x => x[1]);
  const st = MESI.map((_, i) => calcMese(S, anno, i + 1).stima), Cm = MESI.map((_, i) => calcMese(S, anno, i + 1));
  return `${testaAnno()}<div class="wrap largo">${T.piena ? graf('gLordo', 'Come si divide il lordo, mese per mese', { cat: MESI.map(m => m.slice(0, 3)), nomi: MESI.map((_, i) => nomeM(i + 1)), serie: lordoIn(Cm), st, scegli: i => { mens = i + 1; vai('mese'); } }) : ''}
  <section><h2 style="margin-bottom:8px">Tutte le voci</h2><p class="dim s" style="margin-bottom:10px">Tocca un mese per modificarlo. La media è calcolata sui ${n} mesi compilati.${T.stima ? ' In corsivo i mesi non confermati, compresi nei totali.' : ''}</p>${daStimare(S, anno).length ? `<div class="row" style="margin-bottom:14px"><button data-stima>${daStimare(S, anno).some(k => vuota(S.m[k])) ? 'Stima i mesi mancanti' : 'Ricalcola le stime'}</button></div>` : ''}<div class="scroll"><table><thead><tr><th>Voce</th>${ORDINE.map(k => `<th><button data-m="${k}">${chip(k)}</button></th>`).join('')}<th>Totale</th><th>Media</th></tr></thead><tbody>
  ${z('Retribuzione e rimborsi', 'imp')}${usate(['imp', 'non', 'rim'])}${r('Totale lordo', x => x.lordo, 'tot')}${r('Imponibile', x => x.imponibile)}${z('Trattenute', 'fisc')}${usate(['prev', 'fisc'])}${r('Tasse su imponibile', x => x.perc, '', fp)}${r('Totale trattenute', x => x.tratt, 'tot')}${r('Totale netto', x => x.netto, 'net')}${r('Netto reale', x => x.reale)}${r('Netto senza rimborsi', x => x.senza)}</tbody></table></div></section>
  ${note.length ? `<section><h2>Note</h2>${note.map(([k, t]) => `<p style="margin-top:8px"><b>${NOMI[k]}:</b> ${esc(t)}</p>`).join('')}</section>` : ''}</div>`;
}

// ---------- Confronto ----------
// Scala dell'Excel: rosso il minimo, giallo la mediana, verde il massimo. Al contrario per tasse e trattenute.
function scala(valori, contrario = false) {
  const x = valori.filter(n => n != null).sort((a, b) => a - b), k = x.length, a = x[0], b = x[k - 1], md = (x[(k - 1) >> 1] + x[k >> 1]) / 2, R = [248, 105, 107], G = [255, 235, 132], V = [99, 190, 123];
  return n => { if (n == null || !(b > a)) return ''; const su = n >= md, q = su ? b > md ? (n - md) / (b - md) : 0 : (n - a) / (md - a), [bs, al] = contrario ? [V, R] : [R, V], [p, d] = su ? [G, al] : [bs, G];
    return ` style="background:rgb(${p.map((c, i) => Math.round(c + (d[i] - c) * q)).join(' ')});color:#101830"`; };
}
const peggioSeAlto = m => ['perc', 'tratt'].includes(m) || (m.startsWith('v:') && ['prev', 'fisc'].includes(S.voci.l.find(v => v.id === m.slice(2))?.k));
// Il primo mese del 2013 è parziale: resta visibile ma non entra nella scala né nella media.
const primoParziale = () => MESI.findIndex((_, i) => calcMese(S, 2013, i + 1).piena);
// Come il foglio Trasferte: giorni e km di ogni mese ricavati dagli importi, rimborso, differenze, totali e progressivo dei km.
function vTrasferte() {
  const Y = anniConDati(S); if (!Y.length) return vuoto();
  const km0 = n => f0.format(n), rimb = c => r2((c.voci.trasf || 0) + (c.voci.km || 0)), pz = primoParziale(), parz = (a, i) => a === 2013 && i === pz;
  const D = Y.map(a => ({ a, c: calcAnno(S, a), m: MESI.map((_, i) => calcMese(S, a, i + 1)), u: ultimoMese(S, a, true) })), di = a => D.find(d => d.a === a), A = di(anno), P = di(anno - 1), sR = scala(D.map(d => rimb(d.c)));
  const fino = anno === oggi.getFullYear() ? oggi.getMonth() + 1 : 12, t = calcAnno(S, anno, fino), p = calcAnno(S, anno - 1, fino), periodo = fino < 12 ? `da gennaio a ${MESI[fino - 1].toLowerCase()}` : 'tutto l’anno';
  const tile = (n, f, F) => `<div class="tile"><p>${n}</p><b>${t.piena ? F(f(t)) : '–'}</b><p class="s dim">${t.piena && p.piena ? `<span class="${cls(f(t) - f(p))}">${pct(variaz(f(t), f(p))) || '–'}</span> sul ${anno - 1} (${F(f(p))})` : `nessun dato nel ${anno - 1}`}</p></div>`;
  const cella = (x, f, F, st = '') => `<td${x.stima ? ' class="sti"' : ''}${st}>${x.piena ? F(f(x)) : ''}</td>`;
  const righe = D.map((d, i) => { const q = i && D[i - 1].a === d.a - 1 ? rimb(D[i - 1].c) : null, n = rimb(d.c), sK = scala(d.m.map((x, j) => x.piena && !parz(d.a, j) ? x.kmtot : null)), on = d.a === anno ? ' on' : '';
    return `<tr class="gg${on}"><td><b>${d.a}${d.c.stima ? '*' : ''}</b> giorni</td>${d.m.map(x => cella(x, c => c.giorni, n => f1.format(n))).join('')}<td><b>${f1.format(d.c.giorni)}</b></td><td>${fE.format(d.c.voci.trasf || 0)}</td><td rowspan="2"${sR(n)}><b>${fE.format(n)}</b></td><td rowspan="2" class="${q == null ? '' : cls(n - q)}">${q == null ? '–' : seg(n - q)}</td><td rowspan="2">${q ? pct(variaz(n, q)) : '–'}</td></tr>
    <tr class="${on}"><td class="dx">km</td>${d.m.map((x, j) => cella(x, c => c.kmtot, km0, x.piena && !parz(d.a, j) ? sK(x.kmtot) : '')).join('')}<td><b>${km0(d.c.kmtot)}</b></td><td>${fE.format(d.c.voci.km || 0)}</td></tr>`; }).join('');
  const som = f => MESI.map((_, i) => D.reduce((n, d) => n + f(d.m[i]), 0)), tot = f => D.reduce((n, d) => n + f(d.c), 0), tk = som(c => c.kmtot), sT = scala(tk);
  const prog = D.map(d => { let n = 0; return d.m.map((x, i) => i < d.u ? n += x.kmtot : null); }), sP = MESI.map((_, i) => scala(prog.map((v, j) => parz(D[j].a, i) ? null : v[i])));
  const pa = prog[D.indexOf(A)], pp = prog[D.indexOf(P)], diff = (n, f) => `<tr><td>${n}</td>${MESI.map((_, i) => { const v = i < A.u ? f(i) : null; return `<td class="${v == null ? '' : cls(v)}">${v == null ? '' : seg(v, f0)}</td>`; }).join('')}</tr>`;
  const testate = MESI.map(m => `<th>${m.slice(0, 3)}</th>`).join('');
  return `<div class="wrap largo"><div class="row sp"><h1>Trasferte</h1>${selAnno()}</div>
  <section><h2 style="margin-bottom:10px">${anno}, ${periodo}${t.stima ? ' <span class="dim s">con mesi non confermati</span>' : ''}</h2><div class="tiles">${tile('Giorni di trasferta', c => c.giorni, n => f1.format(n))}${tile('Chilometri', c => c.kmtot, km0)}${tile('Rimborso totale', rimb, eur)}${tile('Km per giorno di trasferta', c => c.giorni ? c.kmtot / c.giorni : 0, km0)}</div></section>
  <div class="two pari">${graf('gKmM', `Chilometri per mese, ${anno}`, { cat: MESI.map(m => m.slice(0, 3)), nomi: MESI, serie: [{ n: 'Km', c: 'var(--blu)', v: A ? A.m.map(x => x.kmtot) : MESI.map(() => 0) }], st: A ? A.m.map(x => x.stima) : [], f: km0, euro: false })}${graf('gKm', 'Chilometri per anno', { cat: Y.map(String), serie: [{ n: 'Km', c: 'var(--amb)', v: D.map(d => d.c.kmtot) }], st: D.map(d => d.c.stima), f: km0, euro: false, scegli: i => { anno = Y[i]; disegna(); } })}</div>
  <section><h2 style="margin-bottom:8px">Mese per mese</h2><p class="dim s" style="margin-bottom:10px">Ricavati dagli importi delle buste: ${fEv.format(S.par.trasf)} € al giorno e ${fEv.format(S.par.km)} € al km. I colori dei km confrontano i mesi dello stesso anno.${D.some(d => d.c.stima) ? ' In corsivo i mesi non confermati, * anni che ne contengono.' : ''}</p>
  <div class="scroll"><table class="tra"><thead><tr><th>Anno</th>${testate}<th>Totale</th><th>Rimborso</th><th>Giorni + km</th><th>Differenza</th><th>%</th></tr></thead><tbody>${righe}
  <tr class="tot"><td>Totale giorni</td>${som(c => c.giorni).map(n => `<td>${f1.format(n)}</td>`).join('')}<td>${f1.format(tot(c => c.giorni))}</td><td>${fE.format(tot(c => c.voci.trasf || 0))}</td><td>${fE.format(tot(rimb))}</td><td></td><td></td></tr><tr class="tot"><td>Totale km</td>${tk.map(n => `<td${sT(n)}>${km0(n)}</td>`).join('')}<td>${km0(tot(c => c.kmtot))}</td><td>${fE.format(tot(c => c.voci.km || 0))}</td><td></td><td></td><td></td></tr></tbody></table></div></section>
  <section><h2 style="margin-bottom:8px">Progressivo dei chilometri</h2><p class="dim s" style="margin-bottom:10px">Km dall’inizio dell’anno. I colori confrontano gli anni alla fine dello stesso mese.</p><div class="scroll"><table><thead><tr><th>Anno</th>${testate}</tr></thead><tbody>${D.map((d, j) => `<tr class="${d.a === anno ? 'on' : ''}"><td>${d.a}</td>${prog[j].map((n, i) => `<td${d.m[i].stima ? ' class="sti"' : ''}${parz(d.a, i) ? '' : sP[i](n)}>${n == null ? '' : km0(n)}</td>`).join('')}</tr>`).join('')}${A && P ? `<tr class="sez"><td>${anno} meno ${anno - 1}</td><td colspan="12"></td></tr>${diff('Nel mese', i => A.m[i].kmtot - P.m[i].kmtot)}${diff('Progressivo', i => pa[i] - (pp[Math.min(i, P.u - 1)] || 0))}` : ''}</tbody></table></div></section></div>`;
}
function vConfronto() {
  const Y = anniConDati(S); if (!Y.length) return vuoto(); let h = '';
  const cel = (n, p, f, st = '') => `<td${st}>${n ? f(n) : ''}${p && n ? `<small class="${cls(n - p)}">${pct(variaz(n, p))}</small>` : ''}</td>`;
  if (tab === 'mesi') {
    const quota = mis === 'perc', dati = Y.map(a => { const u = ultimoMese(S, a, true); return { a, u, s: MESI.map((_, i) => calcMese(S, a, i + 1).stima), v: MESI.map((_, i) => { const c = calcMese(S, a, i + 1); return c.piena ? valore(c, mis) : null; }), t: valore(calcAnno(S, a), mis) }; });
    const di = a => dati.find(d => d.a === a), pro = d => { let t = 0; return d.v.map((n, i) => i < d.u ? r2(t += n || 0) : null); }, F = n => fmtMis(n, mis);
    const modo = quota && modoT !== 'var' ? 'val' : modoT;
    const pz = primoParziale(), parz = (a, i) => a === 2013 && i === pz, contr = peggioSeAlto(mis), mostra = d => modo === 'prog' ? pro(d) : d.v;
    const scale = modo === 'var' ? [] : MESI.map((_, i) => scala(dati.map(d => parz(d.a, i) ? null : mostra(d)[i]), contr)), scT = modo === 'var' ? () => '' : scala(dati.map(d => d.t), contr), caldo = (n, i, a) => scale[i] && !parz(a, i) ? scale[i](n) : '';
    const segno = z => modo === 'var' && z ? ` style="background:color-mix(in srgb,var(${z > 0 ? '--ok' : '--no'}) 13%,transparent)"` : '';
    const righe = dati.map(d => { const p = di(d.a - 1), v = mostra(d), pv = p && (modo === 'prog' ? pro(p) : p.v);
      return `<tr class="${d.a === anno ? 'tot' : ''}"><td>${d.a}</td>${v.map((n, i) => `<td${d.s[i] ? ' class="sti"' : ''}${caldo(n, i, d.a)}${n != null && pv?.[i] != null ? segno(n - pv[i]) : ''}>${n == null ? '' : modo === 'var' ? pv?.[i] != null ? `<span class="${cls(n - pv[i])}">${quota ? seg(n - pv[i], f1) : pct(variaz(n, pv[i]))}</span>` : '–' : F(n)}</td>`).join('')}<td${scT(d.t)}><b>${modo === 'var' ? p && !quota ? pct(variaz(d.t, p.t)) : '–' : F(d.t)}</b></td></tr>`; }).join('');
    const med = i => { const x = dati.filter(d => !parz(d.a, i)).map(d => d.v[i]).filter(n => n != null); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
    const A = di(anno), P = di(anno - 1); let sp = 0; const cop = !quota && A && P;
    const diff = MESI.map((_, i) => cop && i < A.u ? r2((A.v[i] || 0) - (P.v[i] || 0)) : null), dp = diff.map(n => n == null ? null : r2(sp += n));
    const rd = (n, x) => `<tr><td>${n}</td>${x.map(v => `<td class="${cls(v)}">${v == null ? '' : seg(v)}</td>`).join('')}<td></td></tr>`;
    h = `<div class="row">${selMis(true)}${selAnno()}${segm('modoT', modo, quota ? { val: 'Valori', var: 'Differenza' } : { val: 'Valori', prog: 'Progressivo', var: 'Variazione %' })}</div>${graf('gAnni', `${esc(MISURE[mis] || nomeV(mis.slice(2)))} per anno`, { cat: Y.map(String), st: Y.map(a => calcAnno(S, a).stima), serie: [{ n: 'Anno', c: 'var(--blu)', v: dati.map(d => d.t) }], f: n => inEuro() ? eur(n) : fmtMis(n, mis), euro: inEuro(), scegli: i => { anno = Y[i]; disegna(); } })}<p class="dim s">${modo === 'var' ? '' : `In ogni colonna i colori vanno dal ${contr ? 'verde (valore più basso) al rosso (più alto)' : 'rosso (valore più basso) al verde (più alto)'}, confrontando gli anni. ${pz >= 0 ? `${MESI[pz]} 2013 è parziale e resta fuori da colori e media. ` : ''}`}${dati.some(d => d.s.some(Boolean)) ? 'In corsivo i mesi non confermati.' : ''}</p>
    <div class="scroll"><table><thead><tr><th>Anno</th>${MESI.map((m, i) => `<th>${m.slice(0, 3)}${i === 6 ? ' + 14ª' : i === 11 ? ' + 13ª' : ''}</th>`).join('')}<th>${quota ? 'Anno' : 'Totale'}</th></tr></thead><tbody>${righe}${modo === 'val' ? `<tr class="sez"><td>Media del mese</td>${MESI.map((_, i) => `<td>${med(i) == null ? '' : F(med(i))}</td>`).join('')}<td></td></tr>` : ''}${cop ? `<tr class="sez"><td>${anno} meno ${anno - 1}</td><td colspan="13"></td></tr>${rd('Nel mese', diff)}${rd('Progressivo', dp)}` : ''}</tbody></table></div>`;
  } else {
    const C = Y.map(a => calcAnno(S, a)), rr = (n, f, c = '', fm = x => P.nascondi ? '••••' : f0.format(x), pre = '', sc = c === 'par' ? scala(C.map(f)) : () => '') => `<tr class="${c}"><td>${pre}${esc(n)}</td>${C.map((x, i) => cel(f(x), i && Y[i - 1] === Y[i] - 1 ? f(C[i - 1]) : 0, fm, sc(f(x)))).join('')}</tr>`;
    const vs = ks => S.voci.l.filter(v => ks.includes(v.k) && C.some(c => c.voci[v.id])).map(v => rr(v.n, x => x.voci[v.id], v.g ? 'cmp' : '', undefined, pallino(v))).join('');
    h = `${graf('gVoci', 'Come si divide il lordo, anno per anno', { cat: Y.map(String), serie: lordoIn(C), st: C.map(c => c.stima) })}<p class="dim s">Totale di ogni anno arrotondato all’euro, con la variazione sull’anno precedente.${C.some(c => c.stima) ? ' * comprende mesi non confermati.' : ''}</p><div class="scroll"><table><thead><tr><th>Voce</th>${Y.map((a, i) => `<th>${a}${C[i].stima ? '*' : ''}</th>`).join('')}</tr></thead><tbody>${vs(['imp', 'non', 'rim'])}${rr('Di cui retribuzione', x => x.retr, 'par')}${rr('Di cui rimborsi', x => x.rimb, 'par')}${rr('Totale lordo', x => x.lordo, 'tot')}${rr('Imponibile', x => x.imponibile)}${vs(['prev', 'fisc'])}${rr('Tasse su imponibile', x => x.perc, '', x => f1.format(x) + '%')}${rr('Totale trattenute', x => x.tratt, 'tot')}${rr('Totale netto', x => x.netto, 'net')}${rr('Netto reale', x => x.reale)}${rr('Netto senza rimborsi', x => x.senza)}</tbody></table></div>`;
  }
  return `<div class="wrap largo"><div class="row sp"><h1>Confronto</h1>${segm('tab', tab, { mesi: 'Mesi', voci: 'Voci' })}</div>${h}</div>`;
}

// ---------- Impostazioni ----------
function vImpostazioni() {
  const usate = new Set(Object.values(S.m).flatMap(r => Object.keys(r.v)));
  const f = conSottile ? fileH ? `<p>${fileOk ? 'Collegato' : '<b>Da ricollegare</b>'}: ${esc(fileH.name)}. ${fileOk ? 'Ogni modifica viene scritta anche lì.' : 'Il browser chiede di nuovo il permesso, oppure il file è stato spostato.'}</p><div class="row">${fileOk ? '<button id="sync">Aggiorna ora</button>' : '<button class="p" id="perm">Ricollega</button>'}<button id="fapri">Collega un altro file</button><button id="fvia">Scollega</button></div>`
      : `<p>Crea il file dentro la cartella del computer che MEGA sincronizza. L’app lo tiene aggiornato e MEGA lo porta nel cloud, già cifrato.</p><div class="row"><button class="p" id="fnuovo">Crea il file</button><button id="fapri">Collega un file che esiste già</button></div>`
    : `<p>Questo browser non può tenere collegato un file. Invia la copia a MEGA dopo le modifiche e aprila da MEGA quando cambi dispositivo: i mesi vengono uniti, non sovrascritti.</p>`;
  return `<div class="wrap"><h1>Opzioni</h1><div class="opz">
  <section><h2>File su MEGA</h2>${f}<div class="row"><button id="invia">Invia o salva una copia</button><button id="apri">Unisci da una copia</button></div></section>
  <section><h2>Importa ed esporta</h2><p>L’importazione legge i fogli con il nome di un anno e sostituisce i mesi già presenti, tranne quelli confermati. Prima di confermare vedi il controllo dei totali.</p><div class="row"><button data-xls>Importa da Excel</button><button id="csv">Esporta in CSV</button></div><p class="dim s">Il CSV si apre con Excel e non è cifrato.</p></section>
  <section><h2>Accesso</h2><p>L’app si blocca dopo 5 minuti senza attività.</p><div class="row"><button id="bio">${V.bio ? 'Disattiva l’impronta' : 'Attiva l’impronta'}</button><button id="cpin">Cambia PIN</button><button id="vcod">Mostra il codice di recupero</button></div><p class="dim s" id="bion"></p></section>
  <section><h2>Aspetto</h2><div class="row">${segm('sTema', P.tema, { auto: 'Come il dispositivo', chiaro: 'Chiaro', scuro: 'Scuro' })}${segm('sCela', P.nascondi ? 'si' : 'no', { no: 'Importi visibili', si: 'Importi nascosti' })}</div><p class="dim s">Puoi cambiarli anche dalle icone in alto. L’app ricorda la scelta su questo dispositivo.</p></section>
  <section><h2>Parametri</h2><div class="par">${[['km', '€ per chilometro'], ['trasf', '€ per trasferta'], ['auto', 'Costo auto, % del rimborso km'], ['patto', 'Patto di non concorrenza, % della retr. ordinaria']].map(([k, n]) => `<label>${n}<input id="p-${k}" data-p="${k}" inputmode="decimal" value="${perCampo(S.par[k])}"></label>`).join('')}</div><p class="dim s">Netto reale = netto meno rimborso 730, spese, rimborsi vari e costo auto. La percentuale del patto vale per i nuovi mesi e le stime; con 0 il calcolo automatico è spento.</p></section>
  <section><h2>Mesi confermati</h2><p>Conferma in una volta tutti i mesi che hai già inserito, dal più vecchio a oggi. Le stime restano escluse e ogni mese si può riaprire.</p><div><button id="confT">Conferma tutti i mesi inseriti</button></div></section>
  <section><h2>Voci del cedolino</h2><p class="dim s">Paga base, contingenza e le altre componenti della retribuzione ordinaria compaiono dal ${DAL}. Imponibile = voci di retribuzione imponibile meno trattenute previdenziali; se in busta è diverso, scrivilo nel mese. Con le frecce scegli l’ordine delle voci dentro ogni gruppo: vale per l’inserimento e per le tabelle.</p>${Object.entries(GRUPPI).map(([g, t]) => { const l = S.voci.l.filter(v => gruppo(v) === g); return `<h3 style="margin-top:12px">${t}</h3>` + l.map((v, n) => { const i = S.voci.l.indexOf(v); return `<div class="ve"><span class="mv"><button data-mv="${esc(v.id)}" data-p1="-1" aria-label="Sposta in alto ${esc(v.n)}"${n ? '' : ' disabled'}>↑</button><button data-mv="${esc(v.id)}" data-p1="1" aria-label="Sposta in basso ${esc(v.n)}"${n < l.length - 1 ? '' : ' disabled'}>↓</button></span><input data-vn="${i}" id="vn-${i}" aria-label="Nome della voce" value="${esc(v.n)}"><select data-vk="${i}" id="vk-${i}" aria-label="Tipo di ${esc(v.n)}"${v.id === 'base' ? ' disabled' : ''}>${Object.entries(TIPI).map(([k, n]) => `<option value="${k}"${k === tipo(v) ? ' selected' : ''}>${n}</option>`).join('')}</select><button data-vx="${i}"${usate.has(v.id) || VOCI_BASE.some(b => b.id === v.id) ? ' disabled title="Voce usata o di base"' : ''}>Elimina</button></div>`; }).join(''); }).join('')}<div><button id="vpiu">Aggiungi una voce</button></div></section>
  <section><h2>Questo dispositivo</h2><p>Cancella l’archivio dal dispositivo. Il file su MEGA non viene toccato.</p><div><button id="reset">Cancella i dati da questo dispositivo</button></div></section></div></div>`;
}
const scarica = (nome, testo, tipo) => { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([testo], { type: tipo })); a.href = u; a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(u), 9000); };
const mutaVoci = f => { const l = S.voci.l.map(v => ({ ...v })); f(l); S.voci = { t: Date.now(), o: 2, l: ordina(l) }; salva(); disegna(); };
const verificaPin = t => chiedi({ t, html: campoPin('pin', 'PIN attuale'), prova: async v => { try { await svolgi(V.pin, v.pin); } catch { throw new Error('PIN non corretto.'); } } });
async function dImpostazioni() {
  const su = (id, f) => { const e = $('#' + id, root); if (e) e.onclick = f; };
  su('sync', () => sincronizza()); su('perm', async () => { if (await permessoFile(true)) await sincronizza(); disegna(); });
  su('fvia', async () => { await togli('file'); fileH = null; fileOk = false; stato(''); disegna(); });
  su('fnuovo', async () => { try { const h = await showSaveFilePicker({ suggestedName: 'stipendi.json', types: [{ description: 'Archivio Stipendi', accept: { 'application/json': ['.json'] } }] }); await collega(h); disegna(); } catch (e) { if (e.name !== 'AbortError') toast(e.message); } });
  const importa = async tieni => { const f = await prendiFile(); if (!f) return; if (!tieni) delete f.h;
    let mio = false; try { const R = await decifraStato(DK, leggiBusta(f.testo).dati); mio = true; S = unisci(S, R); await salva(); if (f.h) await collega(f.h); } catch { if (mio) return; if (!await adotta(f)) return; }
    disegna(); toast(tieni ? 'File collegato' : 'Copia unita'); };
  su('fapri', () => importa(true)); su('apri', () => importa(false));
  su('invia', async () => { const t = await busta(); if (matchMedia('(pointer:coarse)').matches && navigator.canShare) for (const [n, ty] of [['stipendi.json', 'application/json'], ['stipendi.txt', 'text/plain']]) { const f = new File([t], n, { type: ty }); if (navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } } } scarica('stipendi.json', t, 'application/json'); });
  su('csv', () => { const q = s => /^[=+@-]/.test(s) ? "'" + s : s, out = [['Anno', 'Mese', ...S.voci.l.map(v => q(v.n)), 'Lordo', 'Imponibile', 'Trattenute', 'Netto', 'Netto reale', 'Stato', 'Nota']]; for (const a of anniConDati(S)) for (const k of ORDINE) { const r = S.m[chiave(a, k)], c = calcola(S, [chiave(a, k)]); if (c.piena) out.push([a, NOMI[k], ...S.voci.l.map(v => perCampo(c.voci[v.id])), ...[c.lordo, c.imponibile, c.tratt, c.netto, c.reale].map(perCampo), r.st === 'ok' ? 'Confermato' : 'Stima', q(r.nota || '')]); } scarica('stipendi.csv', '\ufeff' + out.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv'); });
  su('bio', async () => { if (!V.bio) return attivaBio(); await coda; delete V.bio; await scrivi('vault', V); disegna(); toast('Impronta disattivata'); });
  su('cpin', async () => { const r = await chiedi({ t: 'Cambia PIN', html: campoPin('pin', 'PIN attuale') + campoPin('npin', 'Nuovo PIN') + campoPin('npin2', 'Ripeti il nuovo PIN'), prova: async v => { try { await svolgi(V.pin, v.pin); } catch { throw new Error('PIN attuale non corretto.'); } pinOk(v.npin); if (v.npin !== v.npin2) throw new Error('I due PIN non coincidono.'); const p = await avvolgi(DK, v.npin); await coda; V.pin = p; await scrivi('vault', V); } }); if (r) toast('PIN cambiato'); });
  su('vcod', async () => { if (await verificaPin('Mostra il codice')) mostraCodice(td.decode(await decifra(DK, V.cod)).match(/.{4}/g).join('-')); });
  su('reset', async () => { const r = await chiedi({ t: 'Cancellare i dati da qui?', html: '<p>Se non hai un file su MEGA o una copia, i dati saranno persi. Scrivi CANCELLA per confermare.</p><label>Conferma<input id="cf" name="cf" autocomplete="off"></label>', ok: 'Cancella', prova: v => { if (v.cf.trim().toUpperCase() !== 'CANCELLA') throw new Error('Scrivi CANCELLA.'); } }); if (r) { await coda; await kv('readwrite', s => s.clear()); DK = S = V = fileH = null; fileOk = false; benvenuto(); } });
  legaSeg('sTema', k => { P.tema = k; applicaPref(1); }); legaSeg('sCela', k => { P.nascondi = k === 'si'; applicaPref(1); });
  su('confT', () => { const t = Date.now(), ks = Object.keys(S.m).filter(k => !vuota(S.m[k]) && !S.m[k].st); if (!ks.length) return toast('Non ci sono mesi da confermare.'); cambia(() => ks.forEach(k => S.m[k] = { ...S.m[k], st: 'ok', t }), ks.length === 1 ? 'Un mese confermato' : `${ks.length} mesi confermati`); });
  su('vpiu', async () => { const r = await chiedi({ t: 'Nuova voce', ok: 'Aggiungi', html: `<label>Nome<input id="nn" name="n" required maxlength="50"></label><label>Tipo<select id="nk" name="k">${Object.entries(TIPI).map(([k, n]) => `<option value="${k}"${k === 'imp' ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` }); if (r) mutaVoci(l => l.splice(l.findLastIndex(v => tipo(v) === r.k) + 1, 0, conTipo({ id: 'n-' + Date.now().toString(36), n: r.n.trim() }, r.k))); });
  $$('[data-vn]').forEach(e => e.onchange = () => e.value.trim() && mutaVoci(l => l[e.dataset.vn].n = e.value.trim()));
  $$('[data-vk]').forEach(e => e.onchange = () => mutaVoci(l => l[e.dataset.vk] = conTipo(l[e.dataset.vk], e.value)));
  $$('[data-mv]').forEach(e => e.onclick = () => { const { mv, p1 } = e.dataset, y = scrollY; S.voci = { t: Date.now(), o: 2, l: sposta(S.voci.l, mv, +p1) }; salva(); disegna(); scrollTo(0, y); const b = $$('[data-mv]').filter(x => x.dataset.mv === mv); (b.find(x => x.dataset.p1 === p1 && !x.disabled) || b.find(x => !x.disabled))?.focus({ preventScroll: true }); });
  $$('[data-vx]').forEach(e => e.onclick = () => mutaVoci(l => l.splice(e.dataset.vx, 1)));
  $$('[data-p]').forEach(e => e.onchange = () => { const n = leggiNumero(e.value); if (!(n > 0 || (n === 0 && ['auto', 'patto'].includes(e.dataset.p)))) { e.value = perCampo(S.par[e.dataset.p]); return toast('Valore non valido.'); } S.par = { ...S.par, [e.dataset.p]: n, t: Date.now() }; salva(); });
  if (!V.bio && !await bioDisponibile()) { const b = $('#bio', root); if (b) { b.disabled = true; $('#bion').textContent = location.protocol === 'file:' ? 'L’impronta richiede che l’app sia aperta da un indirizzo https, non da un file.' : 'Nessun lettore di impronta o volto disponibile in questo browser.'; } }
}
async function importaExcel() {
  const f = await scegli('.xlsx,.xlsm'); if (!f) return; let R;
  try { R = daFogli(await leggiFogli(await f.arrayBuffer()), S); } catch (e) { return chiedi({ t: 'Importazione non riuscita', html: `<p>${esc(e.message)}</p>`, ok: 'Chiudi', no: '' }); }
  const bene = e => e.excel != null && !e.diversi.length && Math.abs(e.excel - e.app) < 0.02, note = R.esito.flatMap(e => e.note.map(n => `${e.anno}: ${n}`));
  const ok = await chiedi({ t: 'Controlla prima di importare', ok: 'Importa', html: `<p>Il netto ricalcolato dall’app viene confrontato con quello scritto nel foglio.</p><div class="scroll" style="max-height:46vh;overflow:auto"><table><thead><tr><th>Anno</th><th>Mesi</th><th>Netto Excel</th><th>Netto app</th><th>Esito</th></tr></thead><tbody>${R.esito.map(e => `<tr><td>${e.anno}</td><td>${e.mesi}</td><td>${e.excel == null ? '–' : fEv.format(e.excel)}</td><td>${fEv.format(e.app)}</td><td class="${bene(e) ? 'up' : 'dn'}">${bene(e) ? 'Coincide' : e.diversi.length ? 'Diverso: ' + e.diversi.map(m => m.slice(0, 3)).join(', ') : 'Totale diverso'}</td></tr>`).join('')}</tbody></table></div>${note.length ? `<p class="s">Testi a margine non importati: ${esc(note.join('; '))}</p>` : ''}` });
  if (!ok) return;
  cambia(() => { S.m = { ...S.m }; for (const k in R.S.m) if (S.m[k]?.st !== 'ok') S.m[k] = { ...R.S.m[k], ...(S.m[k]?.nota && { nota: S.m[k].nota }) }; S.voci = R.S.voci; const a = anniConDati(S); if (a.length) { anno = a.findLast(y => ultimoMese(S, y)) || a.at(-1); mens = ultimoMese(S, anno) || 1; } vista = 'panoramica'; }, `Importati ${R.esito.length} anni`);
}

// ---------- Navigazione ----------
function disegna() {
  if (!S || chiudo) return; G = {}; const x = $('.scroll', root)?.scrollLeft || 0;
  $$('nav [data-v]').forEach(b => b.dataset.v === vista ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  root.innerHTML = `<main>${{ panoramica: vPanoramica, mese: vMese, anno: vAnno, trasferte: vTrasferte, confronto: vConfronto, impostazioni: vImpostazioni }[vista]()}</main>`; stato(nota); $('#tip').hidden = true;
  $$('[data-xls]', root).forEach(b => b.onclick = importaExcel); $$('[data-vai]', root).forEach(b => b.onclick = () => vai(b.dataset.vai));
  $$('[data-stima]', root).forEach(b => b.onclick = stimaAnno);
  if (vista === 'mese') return dMese(); if (vista === 'impostazioni') return dImpostazioni();
  lega('anno', v => anno = +v); lega('mis', v => mis = v); $$('[data-apri]', root).forEach(b => b.onclick = () => { anno = +b.dataset.apri.slice(0, 4); mens = +b.dataset.apri.slice(5); vai('mese'); });
  $$('[data-anno]', root).forEach(b => b.onclick = () => { anno = +b.dataset.anno; vai('anno'); }); legaSeg('modoG', k => modoG = k); legaSeg('modoT', k => modoT = k); legaSeg('tab', k => tab = k);
  $$('[data-m]', root).forEach(b => b.onclick = () => { mens = +b.dataset.m; vai('mese'); });
  if ($('.scroll', root)) $('.scroll', root).scrollLeft = x; grafici();
}
function vai(v) { if (v === 'anno' && !MISURE[mis]) mis = 'netto'; vista = v; disegna(); scrollTo(0, 0); }
$$('nav [data-v]').forEach(b => b.onclick = () => vai(b.dataset.v)); $('#blocca').onclick = blocca;
$('#occhio').onclick = () => { P.nascondi = !P.nascondi; applicaPref(1); disegna(); };
$('#tema').onclick = () => { P.tema = scuro() ? 'chiaro' : 'scuro'; applicaPref(1); disegna(); };
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => applicaPref());
applicaPref();
new ResizeObserver(() => grafici()).observe(root);
(async () => {
  try { V = await leggi('vault'); fileH = await leggi('file') || null; } catch { return schermo('<h1>Stipendi</h1><p>Questo browser non permette di conservare dati. Esci dalla navigazione in incognito e riprova.</p>'); }
  navigator.storage?.persist?.().catch(() => {});
  V ? sblocco() : benvenuto();
  if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
