'use strict';
// ---------- Modello dati e calcoli (nessun accesso a pagina o rete) ----------
const MESI = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
const NOMI = {}; MESI.forEach((m, i) => NOMI[i + 1] = m);
const ORDINE = [1,2,3,4,5,6,7,8,9,10,11,12];
const AGGIUNTIVE = { quat: 7, tred: 12 }; // 14ª nella busta di luglio, 13ª in quella di dicembre
// imp = retribuzione imponibile, non = non imponibile, rim = rimborso, prev = contributi, fisc = tasse
const TIPI = { base: 'Componente della retribuzione ordinaria', imp: 'Retribuzione imponibile', non: 'Retribuzione fuori imponibile', rim: 'Rimborso', prev: 'Trattenuta previdenziale', fisc: 'Trattenuta fiscale' };
const VOCI_BASE = [
  ['base','Retribuzione ordinaria','imp'],['straord','Straordinario 15%','imp'],['festiv','Festività non goduta','imp'],
  ['trasf','Trasferta Italia','rim'],['km','Rimborso spese chilometriche','rim'],['spese','Rimborso spese','rim'],['patto','Patto di non concorrenza','imp'],
  ['quat','Quattordicesima','imp'],['tred','Tredicesima','imp'],
  ['superm','Superminimo','imp'],['arretrati','Contratto anni precedenti','imp'],['premio','Premio','imp'],['malattia','Malattia','imp'],
  ['inps','Indennità INPS / AVIS','imp'],['bonus','Bonus','non'],['cig','Cassa integrazione','non'],['r730','Rimborso 730','rim'],['vari','Rimborsi vari','rim'],
  ['prev','Tratt. previdenziali','prev'],['regap','Add. regionale IRPEF a.p.','fisc'],['comap','Add. comunale IRPEF a.p.','fisc'],['comac','Add. comunale IRPEF a.c.','fisc'],['irpef','Ritenute IRPEF','fisc'],
].map(([id, n, k]) => ({ id, n, k }));
// Componenti della retribuzione ordinaria (g = voce che compongono, da = primo anno in cui compaiono).
const DAL = 2027;
const COMPONENTI = [['b-min','Paga base'],['b-cont','Contingenza'],['b-scatti','Scatti di anzianità'],['b-edr','EDR']].map(([id, n]) => ({ id, n, k: 'imp', g: 'base', da: DAL }));
VOCI_BASE.unshift(...COMPONENTI);
const VECCHI = { base: ['Paga base', 'Totale paga'], 'b-min': ['Minimo contrattuale'], straord: ['Straordinario'], festiv: ['Festività non godute'], trasf: ['Trasferta'], km: ['Rimborso chilometrico'], patto: ['Patto non concorrenza'] };
const tipo = v => v.g ? 'base' : v.k;
const conTipo = (v, t) => { const { g, da, ...r } = v; return t === 'base' ? { ...r, k: 'imp', g: 'base', da: DAL } : { ...r, k: t }; };
const visibile = (v, a, r) => !v.da || a >= v.da || !!r?.v[v.id] || (!COMPONENTI.some(c => c.id === v.id) && Object.keys(S.m).some(k => +k.slice(0, 4) <= a && S.m[k].v[v.id]));
// Il totale unico è suddiviso solo se c'è la voce Paga base; altrimenti le altre componenti (es. superminimo) vi si aggiungono.
const suddivisa = r => !!r?.v['b-min'];
// Gruppi mostrati nel cedolino; l'ordine delle voci è libero dentro ogni gruppo.
const GRUPPI = { base: 'Componenti della retribuzione ordinaria', r: 'Retribuzione e rimborsi', t: 'Trattenute' };
const gruppo = v => v.g ? 'base' : v.k === 'prev' || v.k === 'fisc' ? 't' : 'r';
function ordina(l) { // competenze (con le componenti subito sopra la retribuzione ordinaria), poi trattenute
  const di = g => l.filter(v => gruppo(v) === g);
  return [...di('r').flatMap(v => v.id === 'base' ? [...di('base'), v] : [v]), ...di('t')];
}
function sposta(l, id, passo) {
  const v = l.find(x => x.id === id), g = l.filter(x => gruppo(x) === gruppo(v)), altra = g[g.indexOf(v) + passo]; if (!altra) return l;
  const i = l.indexOf(v), j = l.indexOf(altra), o = l.slice(); o[i] = altra; o[j] = v; return ordina(o);
}
// Retribuzione ordinaria di un mese e patto di non concorrenza calcolato in percentuale su di esso.
const totPaga = (S, r) => { return S.voci.l.reduce((t, v) => t + (v.g ? r?.v[v.id] || 0 : 0), suddivisa(r) ? 0 : r?.v.base || 0); };
const formulaPatto = (S, r) => r2(totPaga(S, r) * S.par.patto / 100);
// 13ª e 14ª non entrano nel calcolo del patto. Dopo una modifica alla retribuzione ordinaria: aggiorna il patto solo se seguiva la formula o se il mese era vuoto.
function seguiPatto(S, prima, r) {
  if (!S.par.patto) return;
  const v = prima?.v.patto || 0, t = totPaga(S, prima);
  if (t ? !v || Math.abs(v - formulaPatto(S, prima)) > 0.011 : v) return;
  const n = formulaPatto(S, r); if (n) r.v.patto = n; else delete r.v.patto;
}
// Aggiunge a un archivio più vecchio le voci di base introdotte dopo.
function completa(S) { completaVoci(S); return fondi(S); }
function completaVoci(S) {
  if (S.par.patto == null) S.par = { ...S.par, patto: 10 };
  // archivi con nomi e ordine precedenti: una volta sola, senza toccare i nomi scelti a mano
  if ((S.voci.o || 0) < 2) {
    const l = S.voci.l.map(v => VECCHI[v.id]?.includes(v.n) ? { ...v, n: VOCI_BASE.find(x => x.id === v.id).n } : v), primi = VOCI_BASE.filter(v => !v.g).slice(0, 7).map(v => l.find(x => x.id === v.id)).filter(Boolean);
    S.voci = { t: S.voci.t, o: 2, l: ordina([...primi, ...l.filter(v => !primi.includes(v))]) };
  }
  const manca = VOCI_BASE.filter(v => !S.voci.l.some(x => x.id === v.id)); if (!manca.length) { const o = ordina(S.voci.l); if (o.some((v, i) => v !== S.voci.l[i])) S.voci = { ...S.voci, l: o }; return S; }
  const l = S.voci.l.slice(), i = l.findIndex(v => v.id === 'patto');
  l.splice(i + 1, 0, ...manca.map(v => ({ ...v }))); S.voci = { ...S.voci, l: ordina(l) }; return S;
}
// Archivi e fogli con 13ª e 14ª come mensilità a parte (chiavi 13 e 14): le unisce alla busta di dicembre e luglio.
// Il netto dell'anno non cambia: lordo in una voce sola, trattenute e rimborsi sommati a quelli del mese.
function fondi(S) {
  for (const k of Object.keys(S.m)) {
    const id = { 13: 'tred', 14: 'quat' }[k.slice(5)]; if (!id) continue;
    const r = S.m[k], q = chiave(k.slice(0, 4), AGGIUNTIVE[id]), d = S.m[q], m = { ...S.m }; delete m[k];
    if (!vuota(r) && !d?.v[id]) {
      const v = { ...d?.v }, piu = (x, n) => { n = r2((v[x] || 0) + n); if (n) v[x] = n; else delete v[x]; }, vd = vuota(d);
      piu(id, totPaga(S, r)); for (const x of S.voci.l) if (x.id !== 'base' && !x.g && r.v[x.id]) piu(x.k === 'imp' ? id : x.id, r.v[x.id]);
      const n = { v, t: Math.max(r.t || 0, d?.t || 0) }, nota = [d?.nota, r.nota].filter(Boolean).join('\n'); if (nota) n.nota = nota;
      if (r.imp != null || d?.imp != null) n.imp = r2(calcola(S, [q]).imponibile + calcola(S, [k]).imponibile);
      if (vd ? r.st === 's' : d.st === 's') { n.st = 's'; if (vd ? r.ed : d.ed || r.ed || r.st !== 's') n.ed = 1; } else if (r.st === 'ok' && (vd || d.st === 'ok')) n.st = 'ok';
      m[q] = n;
    }
    S.m = m;
  }
  return S;
}
const RICORRENTI = ['base','superm','patto','prev','regap','comap','comac','irpef'];

const nuovoStato = () => ({ v: 1, voci: { t: 0, o: 2, l: VOCI_BASE.map(v => ({ ...v })) }, par: { t: 0, km: 0.4, trasf: 15, auto: 12, patto: 10 }, m: {} });
const chiave = (a, k) => `${a}-${String(k).padStart(2, '0')}`;
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

// Unione di due copie: per ogni mese vince la modifica più recente.
function unisci(a, b) {
  const o = { v: 1, voci: b.voci.t > a.voci.t ? b.voci : a.voci, par: b.par.t > a.par.t ? b.par : a.par, m: { ...a.m } };
  for (const k in b.m) if (!o.m[k] || b.m[k].t > o.m[k].t) o.m[k] = b.m[k];
  // una voce usata da un mese non deve mai sparire
  const altra = o.voci === a.voci ? b.voci : a.voci, ids = new Set(o.voci.l.map(v => v.id)), usate = new Set();
  for (const k in o.m) for (const id in o.m[k].v) usate.add(id);
  const persi = altra.l.filter(v => !ids.has(v.id) && usate.has(v.id));
  if (persi.length) o.voci = { ...o.voci, l: [...o.voci.l, ...persi] };
  return completa(o);
}

// Calcoli di uno o più cedolini sommati insieme.
function calcola(S, chiavi) {
  const o = { lordo: 0, retr: 0, rimb: 0, prev: 0, fisc: 0, imponibile: 0, reale: 0, base: 0, piena: false, stima: false, auto: false, voci: {} };
  for (const k of chiavi) {
    const r = S.m[k]; if (!r) continue;
    let base = 0, prev = 0, toltiReale = 0; const divisa = suddivisa(r);
    // stima = tutto ciò che non è confermato, anche se inserito a mano; auto = calcolata dall'app
    if (Object.keys(r.v).length) { if (r.st !== 'ok') o.stima = true; if (r.st === 's') o.auto = true; }
    for (const x of S.voci.l) {
      const n = r.v[x.id] || 0; if (!n || (x.id === 'base' && divisa)) continue;
      if (x.g) o.voci[x.g] = (o.voci[x.g] || 0) + n;
      o.piena = true; o.voci[x.id] = (o.voci[x.id] || 0) + n;
      if (x.k === 'prev') { prev += n; continue; }
      if (x.k === 'fisc') { o.fisc += n; continue; }
      o.lordo += n;
      if (x.k === 'rim') { o.rimb += n; toltiReale += x.id === 'km' ? n * S.par.auto / 100 : x.id === 'trasf' ? 0 : n; }
      else { o.retr += n; if (x.k === 'imp') base += n; }
    }
    o.base += base; o.prev += prev; o.reale -= toltiReale;
    o.imponibile += r.imp != null ? r.imp : base - prev;
  }
  o.tratt = o.prev + o.fisc;
  o.netto = o.lordo - o.tratt;
  o.senza = o.netto - o.rimb;
  o.reale += o.netto;
  o.perc = o.imponibile ? o.fisc / o.imponibile * 100 : null;
  o.giorni = S.par.trasf ? (o.voci.trasf || 0) / S.par.trasf : 0;
  o.kmtot = S.par.km ? (o.voci.km || 0) / S.par.km : 0;
  for (const c of ['lordo','retr','rimb','prev','fisc','imponibile','reale','tratt','netto','senza']) o[c] = r2(o[c]);
  return o;
}
const calcMese = (S, a, m) => calcola(S, [chiave(a, m)]);
const calcAnno = (S, a, fino = 12) => calcola(S, Array.from({ length: fino }, (_, i) => chiave(a, i + 1)));
const MISURE = { netto: 'Totale netto', reale: 'Netto reale', senza: 'Netto senza rimborsi', lordo: 'Totale lordo', imponibile: 'Imponibile', tratt: 'Totale trattenute', perc: 'Tasse su imponibile (%)', giorni: 'Giorni di trasferta', kmtot: 'Chilometri' };
const valore = (c, mis) => mis.startsWith('v:') ? (c.voci[mis.slice(2)] || 0) : c[mis];
const anniConDati = S => [...new Set(Object.keys(S.m).filter(k => Object.keys(S.m[k].v).length).map(k => +k.slice(0, 4)))].sort();
// Ultimo mese compilato; senza le stime dell'app, salvo richiesta.
const ultimoMese = (S, a, stime = false) => { for (let m = 12; m; m--) { const c = calcMese(S, a, m); if (c.piena && (stime || !c.auto)) return m; } return 0; };
const variaz = (n, p) => p ? (n / p - 1) * 100 * Math.sign(p) : null;

// ---------- Stime ----------
// Restituisce i mesi mancanti di un anno, stimati. Non tocca mesi inseriti, confermati o stime ritoccate a mano.
const MEDIE = ['km','trasf','spese'], ESCLUSE = ['straord','arretrati','malattia','inps','cig','r730','vari'], ADDIZ = ['regap','comap','comac'];
const vuota = r => !r || !Object.keys(r.v).length;
const daStimare = (S, a) => ORDINE.map(k => chiave(a, k)).filter(k => vuota(S.m[k]) || (S.m[k].st === 's' && !S.m[k].ed));
function stima(S, anno) {
  const W = { ...S, m: { ...S.m } }, out = {}, daFare = new Set(daStimare(S, anno)); for (const k of daFare) delete W.m[k];
  const buono = r => !vuota(r) && (r.st !== 's' || r.ed), vero = (a, m) => { const c = calcMese(W, a, m); return c.piena && !c.auto ? c : null; };
  const comps = S.voci.l.filter(v => v.g), fisse = ['base', 'superm', 'patto', ...comps.map(v => v.id)], metti = (v, id, n) => { n = r2(n); if (n) v[id] = n; };
  for (let m = 1; m <= 12; m++) {
    const mancano = [chiave(anno, m)].filter(k => daFare.has(k)); if (!mancano.length) continue;
    // ultimo mese utile per le voci fisse, 12 mesi veri per le aliquote
    let rif = null, chi = null; const ult = [];
    for (let i = 1, a = anno, q = m; i <= 36; i++) { if (!--q) { q = 12; a--; } const r = W.m[chiave(a, q)]; if (!rif && buono(r) && calcola(W, [chiave(a, q)]).voci.base) { rif = r; chi = chiave(a, q); } const c = vero(a, q); if (c && ult.length < 12) ult.push(c); }
    // trasferte, km e spese: media dello stesso mese negli ultimi tre anni disponibili
    const tre = []; for (let a = anno - 1; a > anno - 7 && tre.length < 3; a--) { const c = vero(a, m); if (c) tre.push(c); }
    if (!rif) continue;
    const somma = f => ult.reduce((t, c) => t + (f(c) || 0), 0), baseOra = calcola(W, [chi]).voci.base;
    let ap = null, ya = anno; while (!ap && --ya > anno - 6) ap = vero(ya, m);
    for (const key of mancano) {
      const v = {};
      let ra = null, y = anno; while (--y > anno - 6 && !ra) { const r = W.m[chiave(y, m)]; if (buono(r)) ra = { r, y }; }
      for (const id of fisse) metti(v, id, rif.v[id] || 0);
      if (S.par.patto) metti(v, 'patto', formulaPatto(S, { v }));
      if (tre.length) for (const id of MEDIE) { let n = tre.reduce((t, c) => t + (c.voci[id] || 0), 0) / tre.length; const u = id === 'trasf' ? S.par.trasf : id === 'km' ? S.par.km : 0; metti(v, id, u ? Math.round(n / u) * u : n); }
      for (const x of S.voci.l) if (['imp', 'non', 'rim'].includes(x.k) && ![...fisse, ...MEDIE, ...ESCLUSE, 'tred', 'quat'].includes(x.id)) metti(v, x.id, ra?.r.v[x.id] || 0);
      // 13ª e 14ª: come l'ultima ricevuta, rapportata alla retribuzione ordinaria di oggi
      const ag = Object.keys(AGGIUNTIVE).find(id => AGGIUNTIVE[id] === m);
      if (ag) for (let a = anno - 1; a > anno - 6; a--) { const r = W.m[chiave(a, m)]; if (buono(r) && r.v[ag]) { metti(v, ag, r.v[ag] * baseOra / (totPaga(S, r) || baseOra)); break; } }
      W.m[key] = { v, st: 's', t: 0 }; out[key] = W.m[key];
    }
    // trattenute sull'intero mese, 13ª o 14ª comprese
    const dove = mancano.find(k => out[k]); if (!dove) continue;
    const agg = (id, n) => metti(out[dove].v, id, n - (calcMese(W, anno, m).voci[id] || 0)), bs = somma(c => c.base), im = somma(c => c.imponibile);
    for (const x of S.voci.l) if (x.k === 'prev' && bs) agg(x.id, calcMese(W, anno, m).base * somma(c => c.voci[x.id]) / bs);
    const imp = calcMese(W, anno, m).imponibile;
    for (const x of S.voci.l) if (x.k === 'fisc') {
      if (x.id === 'irpef') agg('irpef', imp * (ap && ap.imponibile ? (ap.voci.irpef || 0) / ap.imponibile : im ? somma(c => c.voci.irpef) / im : 0));
      else { const p = ap?.voci[x.id] || 0; let ora = 0; if (p && ADDIZ.includes(x.id)) for (let q = m - 1; q && !ora; q--) ora = vero(anno, q)?.voci[x.id] || 0; agg(x.id, ora || p); }
    }
  }
  return out;
}

// Numeri all'italiana, con somme: "1.234,56", "6,42+55", "-12". Vuoto = null, errore = NaN.
function leggiNumero(s) {
  s = String(s).replace(/[\s€\u2212]/g, c => c === '\u2212' ? '-' : '');
  if (!s) return null;
  if (!/^[+-]?[\d.,]+([+-][\d.,]+)*$/.test(s)) return NaN;
  let tot = 0;
  for (let t of s.match(/[+-]?[\d.,]+/g)) {
    if (t.includes(',')) { if (t.split(',').length > 2 || t.lastIndexOf('.') > t.indexOf(',')) return NaN; t = t.replace(/\./g, '').replace(',', '.'); }
    else if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t); if (!Number.isFinite(n)) return NaN; tot += n;
  }
  return r2(tot);
}

// ---------- Cifratura ----------
const te = new TextEncoder(), td = new TextDecoder();
const b64 = u => { let s = ''; u = new Uint8Array(u); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const caso = n => crypto.getRandomValues(new Uint8Array(n));
const ITER = 600000;
const importaDK = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
async function cifra(k, bytes) { const iv = caso(12); return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes)) }; }
async function decifra(k, o) { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, k, unb64(o.ct))); }
async function kDaTesto(txt, salt, iter) {
  const b = await crypto.subtle.importKey('raw', te.encode(txt), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, b, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function kDaPrf(prf) {
  const b = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode('stipendi-impronta-v1') }, b, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function avvolgi(dk, txt) { const s = caso(16); return { s: b64(s), i: ITER, w: await cifra(await kDaTesto(txt, s, ITER), await crypto.subtle.exportKey('raw', dk)) }; }
async function svolgi(o, txt) {
  if (!(o.i >= 1000 && o.i <= 5e6)) throw new Error('formato');
  return importaDK(await decifra(await kDaTesto(txt, unb64(o.s), o.i), o.w));
}
const ALFA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const nuovoCodice = () => [...caso(24)].map(b => ALFA[b & 31]).join('').match(/.{4}/g).join('-');
const pulisciCodice = s => s.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
const cifraStato = async (dk, S) => cifra(dk, te.encode(JSON.stringify(S)));
const decifraStato = async (dk, o) => { const s = JSON.parse(td.decode(await decifra(dk, o))); if (s.v !== 1 || !s.m || !s.voci || !s.par) throw new Error('formato'); return completa(s); };

// ---------- Lettura Excel, tutta nel dispositivo ----------
async function leggiZip(buf) {
  const d = new DataView(buf), u = new Uint8Array(buf); let e = buf.byteLength - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Il file non è un .xlsx leggibile. Se è protetto da password, salvane una copia senza password.');
  const f = {}; let p = d.getUint32(e + 16, true);
  for (let i = d.getUint16(e + 10, true); i--;) {
    const nl = d.getUint16(p + 28, true), nome = td.decode(u.subarray(p + 46, p + 46 + nl));
    f[nome] = { m: d.getUint16(p + 10, true), l: d.getUint32(p + 20, true), o: d.getUint32(p + 42, true) };
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return async nome => {
    const x = f[nome]; if (!x) return null;
    const i = x.o + 30 + d.getUint16(x.o + 26, true) + d.getUint16(x.o + 28, true), raw = u.subarray(i, i + x.l);
    const t = x.m ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : td.decode(raw);
    return new DOMParser().parseFromString(t, 'application/xml');
  };
}
const tag = (n, t) => [...n.getElementsByTagNameNS('*', t)];
async function leggiFogli(buf) {
  const xml = await leggiZip(buf), wb = await xml('xl/workbook.xml'), rel = await xml('xl/_rels/workbook.xml.rels'), ss = await xml('xl/sharedStrings.xml');
  if (!wb || !rel) throw new Error('Il file non sembra una cartella Excel .xlsx.');
  const str = ss ? tag(ss, 'si').map(s => tag(s, 't').map(t => t.textContent).join('')) : [];
  const rid = {}; for (const r of tag(rel, 'Relationship')) rid[r.getAttribute('Id')] = r.getAttribute('Target');
  const out = [];
  for (const s of tag(wb, 'sheet')) {
    const nome = s.getAttribute('name').trim(); if (!/^(19|20)\d\d$/.test(nome)) continue;
    const id = [...s.attributes].find(a => a.localName === 'id' && a.prefix)?.value, t = rid[id];
    const x = await xml(t.startsWith('/') ? t.slice(1) : 'xl/' + t); if (!x) continue;
    const righe = [];
    for (const c of tag(x, 'c')) {
      const v = tag(c, 'v')[0]?.textContent, ty = c.getAttribute('t'), m = /^([A-Z]+)(\d+)$/.exec(c.getAttribute('r'));
      const val = ty === 's' ? str[+v] : ty === 'inlineStr' ? tag(c, 't').map(n => n.textContent).join('') : ty === 'e' ? undefined : ty === 'str' ? v : v != null && v !== '' ? Number(v) : undefined;
      if (val === undefined || !m) continue;
      const col = [...m[1]].reduce((a, l) => a * 26 + l.charCodeAt(0) - 64, 0);
      (righe[+m[2]] ||= [])[col] = val;
    }
    out.push({ anno: +nome, righe });
  }
  return out;
}
const norma = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const ALIAS = { 'INDENNITA INPS': 'inps', 'RITENUTE FISCALI': 'irpef', 'ADD REGIONALE IRPEF AP': 'regap', 'ADD COMUNALE IRPEF AP': 'comap', 'ADD COMUNALE IRPEF AC': 'comac' };
for (const v of VOCI_BASE) for (const n of [v.n, ...(VECCHI[v.id] || [])]) ALIAS[norma(n)] = v.id;
function daFogli(fogli, S0) {
  const S = nuovoStato(), ora = Date.now(), esito = []; S.par = { ...S0.par }; S.voci = { ...S0.voci, l: S0.voci.l.map(v => ({ ...v })) };
  const perNome = { ...ALIAS }; for (const v of S.voci.l) perNome[norma(v.n)] = v.id;
  for (const { anno, righe } of fogli) {
    const ir = righe.findIndex(r => r && r.some(c => norma(c ?? '') === 'VOCE')); if (ir < 0) continue;
    const cl = righe[ir].findIndex(c => norma(c ?? '') === 'VOCE'), note = [], xl = { mesi: {} };
    // nel foglio "PAGA BASE" è il totale, a meno che non ci siano anche le altre componenti
    perNome['PAGA BASE'] = righe.some(r => r && COMPONENTI.slice(1).some(v => norma(v.n) === norma(r[cl] ?? ''))) ? 'b-min' : 'base';
    const colonne = riga => { const o = {}; riga.forEach((c, i) => { const n = norma(c); const m = MESI.findIndex(x => norma(x) === n); if (m >= 0) o[i] = m + 1; else if (n.startsWith('QUATTORD')) o[i] = 14; else if (n.startsWith('TREDICES')) o[i] = 13; else if (n === 'TOTALE') o.tot = i; }); return o; };
    const col = colonne(righe[ir]), rec = k => S.m[chiave(anno, k)] ||= { t: ora, v: {} };
    let fase = 'imp', impRow = null, i = ir + 1;
    for (; i < righe.length; i++) {
      const r = righe[i]; if (!r || typeof r[cl] !== 'string') continue;
      const n = norma(r[cl]);
      if (n === 'TOTALE LORDO') { fase = 'prev'; continue; }
      if (n === 'IMPONIBILE') { impRow = r; continue; }
      if (n === 'PERCENTUALE' || n === 'TOTALE TRATTENUTE') continue;
      if (n === 'TOTALE NETTO') { for (const c in col) if (c !== 'tot') xl.mesi[col[c]] = r[c]; xl.tot = r[col.tot]; break; }
      let id = perNome[n];
      if (!id) {
        id = 'x-' + n.toLowerCase().replace(/ /g, '-').slice(0, 40); perNome[n] = id;
        const nv = { id, n: r[cl][0] + r[cl].slice(1).toLowerCase(), k: fase === 'prev' ? 'fisc' : fase };
        const pos = S.voci.l.findLastIndex(v => v.k === nv.k); S.voci.l.splice(pos + 1, 0, nv); S.voci.t = ora;
      }
      if (fase !== 'prev') { const k = S.voci.l.find(v => v.id === id).k; if (k === 'non' || k === 'rim') fase = k; }
      r.forEach((c, j) => { if (col[j] && typeof c === 'number' && c) rec(col[j]).v[id] = r2(c); else if (typeof c === 'string' && j > (col.tot || 99)) note.push(c); });
    }
    // nel foglio 13ª e 14ª sono colonne a parte, sommate a dicembre e giugno: confronto con quella regola, poi le unisco
    const chiaviFoglio = m => [chiave(anno, m), ...(m === 6 ? [chiave(anno, 14)] : m === 12 ? [chiave(anno, 13)] : [])], foglio = m => calcola(S, chiaviFoglio(m));
    // Imponibile scritto a mano o con formula particolare: conservo il valore del foglio.
    if (impRow) for (const c in col) {
      const k = col[c], x = impRow[c]; if (c === 'tot' || typeof x !== 'number' || !x) continue;
      const ks = k <= 12 ? chiaviFoglio(k) : [chiave(anno, k)], cc = calcola(S, ks);
      if (cc.piena && Math.abs(cc.imponibile - x) > 0.011) { const altri = ks[1] ? calcola(S, [ks[1]]).imponibile : 0; rec(k).imp = r2(x - altri); }
    }
    const app = calcola(S, MESI.flatMap((_, i) => chiaviFoglio(i + 1))); let diversi = [];
    for (let m = 1; m <= 12; m++) if (typeof xl.mesi[m] === 'number' && Math.abs(foglio(m).netto - xl.mesi[m]) > 0.011) diversi.push(MESI[m - 1]);
    esito.push({ anno, mesi: Array.from({ length: 12 }, (_, m) => foglio(m + 1).piena).filter(Boolean).length, app: app.netto, excel: typeof xl.tot === 'number' ? r2(xl.tot) : null, diversi, note });
  }
  if (!esito.length) throw new Error('Non ho trovato fogli con il nome di un anno (es. 2026) e la colonna VOCE.');
  return { S: completa(S), esito };
}
