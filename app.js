import { firebaseConfig, TEST_DAYS } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, deleteUser, reauthenticateWithPopup, reauthenticateWithCredential, EmailAuthProvider } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { initializeFirestore, collection, doc, setDoc, updateDoc, addDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp, writeBatch, deleteDoc, getDocs, getDoc, getDocFromServer } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

import { setLangGetter, startI18n, applyDom, tr } from './i18n.js?v=20270102d';
const $ = (s, r) => (r || document).querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 864e5;
const CATS = ['Giochi', 'Produttività', 'Social', 'Strumenti', 'Salute e fitness', 'Istruzione', 'Finanza', 'Altro'];
const COUNTRIES = ['Italia', 'Albania', 'Argentina', 'Australia', 'Austria', 'Belgio', 'Brasile', 'Canada', 'Cina', 'Croazia', 'Danimarca', 'Egitto', 'Filippine', 'Finlandia', 'Francia', 'Germania', 'Giappone', 'Grecia', 'India', 'Indonesia', 'Irlanda', 'Messico', 'Paesi Bassi', 'Polonia', 'Portogallo', 'Regno Unito', 'Romania', 'Spagna', 'Stati Uniti', 'Svezia', 'Svizzera', 'Turchia', 'Ucraina', 'Altro'];

const view = $('#view');
const S = { draftU: null, myCheck: undefined, theirCheck: undefined, confirmC: null, swapApp: '', showArch: false, xt: 'all', hidden: new Set(), reports: new Map(), tab: 'explore', route: null, users: new Map(), swaps: new Map(), fb: new Map(), refs: new Map(), myRef: undefined, priv: { email: '' }, paid: 0, slotReq: undefined, reqs: new Map(), q: '', fc: '', star: {}, pick: {}, myEmail: undefined, theirEmail: undefined, myProof: undefined, theirProof: undefined, draft: null, stale: null, staleDays: 30 };
/* Invito di un amico: il link ?invito=ID viene ricordato su questo dispositivo fino alla registrazione. */
const INVITE_KEY = 'blinders-invite';
let pendingInvite = null;
try {
  const ip = new URLSearchParams(location.search).get('invito');
  const iok = ip && /^[A-Za-z0-9_-]{6,128}$/.test(ip) ? ip : null;
  if (iok) { try { localStorage.setItem(INVITE_KEY, iok); } catch (e) { /* vale solo per questa visita */ } }
  if (ip !== null) history.replaceState(null, '', location.pathname + location.hash);
  pendingInvite = iok || localStorage.getItem(INVITE_KEY);
} catch (e) { /* senza memoria locale l'invito vale solo per questa visita */ }
function clearInvite() { pendingInvite = null; try { localStorage.removeItem(INVITE_KEY); } catch (e) { /* nessuna memoria locale */ } }
const loaded = { users: false, swaps: false, fb: false, priv: false };
let app, auth, db, me = null, busy = false, dirty = false, firstRoute = false;
let dataUnsubs = [], subUnsubs = [], subKey = '', msgs = [], tt;
const msgWatch = new Map(), msgFirst = new Set();
S.lastMsg = new Map();
Object.assign(S, { votes: new Map(), vrw: new Map(), vpv: new Map(), vpo: new Map(), vp: new Map(), vpriv: new Map(), vote: null });

function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 3600); }
function toastErr(e) {
  const c = e && e.code;
  if (c === 'permission-denied') toast('Operazione non consentita dalle regole di sicurezza' + (e.step ? ' (' + e.step + ')' : '') + '.');
  else if (c === 'unavailable') toast('Connessione assente. Riprova.');
  else toast('Qualcosa è andato storto. Riprova tra poco.');
  console.error(e);
}
const ms = v => (v && typeof v.toMillis === 'function') ? v.toMillis() : (typeof v === 'number' ? v : 0);
const read = d => d.data({ serverTimestamps: 'estimate' });

/* ---------- Helpers di dominio ---------- */
const nameOf = id => (S.users.get(id) && S.users.get(id).nick) || 'Sviluppatore';
const av = id => '<span class="av ph">' + esc(nameOf(id)[0] || '?') + '</span>';
/* Icona dell'app: solo immagini PNG/JPEG/WebP in base64 (mai SVG); senza icona resta il quadrato con l'iniziale. */
const ICO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, ICO_MAX = 7000;
const appIc = (a, cls) => '<span class="aic ' + (cls || '') + '">' + (a && typeof a.icon === 'string' && a.icon.length <= ICO_MAX && ICO_RE.test(a.icon) ? '<img alt="" src="' + a.icon + '">' : '<span class="aph" aria-hidden="true">' + esc(((a && a.name) || '?').trim()[0] || '?') + '</span>') + '</span>';
/* Icone della barra in basso: tratto semplice che segue il colore del testo. */
const NAV_ICO = (() => { const w = d => '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' + d + '</svg>'; return {
  explore: w('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/><path d="M8.5 11h5M11 8.5v5" opacity=".6"/>'),
  swaps: w('<path d="M4 8h14M14 4l4 4-4 4"/><path d="M20 16H6M10 12l-4 4 4 4"/>'),
  reviews: w('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),
  profile: w('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'),
  qa: w('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9z"/><path d="M9 14l2 2 4-4"/>'),
  settings: w('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>') }; })();
const members = s => s.members || [s.a, s.b];
const isDone = s => !!(s.fb && s.fb[s.a] && s.fb[s.b]);
const countryOf = id => (S.users.get(id) && S.users.get(id).country) || '';
/* App di uno sviluppatore: quella principale ('main') più le app extra sbloccate con gli inviti ('x1'..'x3'). */
const SLOTS = ['x1', 'x2', 'x3'];
const MAX_EXTRA = 3;
/* Offerta libera: scrivi qui il tuo nome PayPal.me (per esempio 'mariorossi' da paypal.me/mariorossi). Se è vuoto i pulsanti non compaiono. */
const PAYPAL_ME = 'AlessioCappello89';
const ADMIN_EMAIL = 'alessiocappello1989@gmail.com';
const SLOT_PRICE = '1,99 €';
const MOON_COST = 20;
const payUrl = () => 'https://www.paypal.me/' + encodeURIComponent(PAYPAL_ME) + '/1.99EUR';
const tipUrl = () => 'https://www.paypal.me/' + encodeURIComponent(PAYPAL_ME);
const appsOf = id => {
  const u = S.users.get(id); const l = [];
  if (u && u.app && u.app.name) l.push(Object.assign({ id: 'main' }, u.app));
  if (u && u.extra) SLOTS.forEach(k => { if (u.extra[k] && u.extra[k].name) l.push(Object.assign({ id: k }, u.extra[k])); });
  return l;
};
const appOf = (uid, aid) => appsOf(uid).find(x => x.id === (aid || 'main'));
const wantOf = (uid, aid) => { const a = appOf(uid, aid); return (a && a.want) || ''; };
const canTest = (tester, owner, oAid) => { const w = wantOf(owner, oAid); if (w && w !== countryOf(tester)) return false; return canTry(S.users.get(tester), appOf(owner, oAid)); };
const compat = (a, aA, b, bA) => canTest(a, b, bA) && canTest(b, a, aA);
/* Etichetta e classe che distinguono le app extra dalla principale. */
const isExtra = aid => !!aid && aid !== 'main' && aid[0] !== 'p';
const xcls = aid => isExtra(aid) ? ' extra' : '';
const xtag = aid => isExtra(aid) ? '<span class="pill ok">🧩 App extra</span>' : '';
const xtagS = aid => isExtra(aid) ? '<span class="xt">🧩 App extra</span>' : '';
const aidOf = (s, uid) => (s.appIds && s.appIds[uid]) || 'main';
function mine() { const a = []; S.swaps.forEach((s, id) => a.push(Object.assign({ id }, s))); return a.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)); }
const isOpenSwap = s => s.status !== 'declined' && !isDone(s);
function pairOpen(o, mA, oA) { return mine().find(s => members(s).indexOf(o) > -1 && aidOf(s, me) === mA && aidOf(s, o) === oA && isOpenSwap(s)); }
/* Scambio ancora aperto con quell'app dell'altro, qualunque sia la mia. */
const swapForCard = (o, oA) => mine().find(s => members(s).indexOf(o) > -1 && aidOf(s, o) === oA && isOpenSwap(s));
const openCount = aid => mine().filter(s => isOpenSwap(s) && aidOf(s, me) === aid).length;
const groupFor = aid => aid === 'main' ? (S.priv.group || '') : ((S.priv.extraGroups || {})[aid] || '');
const GROUP_RE = /^https:\/\/groups\.google\.com\//i;
/* Cosa si scrive nel documento links dello scambio: il link di test e, se l'app usa un gruppo Google, anche il link del gruppo. */
function accessDoc(aid) {
  const ap = appOf(me, aid) || {}, lk = linkFor(aid);
  if (!lk) return { err: 'Aggiungi nel profilo il link di adesione al test di ' + (ap.name || 'questa app') + '.' };
  if (ap.acc === 'group') { const g = groupFor(aid); if (!g) return { err: 'Aggiungi nel profilo il link del gruppo Google di ' + (ap.name || 'questa app') + '.' }; return { doc: { link: lk, group: g } }; }
  return { doc: { link: lk } };
}
const linkFor = aid => aid === 'main' ? (S.priv.link || '') : ((S.priv.extraLinks || {})[aid] || '');
/* Inviti: un amico conta quando si è registrato con il tuo link, ha il profilo e ha pubblicato la sua prima app. Ogni amico vale 100 Lune (massimo 3 amici). */
const INVITE_MOONS = 100, INVITE_MAX = 3, INVITE_EXTRA = 10, INVITE_EXTRA_MAX = 170;
/* Dal 4° amico in poi (10 🌙 ciascuno) l'amico conta solo se ha già avviato un test: lo si vede dalle Lune di apertura, che si guadagnano solo con un test in corso. */
function allInvites() {
  const out = []; S.refs.forEach((r, inv) => { const f = S.users.get(inv); if (f && f.app && f.app.name) out.push([inv, (r && r.at) || 0, f]); });
  return out.sort((x, y) => x[1] - y[1]);
}
function validInvites() { return allInvites().slice(0, INVITE_MAX).map(x => x[0]); }
function extraInvites() { return allInvites().slice(INVITE_MAX).filter(x => (+x[2].moonsOpen || 0) > 0).slice(0, INVITE_EXTRA_MAX).map(x => x[0]); }
const inviteMoons = () => validInvites().length * INVITE_MOONS + extraInvites().length * INVITE_EXTRA;
const inviteLink = () => location.origin + location.pathname + '?invito=' + encodeURIComponent(me);
const hasExtra = (u, k) => !!(u && u.extra && u.extra[k] && u.extra[k].name);
const paidSlots = () => Math.max(0, Math.min(MAX_EXTRA, Math.floor(+S.paid || 0)));
const extraCount = u => SLOTS.filter(k => hasExtra(u, k)).length;
/* Lune: +1 per ogni giorno di test completato (massimo 14 per scambio). Il valore più alto raggiunto si salva nel profilo. */
/* Una Luna al giorno solo se quel giorno hai aperto IronBlind (nessuna tolleranza). I giorni precedenti alla prima registrazione degli accessi valgono sempre. */
const dkey = t => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
function swapMoons(sw) {
  if (sw.status === 'declined') return 0;
  const el = elapsed(sw, me); if (el === null) return 0;
  const f = Math.min(14, Math.floor(el)); if (f < 1) return 0;
  const sn = (S.users.get(me) || {}).seen; if (!sn) return f;
  const b = new Date(ms(sw.start[me])); b.setHours(12, 0, 0, 0);
  let c = 0; for (let j = 1; j <= 14; j++) { const k = dkey(b.getTime() + j * DAY); if (k < (sn.since || 0) || (sn.days || []).indexOf(k) > -1) c++; }
  return Math.min(f, c);
}
function moonsEarned() {
  let n = 0;
  mine().forEach(sw => { n += swapMoons(sw); });
  return n;
}
/* Ultimo accesso di una persona: oggi, ieri o quanti giorni fa. */
function lastSeen(uid) {
  const a = ((S.users.get(uid) || {}).seen || {}).at; if (!a) return { t: 'mai', old: true };
  const d = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(a).setHours(12, 0, 0, 0)) / DAY);
  return d <= 0 ? { t: 'oggi', old: false } : d === 1 ? { t: 'ieri', old: false } : { t: d + ' giorni fa', old: true };
}
const WELCOME_N = 100, WELCOME_MOONS = 20;
const bonusOf = u => Math.min(WELCOME_MOONS, Math.max(0, Math.floor(+(u && u.bonus) || 0)));
const moonBase = u => Math.max((u && u.moons) || 0, moonsEarned());
/* Ricompensa in Lune: chi pubblica un'app promette N Lune a ogni tester che completa i 14 giorni e lascia il feedback.
   Le Lune guadagnate (rwIn) e pagate (rwOut) si calcolano dagli scambi e si salvano come numeri che non diminuiscono; quelle promesse e non ancora pagate sono bloccate. */
const REWARD_MAX = 1000, TESTERS_N = 12;
const rwOf = (sw, owner) => sw.status === 'declined' ? 0 : Math.max(0, Math.min(REWARD_MAX, Math.floor(+((sw.rw || {})[owner]) || 0)));
function rwTotals() {
  let inn = 0, out = 0, lock = 0; const lockBy = {};
  mine().forEach(sw => {
    const o = sw.a === me ? sw.b : sw.a;
    if (sw.fb && sw.fb[me]) inn += rwOf(sw, o);
    const p = rwOf(sw, me); if (p) { if (sw.fb && sw.fb[o]) out += p; else { lock += p; const k = aidOf(sw, me) || 'main'; lockBy[k] = (lockBy[k] || 0) + p; } }
  });
  /* Voti in vetrina: chi vota guadagna la ricompensa a conferma avvenuta; il proprietario la paga, e finché non risponde le Lune restano bloccate. */
  S.vp.forEach(p => { const r = vpRw(p); if (!r) return; if (p.st === 'ok') { if (p.voter === me) inn += r; if (p.owner === me) out += r; } else if (p.owner === me && vpLive(p)) { lock += r; lockBy.vote = (lockBy.vote || 0) + r; } });
  /* Feedback su Play (test chiuso): chi offre le Lune le ha bloccate finché non conferma lo screenshot; a conferma avvenuta passano a chi ha scritto il feedback. */
  (S.pf || new Map()).forEach(p => {
    const sw = p && S.swaps.get(p.sid); if (!sw || sw.status === 'declined') return;
    const r = Math.max(0, Math.min(PF_MAX, Math.floor(+p.rw) || 0)); if (!r) return;
    if (p.st === 'ok') { if (p.to === me) inn += r; if (p.by === me) out += r; }
    else if (p.by === me && pfLive(p)) { lock += r; lockBy.pf = (lockBy.pf || 0) + r; }
  });
  return { inn, out, lock, lockBy };
}
const PF_DAYS = 7, PF_MAX = 1000;
const pfLive = p => !!(p && (p.st === 'ask' || p.st === 'wait' || p.st === 'no') && Date.now() - (p.at || 0) < PF_DAYS * DAY);
/* ---------- Voti in vetrina: voto da 1 a 10 con prova di installazione confermata dal proprietario ---------- */
const VOTE_DAYS = 7, VRW_MAX = 1000000;
const appKey = a => { const t = (a && a.store) || ''; let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
const vidOf = (o, k, v) => o + '_' + k + '_' + v;
const vpLive = p => !!(p && p.st === 'wait' && Date.now() - (p.at || 0) < VOTE_DAYS * DAY);
const vpRw = p => Math.max(0, Math.min(VRW_MAX, Math.floor(+(p && p.rw) || 0)));
const votesOf = (uid, a) => { const k = appKey(a), l = []; S.votes.forEach(v => { if (v && v.owner === uid && v.key === k && v.stars >= 1 && v.stars <= 10) l.push(v); }); return l; };
const voteAvg = l => l.reduce((t, v) => t + v.stars, 0) / (l.length || 1);
const fmtAvg = n => { const t = (Math.round(n * 10) / 10).toFixed(1); return lang() === 'en' ? t : t.replace('.', ','); };
const vrwOf = (uid, a) => { const d = S.vrw.get(uid + '_' + appKey(a)); return d ? Math.max(0, Math.min(VRW_MAX, Math.floor(+d.n) || 0)) : 0; };
const vpending = () => { const l = []; S.vpo.forEach((p, id) => { if (vpLive(p)) l.push(Object.assign({ id }, p)); }); return l.sort((x, y) => (x.at || 0) - (y.at || 0)); };
const SHOT_RE = /^data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+$/;
const rwReward = a => Math.max(0, Math.min(REWARD_MAX, Math.floor(+(a && a.reward) || 0)));
const rwCount = aid => mine().filter(sw => sw.status !== 'declined' && aidOf(sw, me) === aid).length;
/* Tester che ti servono ancora = 12, meno gli esterni dichiarati, meno gli scambi già presi su IronBlind. */
const rwNeed = a => a ? Math.max(0, TESTERS_N - buildInfo(a).ext - rwCount(a.id)) : 0;
/* La ricompensa si vede in Esplora (e fa salire in classifica) solo se manca ancora qualche tester. */
const rwShown = a => rwReward(a) > 0; /* la ricompensa resta visibile e conta in Esplora anche oltre i 12 tester: le app ne chiedono sempre di più */
/* Lune riservate alla ricompensa: quelle già promesse a scambi veri più, per ogni app, ricompensa × tester che ancora ti servono.
   Se indicata, exceptAid conta di quell'app solo le Lune già promesse a scambi veri. */
function rwReserve(exceptAid) {
  const t = rwTotals(), ids = {}; let n = 0;
  appsOf(me).forEach(a => { ids[a.id] = 1; n += (t.lockBy[a.id] || 0) + (a.id === exceptAid ? 0 : rwReward(a) * rwNeed(a)); });
  Object.keys(t.lockBy).forEach(k => { if (!ids[k]) n += t.lockBy[k]; });
  return n;
}
const moonsRwOf = u => Math.max(Math.floor(+(u && u.moonsRw) || 0), rwTotals().inn);
const moonsOutOf = u => Math.max(Math.floor(+(u && u.moonsOut) || 0), rwTotals().out);
/* Apri applicazione: una volta al giorno, durante i 14 giorni di test, il pulsante registra il test di oggi e dà OPEN_MOONS Lune (massimo 14 giorni per scambio). */
const OPEN_MOONS = 5;
const isAndroid = () => /Android/i.test(navigator.userAgent || '');
const pkgOf = l => { const m = /play\.google\.com\/(?:apps\/testing\/|store\/apps\/details\?(?:[^#\s]*&)?id=)([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)/i.exec(l || ''); return m ? m[1] : ''; };
const openUrl = (pkg, link) => 'intent://#Intent;package=' + pkg + ';action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;S.browser_fallback_url=' + encodeURIComponent(link) + ';end';
const opensOf = (u, sid) => (u && u.opens && Array.isArray(u.opens[sid])) ? u.opens[sid] : [];
const openMoons = u => Math.max(0, Math.floor(+(u && u.moonsOpen) || 0));
/* 'no' = test non avviato o finito, 'todo' = oggi ancora da registrare, 'done' = oggi già registrato, 'full' = tutti i 14 giorni raccolti */
function openState(s) {
  const el = elapsed(s, me); if (s.status !== 'active' || el === null || el > 14 || (s.fb && s.fb[me])) return 'no';
  const l = opensOf(S.users.get(me), s.id);
  if (l.indexOf(dkey(Date.now())) > -1) return 'done';
  return l.length >= 14 ? 'full' : 'todo';
}
/* Testato oggi = oggi hai già registrato il test con «Apri applicazione» (o hai raccolto tutti i 14 giorni). */
const testedToday = s => { const st = openState(s); return st === 'done' || st === 'full'; };
const TF_KEY = 'ironblind-tf';
const getTf = () => { try { return localStorage.getItem(TF_KEY) || ''; } catch (e) { return ''; } };
function openBox(s) {
  if (s.status !== 'active' || !isAndroid() || !S.theirLink) return '';
  const pkg = pkgOf(S.theirLink); if (!pkg) return '';
  const st = openState(s);
  const msg = st === 'todo' ? 'Una volta al giorno ricevi +' + OPEN_MOONS + ' 🌙 per il test di oggi.'
    : st === 'done' ? '✅ Test di oggi fatto: attendi la prossima giornata per la ricompensa.'
    : st === 'full' ? 'Hai già raccolto le Lune di tutti i giorni di questo test.'
    : (elapsed(s, me) === null ? 'Avvia il test per guadagnare Lune aprendo l\'app.' : '');
  return '<div><button type="button" class="btn primary" data-act="openApp" data-id="' + esc(s.id) + '">▶ <span>Apri applicazione</span></button></div>' + (msg ? '<p class="small muted openmsg">' + msg.replace(/^✅ /, '✅ ') + '</p>' : '');
}
const invMoons = u => Math.max(Math.min(INVITE_MAX * INVITE_MOONS + INVITE_EXTRA_MAX * INVITE_EXTRA, Math.floor(+(u && u.moonsInv) || 0)), inviteMoons());
const moonTotal = u => moonBase(u) + bonusOf(u) + moonsRwOf(u) + openMoons(u) + invMoons(u);
/* Posizione di iscrizione: quante persone con il profilo creato prima di me, più me. */
function joinRank(id) {
  const u = S.users.get(id), t = (u && u.createdAt) || 0; let n = 1;
  S.users.forEach((v, k) => { if (k === id || !v || !v.nick) return; const c = v.createdAt || 0; if (c < t || (c === t && k < id)) n++; });
  return n;
}
const welcomeKey = () => 'ironblind-welcome-' + me;
/* Nessun tetto alle Lune. moonHeld = Lune che possiedi; moonBalance = quelle libere, cioè senza le Lune promesse come ricompensa. */
const moonsBoostOf = u => Math.max(0, Math.floor(+(u && u.moonsBoost) || 0));
const moonHeld = u => Math.max(0, moonTotal(u) - ((u && u.moonsSpent) || 0) - moonsOutOf(u) - moonsBoostOf(u));
/* In evidenza: 10 slot da 7 giorni (raccolta boosts, id uid_idApp). at = inizio dello slot (se nel futuro lo slot è prenotato), until = scadenza tecnica (max 7 giorni da quando scrivi), m = Lune impegnate.
   La fine reale è max(until, at + 7 giorni). Chi arriva a slot pieni prenota il primo slot che si libera: nessuno viene scalzato prima della fine della sua settimana. Le Lune non tornano indietro. */
const BOOST_DAYS = 7, BOOST_MIN = 10, BOOST_SLOTS = 10, BOOST_MS = BOOST_DAYS * 864e5;
const bEnd = b => Math.max(+b.until || 0, (+b.at || 0) + BOOST_MS);
const bRun = b => (+b.at || 0) <= Date.now() && bEnd(b) > Date.now();
/* Il boost dell'app se è attivo o prenotato (non ancora finito). */
const boostOf = (uid, aid) => { const b = (S.boosts || new Map()).get(uid + '_' + aid); return b && bEnd(b) > Date.now() ? b : null; };
/* Le app in evidenza adesso: più Lune prima, a parità chi è partito prima. Al massimo 10. */
const boostTop = () => { const l = []; (S.boosts || new Map()).forEach(b => { if (b && bRun(b)) l.push(b); }); return l.sort((x, y) => y.m - x.m || (x.at || 0) - (y.at || 0)).slice(0, BOOST_SLOTS); };
const boostPos = b => boostTop().findIndex(x => x.uid === b.uid && x.id === b.id) + 1;
/* Primo istante in cui c'è uno slot libero per 7 giorni interi (ora, oppure quando finisce un'altra settimana). */
function boostStart(key) {
  const now = Date.now(), w = [];
  (S.boosts || new Map()).forEach((b, k) => { if (k !== key && b && bEnd(b) > now) w.push([+b.at || 0, bEnd(b)]); });
  const cand = [now].concat(w.map(x => x[1]).filter(e => e > now)).sort((x, y) => x - y);
  for (const t of cand) {
    const pts = [t].concat(w.map(x => x[0]).filter(st => st > t && st < t + BOOST_MS));
    if (pts.every(pt => w.filter(x => x[0] <= pt && x[1] > pt).length < BOOST_SLOTS)) return t;
  }
  return null;
}
function boostInfo(aid) {
  const cur = boostOf(me, aid), run = !!cur && bRun(cur);
  return { cur, run, wait: !!cur && !run, pos: run ? boostPos(cur) : 0 };
}
const fmtLeft = ms => { const m = Math.max(0, ms), d = Math.floor(m / 864e5), h = Math.floor(m % 864e5 / 36e5); return d > 0 ? d + (d === 1 ? ' giorno e ' : ' giorni e ') + h + (h === 1 ? ' ora' : ' ore') : h + (h === 1 ? ' ora' : ' ore'); };
const boostLeft = b => fmtLeft(bEnd(b) - Date.now());
const moonBalance = u => Math.max(0, moonHeld(u) - rwReserve());
const moonSlots = u => Math.floor(((u && u.moonsSpent) || 0) / MOON_COST);
const markers = u => ((u && u.spent) || []).filter(x => x === '#').length;
/* Slot extra = inviti non usati + slot ottenuti con le Lune o pagati, meno quelli già consumati (massimo 3 app extra). */
const otherCredits = u => Math.max(0, moonSlots(u) + paidSlots() - markers(u));
const creditsTotal = u => Math.min(MAX_EXTRA, otherCredits(u));
const freeSlots = u => Math.max(0, creditsTotal(u) - extraCount(u));
const rwOver = () => moonHeld(S.users.get(me)) - rwReserve() < 0;
const rwCanPromise = aid => { const ap = appOf(me, aid), r = rwReward(ap); return !r || rwNeed(ap) > 0 || moonBalance(S.users.get(me)) >= r; };
const rwBadge = a => rwShown(a) ?'<span class="rwb">Guadagna +' + rwReward(a) + ' 🌙</span>' : '';
const moonLabel = n => '🌕 ' + n + (n === 1 ? ' Luna' : ' Lune');
let moonWrite = false, pingOn = false;
/* Test in corso di una persona: scambi attivi in cui ha avviato il test e non ha ancora lasciato il feedback. */
const myTesting = () => mine().filter(sw => sw.status === 'active' && ms(sw.start && sw.start[me]) && !(sw.fb && sw.fb[me])).length;
/* Vetrina: app pubblicata su Google Play (link verificato solo nella forma) e app nel Cantiere (test in corso). */
const PLAY = /^https:\/\/play\.google\.com\//i;
/* iOS: link pubblico di TestFlight per il test, pagina dell'App Store per la vetrina. L'app iOS ha plat: 'ios'; senza plat è Android. */
const APPSTORE = /^https:\/\/apps\.apple\.com\//i;
const APPSTORE_PAGE = /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([^\/?#]+\/)?id\d+([\/?#].*)?$/i;
const TF_LINK = /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]{4,}\/?$/;
const isIos = a => !!(a && a.plat === 'ios');
const storeRe = a => isIos(a) ? APPSTORE : a && a.plat === 'web' ? /^https:\/\/[^\s\/?#]+\.[^\s\/?#]{2,}([\/?#]\S*)?$/i : PLAY;
const devsOf = u => (u && Array.isArray(u.dev) && u.dev.length ? u.dev : ['and']);
/* Web / PWA: link pubblico del sito, come iOS niente email né gruppi; basta un browser, quindi nessun vincolo di dispositivo e nessuna vetrina. App web ha plat: 'web'. */
const WEB_LINK = /^https:\/\/[^\s\/?#]+\.[^\s\/?#]{2,}([\/?#]\S*)?$/i;
const isWeb = a => !!(a && a.plat === 'web');
const isLite = a => isIos(a) || isWeb(a);
const canTry = (u, a) => isWeb(a) || devsOf(u).indexOf(isIos(a) ? 'ios' : 'and') > -1;
/* Al salvataggio il link deve essere la pagina di una app (…/store/apps/details?id=nome.pacchetto). Le app già salvate con altri link di play.google.com restano visibili. */
const PLAY_PAGE = /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+(&.*)?$/;
const urlMark = u => { u = u || ''; try { const x = new URL(u); if (PLAY_PAGE.test(u)) return esc(u); const i = u.indexOf(x.host); return esc(u.slice(0, i)) + '<mark>' + esc(x.host) + '</mark>' + esc(u.slice(i + x.host.length)); } catch (e) { return esc(u); } };
/* Riquadro visibile solo all'amministratore: link completo e pulsante per togliere l'app dalla vetrina. */
const linkAdmBox = (uid, a) => !isAdminUser() ? '' : '<div class="admbox"><span class="admt">Solo per te · amministratore</span><div class="admurl">' + urlMark(a.store) + '</div>'
  + (isWeb(a) ? (WEB_LINK.test(a.store || '') ? '<span class="pill ok">Link del sito</span>' : '<span class="pill bad">Non è un link valido</span>')
    : isIos(a) ? (APPSTORE_PAGE.test(a.store || '') ? '<span class="pill ok">Link dell\'App Store</span>' : '<span class="pill bad">Non è un link dell\'App Store</span>')
    : PLAY_PAGE.test(a.store || '') ? '<span class="pill ok">Link del Play Store</span>' : '<span class="pill bad">Non è un link del Play Store</span>')
  + '<div class="row"><button type="button" class="btn warn sm" data-act="hideApp" data-k="' + esc(uid + '_' + a.id) + '">Togli dalla vetrina</button></div></div>';
/* Testi della vetrina per piattaforma: Play Store, App Store o sito web. */
const storeName = a => isWeb(a) ? '' : isIos(a) ? 'App Store' : 'Google Play';
const storeOnline = a => isWeb(a) ? '✅ Sito online' : '✅ Online su ' + storeName(a);
const storeChip = a => isWeb(a) ? '✓ Sito online' : '✓ ' + storeName(a);
const storeBtn = (a, own) => isWeb(a) ? (own ? '▶ Vedi il sito' : '▶ Apri il sito') : (own ? '▶ Vedi su ' : '▶ Apri su ') + storeName(a);
const isPubApp = (uid, a) => !!(a && a.pub && storeRe(a).test(a.store || '') && !S.hidden.has(uid + '_' + a.id));
/* Vetrina permanente: le app pubblicate restano in Recensioni/Esplora anche dopo aver svuotato o concluso lo slot (raccolta showcase, id uid_idApp, nessun limite). */
const keptOf = uid => { const l = []; (S.showcase || new Map()).forEach(d => { if (d && d.uid === uid && d.id) l.push(Object.assign({}, d, { pub: true, kept: true })); }); return l; };
const pubAppsOf = uid => { const live = appsOf(uid), l = live.slice(); keptOf(uid).forEach(a => { if (!live.some(x => x.store === a.store)) l.push(a); }); return l; };
/* Copia in vetrina l'app che sta per uscire dallo slot, se è pubblicata su Google Play e non è già in vetrina. */
async function keepApp(a) {
  if (!a || !a.pub || !storeRe(a).test(a.store || '') || !a.name) return;
  if (keptOf(me).some(x => x.store === a.store)) return;
  const id = 'p' + Date.now().toString(36), d = { uid: me, id, name: a.name, cat: a.cat || 'Altro', desc: '', store: a.store, at: Date.now() };
  if (a.pdesc) d.pdesc = a.pdesc;
  if (isIos(a) || isWeb(a)) d.plat = a.plat;
  if (a.want) d.want = a.want;
  if (a.icon && ICO_RE.test(a.icon) && a.icon.length <= ICO_MAX) d.icon = a.icon;
  await setDoc(doc(db, 'showcase', me + '_' + id), d);
}
/* Test dell'app: scambi su IronBlind (prog) più eventuali tester esterni dichiarati dal proprietario (ext: n e data di inizio).
   Google Play conta i 14 giorni solo quando ci sono tutti e 12 i tester: il giorno 1 è quello in cui entra il dodicesimo. */
function buildInfo(a) {
  const p = (a && a.prog) || { n: 0, first: 0 }, e = a && a.ext && a.ext.n > 0 && a.ext.start ? a.ext : null;
  const en = e ? Math.min(50, Math.floor(e.n)) : 0;
  const st = (p.starts && p.starts.length) ? p.starts.slice() : (p.n && p.first ? new Array(Math.min(12, p.n)).fill(p.first) : []);
  for (let k = 0; k < Math.min(12, en); k++) st.push(e.start);
  st.sort((x, y) => x - y);
  const n = Math.max(st.length, (p.n || 0) + en), t12 = st.length >= 12 ? st[11] : 0, full = n >= 12 && t12 > 0;
  const finished = full && Date.now() - t12 >= 14 * DAY;
  const day = full ? Math.max(1, Math.min(14, Math.floor((Date.now() - t12) / DAY) + 1)) : 0;
  return { n, ext: en, full, finished, day };
}
const isBuildApp = (uid, a) => { if (isLite(a)) return false; const i = buildInfo(a); return !!(a && i.n > 0 && !i.finished && !S.hidden.has(uid + '_' + a.id)); };
const progDay = a => buildInfo(a).day;
/* Tester di una mia app: chi ha avviato il test; first = inizio del più vecchio test ancora in corso. */
function progOf(aid) {
  const t = []; mine().forEach(sw => { if (sw.status !== 'active' || aidOf(sw, me) !== aid) return; const o = sw.a === me ? sw.b : sw.a; const st = ms(sw.start && sw.start[o]); if (st) t.push(st); });
  t.sort((x, y) => x - y);
  if (!t.length) return { n: 0, starts: [] };
  return { n: t.length, starts: t.slice(0, 12) };
}
/* Salva nel profilo le Lune guadagnate e i test in corso, così si possono contare anche per la community. */
function syncMoons() {
  const u = S.users.get(me); if (!u || moonWrite || busy) return;
  const patch = {}; const t = moonsEarned(); if (t > (u.moons || 0)) patch.moons = t;
  const rt = rwTotals(); if (rt.inn > Math.floor(+u.moonsRw || 0)) patch.moonsRw = rt.inn; if (rt.out > Math.floor(+u.moonsOut || 0)) patch.moonsOut = rt.out;
  const im = inviteMoons(); if (loaded.users && im > Math.floor(+u.moonsInv || 0)) patch.moonsInv = im;
  let welcome = false;
  if (loaded.users && u.nick && !u.bonus && joinRank(me) <= WELCOME_N) { patch.bonus = WELCOME_MOONS; welcome = true; }
  if (loaded.users && u.nick) {
    const now = Date.now(), tk = dkey(now), sn = u.seen || {}, days = sn.days || [];
    if (days.indexOf(tk) < 0) patch.seen = { at: now, since: sn.since || tk, days: days.concat(tk).slice(-40) };
    else if (now - (sn.at || 0) > 30 * 60 * 1000) patch.seen = { at: now, since: sn.since || tk, days };
  }
  const n = Math.min(100, myTesting()); if (n !== (u.testing || 0)) patch.testing = n;
  appsOf(me).forEach(a => {
    const p = progOf(a.id), o = a.prog || { n: 0, starts: [] };
    if (p.n !== (o.n || 0) || JSON.stringify(p.starts) !== JSON.stringify(o.starts || [])) patch[(a.id === 'main' ? 'app' : 'extra.' + a.id) + '.prog'] = p;
  });
  if (!Object.keys(patch).length) return;
  moonWrite = true;
  updateDoc(doc(db, 'users', me), patch).then(() => {
    if (!welcome) return;
    try { if (localStorage.getItem(welcomeKey())) return; localStorage.setItem(welcomeKey(), '1'); } catch (e) { /* senza memoria locale può ripetersi */ }
    setTimeout(() => showMilestone('welcome'), 500);
  }).catch(e => console.error(e)).finally(() => { moonWrite = false; });
}
const slotsShown = u => { let free = freeSlots(u); return SLOTS.filter(k => { if (hasExtra(u, k)) return true; if (free > 0) { free--; return true; } return false; }); };
/* Diagnostica: ripete in locale le condizioni delle regole del profilo e dice la prima che non torna. */
function ruleProbe(d, o) {
  const isI = v => Number.isInteger(v), g = (v, f) => v === undefined ? f : v, len = v => (typeof v === 'string' ? v.length : 0);
  const chkApp = (a, n) => {
    if (typeof a.name !== 'string') return n + ' senza nome';
    if (a.name.length > 50) return n + ' nome>50'; if (len(a.desc) > 500) return n + ' descrizione>500'; if (len(a.pdesc) > 200) return n + ' descrizione vetrina>200'; if (len(a.want) > 40) return n + ' paese>40';
    if (['', 'group'].indexOf(g(a.acc, '')) < 0) return n + ' accesso';
    if (len(a.store) > 300) return n + ' link store>300'; if ('link' in a) return n + ' campo link';
    if (a.icon && !(typeof a.icon === 'string' && a.icon.length <= 7000 && ICO_RE.test(a.icon))) return n + ' icona';
    if (!(isI(g(a.reward, 0)) && g(a.reward, 0) >= 0 && g(a.reward, 0) <= 1000)) return n + ' ricompensa';
    if (g(a.ext && a.ext.n, 0) > 50) return n + ' tester esterni>50'; return '';
  };
  try {
    if (!d.nick || d.nick.length > 30) return 'nome'; if (!d.country) return 'paese'; if (len(d.bio) > 200) return 'bio>200';
    let r = chkApp(d.app || {}, 'app principale'); if (r) return r;
    if (d.extra) { const ks = Object.keys(d.extra); for (const k of ks) { if (['x1', 'x2', 'x3'].indexOf(k) < 0) return 'chiave extra ' + k; r = chkApp(d.extra[k], 'app ' + k); if (r) return r; } }
    if (d.spent && (!Array.isArray(d.spent) || d.spent.length > 100)) return 'spent';
    const num = (k, max, mod) => { const v = g(d[k], 0); return isI(v) && v >= 0 && v <= max && (!mod || v % mod === 0) ? '' : k + '=' + v; };
    for (const [k, mx, md] of [['moons', 100000], ['moonsSpent', 1e15, 20], ['moonsRw', 1e7], ['moonsOut', 1e7], ['moonsInv', 2000, 10], ['moonsOpen', 1e6, 5], ['moonsBoost', 1e9]]) { r = num(k, mx, md); if (r) return r; }
    if (d.opens && (typeof d.opens !== 'object' || Object.keys(d.opens).length > 200)) return 'opens>200';
    if (d.seen) { const s = d.seen; if (Object.keys(s).some(k => ['at', 'since', 'days'].indexOf(k) < 0)) return 'seen: campo extra'; if (!isI(s.at) || !isI(s.since) || !Array.isArray(s.days) || s.days.length > 40) return 'seen'; }
    if ([0, 20].indexOf(g(d.bonus, 0)) < 0) return 'bonus=' + d.bonus;
    for (const k of ['moons', 'moonsSpent', 'moonsRw', 'moonsOpen', 'moonsInv', 'moonsOut', 'moonsBoost', 'bonus']) if (g(d[k], 0) < g(o[k], 0)) return k + ' più basso di quello salvato (' + g(d[k], 0) + '<' + g(o[k], 0) + ')';
  } catch (x) { return 'controllo: ' + x.message; }
  return '';
}
async function recordInvite(old, hasApp) {
  if (!pendingInvite || !hasApp) return false;
  if (S.myRef || pendingInvite === me || !S.users.get(pendingInvite)) { clearInvite(); return false; }
  if (old.createdAt && Date.now() - old.createdAt > 7 * DAY) { clearInvite(); return false; }
  try { await setDoc(doc(db, 'refs', me), { by: pendingInvite, at: Date.now() }); clearInvite(); return true; } catch (e) { console.error(e); return false; }
}
/* ---------- Novità non lette (salvate su questo dispositivo) ---------- */
const seenKey = () => 'blinders-seen-' + me;
function getSeen() { try { return JSON.parse(localStorage.getItem(seenKey()) || '{}'); } catch (e) { return {}; } }
function markSeen(id) {
  if (!S.swaps.get(id)) return;
  const all = getSeen(); const lm = S.lastMsg.get(id);
  all[id] = { msg: Math.max(lm ? lm.at : 0, Date.now()), start: true, fb: true, acc: true, ready: true, joined: true, mail: true };
  try { localStorage.setItem(seenKey(), JSON.stringify(all)); } catch (e) { /* senza memoria locale gli avvisi restano finché non cambia lo stato */ }
  scheduleReadsSave();
}
/* Screenshot di installazione dell'altro, caricato ma non ancora confermato da me (lo screenshot sta in una sottoraccolta: lo ascolto per ogni scambio attivo). */
function proofPend(s) {
  try {
    const o = s.a === me ? s.b : s.a, p = S.pr && S.pr.get(s.id);
    return !!(s.status === 'active' && p && p.img && p.st === 'pending' && Date.now() - (p.at || 0) < PROOF_DAYS * DAY && !(s.conf && s.conf[o]));
  } catch (e) { return false; }
}
function unreadInfo(s) {
  const seen = getSeen()[s.id] || {}; const o = s.a === me ? s.b : s.a; const out = []; const lm = S.lastMsg.get(s.id);
  const nMsg = lm ? lm.list.filter(m => m.from !== me && m.at > (seen.msg || 0)).length : 0;
  if (nMsg) out.push(nMsg === 1 ? 'Nuovo messaggio' : nMsg + ' nuovi messaggi');
  if (ms(s.start && s.start[o]) && !seen.start) out.push('Ha avviato il test');
  if (s.ready && s.ready[o] && !seen.ready && !ms(s.start && s.start[me])) out.push('Ti ha aggiunto ai tester');
  if (s.joined && s.joined[o] && !seen.joined && !ms(s.start && s.start[o])) out.push('È entrato nel gruppo');
  if (s.mail && s.mail[o] && !seen.mail) out.push('Ha condiviso la sua email');
  if (s.fb && s.fb[o] && !seen.fb) out.push('Ha lasciato il feedback');
  if (s.a === me && s.status === 'active' && !seen.acc) out.push('Ha accettato lo scambio');
  const ev = s.status === 'active' && S.ev && S.ev.get(s.id);
  if (ev) {
    const k = ev.mine;
    if (k && k.st === 'asked' && Date.now() < (k.req || 0) + CHECK_HOURS * 3600000) out.push('Ti ha chiesto una prova di utilizzo');
    if (k && k.st === 'no') out.push('Non è convinto della prova di utilizzo');
    if (ev.their && ev.their.st === 'sent') out.push('Ha inviato la prova di utilizzo');
    if (ev.myProof && ev.myProof.st === 'no') out.push('Non trova la tua installazione');
  }
  if (s.status === 'active' && S.pf) {
    const pi = S.pf.get(s.id + ':' + o), po = S.pf.get(s.id + ':' + me);
    if (pi && pi.to === me && (pi.st === 'ask' || pi.st === 'no') && pfLive(pi)) out.push('Ti chiede un feedback su Play');
    if (po && po.st === 'wait' && pfLive(po)) out.push('Ha inviato il feedback su Play');
  }
  if (proofPend(s)) out.push('Ha inviato lo screenshot'); /* resta finché non confermi o rifiuti: è un'azione che tocca a te */
  return { labels: out, n: out.length + Math.max(0, nMsg - 1) };
}
const unreadOf = s => unreadInfo(s).labels;
/* Richieste di prova di utilizzo e screenshot rifiutati: stanno in sottodocumenti, quindi li ascolto per ogni scambio attivo (non solo con lo scambio aperto). */
function watchEv(id, o) {
  const evOf = () => { const m = S.ev || (S.ev = new Map()); let e = m.get(id); if (!e) m.set(id, e = {}); return e; };
  const isOpen = () => !!(S.route && S.route.t === 'swap' && S.route.id === id);
  const w = (key, ref, fn) => {
    if (msgWatch.has(key)) return;
    let first = true;
    msgWatch.set(key, onSnapshot(ref, sn => {
      const n = sn.exists() ? sn.data() : null; fn(n, first); first = false; updateBell(); render();
    }, () => { /* senza permesso non c'è nulla da segnalare */ }));
  };
  const say = t => { if (!isOpen()) notify(nameOf(o) + t, id); };
  w('ck:' + id, doc(db, 'swaps', id, 'checks', me), (n, first) => {
    const e = evOf(), was = e.mine; e.mine = n;
    if (first) return;
    if (n && n.st === 'asked' && !(was && was.req === n.req)) say(' ti ha chiesto una prova di utilizzo: hai 24 ore per inviare uno screenshot');
    if (n && n.st === 'no' && was && was.st !== 'no') say(' non è convinto della prova di utilizzo: invia un nuovo screenshot');
  });
  w('ct:' + id, doc(db, 'swaps', id, 'checks', o), (n, first) => {
    const e = evOf(), was = e.their; e.their = n;
    if (!first && n && n.st === 'sent' && !(was && was.st === 'sent' && was.at === n.at)) say(' ha inviato la prova di utilizzo');
  });
  w('pm:' + id, doc(db, 'swaps', id, 'proofs', me), (n, first) => {
    const e = evOf(), was = e.myProof; e.myProof = n;
    if (!first && n && n.st === 'no' && !(was && was.st === 'no')) say(' non trova la tua installazione: allega un nuovo screenshot');
  });
  /* Feedback su Play: una richiesta per direzione (documento con id = chi offre le Lune). */
  [me, o].forEach(owner => w('pf:' + id + ':' + owner, doc(db, 'swaps', id, 'pfb', owner), (n, first) => {
    const m = S.pf || (S.pf = new Map()), k = id + ':' + owner, was = m.get(k);
    if (n) m.set(k, Object.assign({ sid: id }, n)); else m.delete(k);
    if (first || !n) return;
    if (n.to === me && n.st === 'ask' && !(was && was.st === 'ask' && was.at === n.at)) say(' ti chiede un feedback su Google Play: ricevi ' + n.rw + ' 🌙');
    if (n.to === me && n.st === 'no' && was && was.st !== 'no') say(' non trova il tuo feedback su Play: invia un nuovo screenshot');
    if (n.to === me && n.st === 'ok' && was && was.st !== 'ok') say(' ha confermato il tuo feedback su Play: hai ricevuto ' + n.rw + ' 🌙');
    if (n.by === me && n.st === 'wait' && !(was && was.st === 'wait' && was.at === n.at)) say(' ha inviato il feedback su Play: controllalo');
  }));
}
function syncWatch() {
  S.swaps.forEach((s, id) => {
    const o = s.a === me ? s.b : s.a, pk = 'pr:' + id;
    if (s.status !== 'active' || !o) return;
    watchEv(id, o);
    if (msgWatch.has(pk)) return;
    let first = true;
    msgWatch.set(pk, onSnapshot(doc(db, 'swaps', id, 'proofs', o), sn => {
      const pr = S.pr || (S.pr = new Map()), was = pr.get(id), p = sn.exists() ? sn.data() : null;
      if (p) pr.set(id, p); else pr.delete(id);
      if (!first && p && p.st === 'pending' && (!was || was.at !== p.at)) {
        const open = S.route && S.route.t === 'swap' && S.route.id === id;
        if (!open) toast(nameOf(o) + ' ha inviato lo screenshot: confermalo');
        sysNotify('Screenshot da confermare', nameOf(o) + ' ha inviato lo screenshot dell\'installazione', id);
      }
      first = false; updateBell(); render();
    }, () => { /* senza permesso non c'è nulla da segnalare */ }));
  });
  S.swaps.forEach((s, id) => {
    if (s.status !== 'active' || msgWatch.has(id)) return;
    let first = true;
    msgWatch.set(id, onSnapshot(query(collection(db, 'swaps', id, 'messages'), orderBy('at', 'desc'), limit(30)), sn => {
      const list = sn.docs.map(read); const d = list[0];
      if (d) S.lastMsg.set(id, { at: d.at || 0, from: d.from, list: list.map(m => ({ at: m.at || 0, from: m.from })) });
      const open = S.route && S.route.t === 'swap' && S.route.id === id;
      if (!first && d && d.from !== me) { if (!open) toast('Nuovo messaggio da ' + nameOf(d.from)); sysNotify('Nuovo messaggio da ' + nameOf(d.from), String(d.text || '').slice(0, 100), id); }
      first = false; msgFirst.add(id);
      if (open) markSeen(id);
      render();
    }, () => { /* senza permesso non c'è nulla da segnalare */ }));
  });
}
/* Scambi ancora aperti: richieste in attesa e scambi accettati non ancora completati da entrambi. */
const openSwaps = () => mine().filter(s => s.status !== 'declined' && !isDone(s));
/* done = tester di quell'app (per la principale contano anche i feedback senza app indicata); n e avg = tutti i feedback ricevuti. */
/* Feedback a pubblicazione contemporanea: un feedback è visibile agli altri solo quando anche il destinatario ha lasciato il suo sullo stesso scambio, oppure sono passati 7 giorni. */
const FB_HOLD = 7 * DAY;
const fbPub = f => S.fb.has(f.swapId + '_' + f.to) || Date.now() - (f.at || 0) >= FB_HOLD;
function stats(id, a) {
  const cur = a || appsOf(id)[0] || { id: 'main', name: '' };
  let n = 0, sum = 0, done = 0;
  S.fb.forEach(f => { if (f.to === id) { if (fbPub(f)) { n++; sum += f.stars || 0; } if (f.app ? f.app === cur.name : cur.id === 'main') done++; } });
  return { done, n, avg: n ? sum / n : 0 };
}
function elapsed(s, uid) { const t = ms(s.start && s.start[uid]); return t ? (Date.now() - t) / DAY : null; }
const dayLabel = el => el === null ? 'Non avviato' : el >= 14 ? '14 giorni completati' : 'Giorno ' + (Math.floor(el) + 1) + ' di 14';
function tracker(el) { let h = '<div class="tracker" role="img" aria-label="' + esc(dayLabel(el)) + '">'; for (let i = 0; i < 14; i++) { let c = ''; if (el !== null) c = i < Math.floor(el) ? 'on' : (i === Math.floor(el) ? 'now' : ''); h += '<i class="' + c + '"></i>'; } return h + '</div>'; }
function meter(n, run) { run = run || 0; let h = '<div class="meter" role="img" aria-label="' + n + ' tester su 12' + (run ? ', ' + run + ' in corso' : '') + '">'; for (let i = 0; i < 12; i++) h += '<i class="' + (i < n ? 'on' : i < n + run ? 'run' : '') + '"></i>'; return h + '</div>'; }
/* Colore del voto: 4-5 giallo oro, 3 arancione, 2 arancione scuro, 1 rosso. */
const rcls = v => v >= 4 ? 'rg' : v >= 3 ? 'ro' : v >= 2 ? 'rd' : 'rr';
const rate = st => st.n ? '<span class="rate ' + rcls(st.avg) + '">★ ' + st.avg.toFixed(1) + ' · ' + st.n + '</span>' : '<span class="rate">Nessun feedback</span>';
const fmtD = t => new Date(t).toLocaleDateString(lang() === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'short' });
const fmtT = t => new Date(t).toLocaleTimeString(lang() === 'it' ? 'it-IT' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
const link = u => typeof u === 'string' && /^https:\/\//i.test(u) ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Apri link di test</a>' : '';
function statusPill(s) { if (isDone(s)) return '<span class="pill ok">Completato</span>'; if (s.status === 'proposed') return '<span class="pill warn">' + (s.b === me ? 'Richiesta ricevuta' : 'In attesa') + '</span>'; return '<span class="pill">In corso</span>'; }
const stars = n => '★'.repeat(n || 0) + '☆'.repeat(5 - (n || 0));

/* ---------- Viste ---------- */
function inviteBox(short) {
  if (!S.users.get(me)) return '';
  const n = validInvites().length, ex = extraInvites().length;
  const prog = '<span class="pill ' + (n ? 'ok' : '') + '">' + n + '/' + INVITE_MAX + ' amici' + (ex ? ' + ' + ex : '') + '</span>';
  if (short) return '<div class="card"><div class="row between"><b>Invita un amico e guadagna Lune</b>' + prog + '</div><p class="small muted">Quando un amico si registra e pubblica la sua prima app ricevi ' + INVITE_MOONS + ' 🌙 (i primi ' + INVITE_MAX + ' amici), poi ' + INVITE_EXTRA + ' 🌙 per ogni amico in più.</p><div><button class="btn" data-act="invite">Invita un amico</button></div></div>';
  return '<div class="card"><div class="row between"><h2>Invita un amico</h2>' + prog + '</div>'
    + '<p class="small muted">I primi ' + INVITE_MAX + ' amici che si registrano con il tuo link e pubblicano la loro prima app ti regalano ' + INVITE_MOONS + ' 🌙 ciascuno. Dal quarto in poi ricevi ' + INVITE_EXTRA + ' 🌙 per ogni amico, senza limite, quando ha anche avviato il suo primo test.</p>'
    + '<div class="row"><button class="btn primary" data-act="invite">Invita un amico</button><button class="btn" data-act="copy" data-text="' + esc(inviteLink()) + '" data-msg="Link copiato!">Copia link</button></div>'
    + '<p class="small muted">Lune guadagnate con gli inviti: ' + inviteMoons() + '.</p></div>';
}
/* Voto medio e pulsante «Vota l'app» sotto ogni app in vetrina. */
function voteBox(uid, a, own, full) {
  const l = votesOf(uid, a), n = l.length, rw = vrwOf(uid, a), id = vidOf(uid, appKey(a), me), p = S.vp.get(id), pr = S.vpriv.get(id), pv = S.votes.get(id);
  const vk = uid + '_' + a.id, vo = !!(S.vx && S.vx[vk]), lbl = '<span class="small muted"><b>' + n + '</b> <span>' + (n === 1 ? 'voto confermato' : 'voti confermati') + '</span></span>';
  let h = '<div class="vbox">' + (n ? (full ? '<div class="row"><button type="button" class="vpill" data-act="vtoggle" data-k="' + esc(vk) + '" aria-expanded="' + vo + '"><span class="vst">★</span><b>' + fmtAvg(voteAvg(l)) + '</b>' + lbl + '<i class="vch" aria-hidden="true">▾</i></button></div>' : '<div class="vscore"><b>★ ' + fmtAvg(voteAvg(l)) + '<small>/10</small></b>' + lbl + '</div>') : '<p class="small muted">Ancora nessun voto.</p>');
  if (full && n) h += '<div class="vlist' + (vo ? ' open' : '') + '">' + l.slice().sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 10).map(v => '<div class="vrv"><div class="row"><b>' + esc(nameOf(v.voter)) + '</b><span class="vv">' + v.stars + '/10</span></div>' + (v.c ? '<div class="small">' + esc(v.c) + '</div>' : '') + '</div>').join('') + '</div>';
  if (!own) {
    if (p && p.st === 'ok') h += '<div class="row"><span class="pill ok">✅ <span>Hai votato</span> <b>' + ((pr && pr.stars) || (pv && pv.stars) || '') + '/10</b></span></div>';
    else if (vpLive(p)) h += '<div class="row"><span class="pill warn">⏳ <span>Voto in attesa di conferma</span></span></div>';
    else {
      if (p && p.st === 'no') h += '<div class="row"><span class="pill bad"><span>Non risulta l\'installazione</span></span></div>';
      else if (p && p.st === 'wait') h += '<div class="row"><span class="pill warn"><span>Conferma scaduta</span></span></div>';
      h += '<div class="row"><button type="button" class="btn' + (full ? '' : ' primary') + '" data-act="voteOpen" data-id="' + esc(uid) + '" data-a="' + esc(a.id) + '">' + (p ? '📷 <span>Invia un altro screenshot</span>' : '⭐ <span>Vota l\'app</span>') + '</button>' + (rw ? '<span class="rwb in">Guadagna +' + rw + ' 🌙</span>' : '') + '</div>';
    }
  } else h += '<div class="row"><button type="button" class="btn ' + (full ? '' : 'ghost ') + 'sm" data-act="' + (a.kept ? 'vbudget' : 'budget') + '" data-a="' + esc(a.id) + '">🌙 <span>Ricompensa per i voti</span></button>' + (rw ? '<span class="small muted"><b>' + rw + ' 🌙</b> <span>per ogni voto</span></span>' : '') + '</div>';
  return h + '</div>';
}
/* Il proprietario vede solo lo screenshot: il voto resta nascosto finché non conferma. */
function voteInbox() {
  const l = vpending(); if (!l.length) return '';
  return '<section class="card vinbox"><h3>⭐ <span>Voti da confermare</span></h3><p class="small muted">Controlla solo lo screenshot: se l\'app risulta installata, conferma. Il voto non lo vedi, così non ti influenza.</p>'
    + l.map(p => { const a = pubAppsOf(me).find(x => appKey(x) === p.key), r = vpRw(p);
      return '<div class="box"><div class="row between"><b>' + esc(nameOf(p.voter)) + '</b><span class="small muted">' + esc(a ? a.name : '') + '</span></div>'
        + (typeof p.img === 'string' && SHOT_RE.test(p.img) ? '<img class="vshot" alt="" src="' + p.img + '">' : '')
        + '<p class="small">🔒 <span>Non vedrai il voto.</span> ' + (r ? '<span>Se confermi paghi</span> <b>' + r + ' 🌙</b>' : '<span>Nessuna ricompensa per questo voto.</span>') + '</p>'
        + '<div class="row"><button type="button" class="btn primary" data-act="voteOk" data-id="' + esc(p.id) + '">✅ <span>Installazione confermata</span></button><button type="button" class="btn" data-act="voteNo" data-id="' + esc(p.id) + '">❌ <span>Non risulta</span></button></div></div>'; }).join('') + '</section>';
}
/* Passi per votare: 1 voto e commento, 2 screenshot di installazione. */
function voteSheet() {
  const v = S.vote; if (!v) return '';
  const a = pubAppsOf(v.uid).find(x => x.id === v.aid); if (!a) return '';
  const rw = vrwOf(v.uid, a), st = v.step || 1;
  const step = (n, body) => '<div data-vs="' + n + '"' + (st === n ? '' : ' hidden') + '>' + body + '</div>';
  const chips = Array.from({ length: 10 }, (_, i) => '<button type="button" class="vchip" data-act="voteStar" data-n="' + (i + 1) + '" aria-pressed="' + (v.stars === i + 1) + '">' + (i + 1) + '</button>').join('');
  const s1 = step(1, '<div class="lab-t">Da 1 a 10, quanto ti è piaciuta?</div><div class="vscale">' + chips + '</div>'
    + '<label for="v-c">Commento (facoltativo)<textarea id="v-c" maxlength="140" rows="2" placeholder="Una riga per chi scopre l\'app">' + esc(v.c || '') + '</textarea><span class="field-note" id="c-v-c">' + (v.c || '').length + '/140</span></label>'
    + (rw ? '<div class="banner">🌙 <span>Se il proprietario conferma l\'installazione ricevi</span> <b>+' + rw + ' 🌙</b></div>' : '')
    + '<div class="row"><button type="button" class="btn primary" data-act="voteStep" data-s="2">Avanti</button><button type="button" class="btn ghost" data-act="sheetClose">Annulla</button></div>');
  const s2 = step(2, '<div class="lab-t">Prova di installazione</div><p class="small">' + (isWeb(a) ? 'Carica uno screenshot del sito aperto sul tuo dispositivo.' : isIos(a) ? 'Carica uno screenshot della pagina su App Store con il pulsante «Apri», oppure dell\'app aperta sul tuo iPhone.' : 'Carica uno screenshot della pagina su Google Play con i pulsanti «Disinstalla» e «Apri», oppure dell\'app aperta sul tuo telefono.') + '</p>'
    + '<div class="drop"><img class="vshot" id="v-pv" alt=""' + (v.img ? ' src="' + v.img + '"' : ' hidden') + '><span class="small muted" id="v-dt">' + (v.img ? 'Screenshot pronto' : 'Nessuno screenshot scelto') + '</span><button type="button" class="btn sm" data-act="pickFile" data-k="votein">Scegli screenshot</button></div>'
    + '<div class="banner">🔒 <b>Il proprietario vedrà solo lo screenshot, non il tuo voto.</b> <span>Il voto compare in vetrina dopo la sua conferma.</span></div>'
    + '<div class="row"><button type="button" class="btn primary" id="v-send" data-act="voteSend"' + (v.img ? '' : ' disabled') + '>Invia per conferma</button><button type="button" class="btn ghost" data-act="voteStep" data-s="1">Indietro</button></div>');
  return '<div class="asbg" data-k="vote"><div class="slot assheet" role="dialog" aria-label="Vota l\'app"><div class="row between"><div><h3>' + esc(a.name) + '</h3><span class="small muted sub">' + (st === 1 ? 'Passo 1 di 2 · Il tuo voto' : 'Passo 2 di 2 · Prova di installazione') + '</span></div><button type="button" class="btn ghost sm" data-act="sheetClose" aria-label="Chiudi">✕</button></div>'
    + '<div class="steps" aria-hidden="true"><i class="on"></i><i' + (st === 2 ? ' class="on"' : '') + '></i></div>' + s1 + s2 + '</div></div>';
}
/* Profilo: voti ricevuti dalle app in vetrina. */
function voteSummary(uid) {
  const l = pubAppsOf(uid).filter(a => isPubApp(uid, a)).map(a => ({ a, v: votesOf(uid, a) })).filter(x => x.v.length); if (!l.length) return '';
  const all = [].concat(...l.map(x => x.v));
  return '<section class="card"><div class="row between"><h3>⭐ <span>Voti ricevuti</span></h3><span class="pill ok">★ ' + fmtAvg(voteAvg(all)) + '<small>/10</small>' + (l.length > 1 ? ' <small>media</small>' : '') + '</span></div>'
    + l.map(x => '<div class="row between small"><span>' + esc(x.a.name) + '</span><span>' + (l.length > 1 ? '<b>★ ' + fmtAvg(voteAvg(x.v)) + '</b>/10 · ' : '') + '<b>' + x.v.length + '</b> <span>' + (x.v.length === 1 ? 'voto' : 'voti') + '</span></span></div>').join('') + '</section>';
}
function exploreItems() {
  const q = S.q.trim().toLowerCase(), tab = S.xt;
  const mineApps = appsOf(me);
  const arr = []; let hidden = 0;
  S.users.forEach((u, id) => {
    const own = id === me;
    if (own && tab === 'all') return;
    if (S.fc && u.country !== S.fc) return;
    (tab === 'pub' ? pubAppsOf(id) : appsOf(id)).forEach(a => {
      if (tab === 'build' && !isBuildApp(id, a)) return;
      if (tab === 'pub' && !isPubApp(id, a)) return;
      if (q && (a.name + ' ' + (u.nick || '') + ' ' + (a.cat || '')).toLowerCase().indexOf(q) < 0) return;
      const ex = own ? null : swapForCard(id, a.id);
      const ok = !own && canTest(me, id, a.id) && (!mineApps.length || mineApps.some(m => canTest(id, me, m.id)));
      if (!own && !ex && !ok && tab !== 'pub') { hidden++; return; }
      arr.push({ id, u, a, ex, own, st: stats(id, a) });
    });
  });
  arr.sort((x, y) => (rwShown(y.a) ? rwReward(y.a) : 0) - (rwShown(x.a) ? rwReward(x.a) : 0) ||y.st.done - x.st.done || (y.u.createdAt || 0) - (x.u.createdAt || 0));
  const note = hidden ? '<p class="small muted">' + hidden + (hidden === 1 ? ' app nascosta perché non è' : ' app nascoste perché non sono') + ' compatibili con i paesi o i dispositivi richiesti da te o da loro.</p>' : '';
  if (!arr.length) {
    if (tab === 'build') return '<div class="empty"><h3>Nessun progetto nel Cantiere</h3><p class="muted">Quando uno sviluppatore avvia i 14 giorni di test, la sua app compare qui con la barra di avanzamento.</p></div>' + note;
    if (tab === 'pub') return '<div class="empty"><h3>Ancora nessuna app pubblicata</h3><p class="muted">Hai già pubblicato la tua app su Google Play? Vai nel Profilo, spunta «già pubblicata» e aggiungi il link: comparirà qui.</p></div>' + note;
    return '<div class="empty"><h3>Nessuna app da testare per ora</h3><p class="muted">' + (q || S.fc ? 'Prova con un altro nome, categoria o paese.' : 'Pubblica la tua app dal profilo e invita altri sviluppatori.') + '</p></div>' + note;
  }
  return arr.map(x => {
    let act = '';
    const pubd = isPubApp(x.id, x.a), build = isBuildApp(x.id, x.a);
    if (x.own) act = '';
    else if (x.a.kept) act = '';
    else if (!mineApps.length || !countryOk2()) act ='<button class="btn ghost" data-act="tab" data-tab="profile">Completa prima il tuo profilo</button>';
    else if (x.ex) act = '<button class="btn" data-act="swap" data-id="' + esc(x.ex.id) + '">Apri scambio</button>';
    else {
      const elig = mineApps.filter(m => canTest(x.id, me, m.id) && canTest(me, x.id, x.a.id) && !pairOpen(x.id, m.id, x.a.id));
      if (!elig.length) act = tab === 'pub' ? '' : '<p class="small muted">Nessuna delle tue app è compatibile o libera per questo scambio.</p>';
      else {
        /* Con una sola app compatibile si propone subito; con più app si apre la finestra di scelta. */
        act = '<button class="btn primary" data-act="' + (elig.length > 1 ? 'proposePick' : 'propose') + '" data-id="' + esc(x.id) + '" data-oa="' + esc(x.a.id) + '" data-ma="' + esc(elig[0].id) + '">Proponi scambio 1 a 1</button>';
      }
    }
    let state = '', extra = '';
    if (pubd) {
      state = '<span class="pill ok">' + storeOnline(x.a) + '</span>';
      extra = voteBox(x.id, x.a, x.own, false) + '<div class="row"><a class="btn" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="' + esc(x.a.store) + '">' + storeBtn(x.a, true) + '</a></div>' + linkAdmBox(x.id, x.a);
    } else if (build) {
      state = '<span class="pill build">🚧 Nel Cantiere</span>';
      const bi = buildInfo(x.a), act2 = Math.max(0, Math.min(12, bi.n));
      const w = bi.full ? Math.round(bi.day / 14 * 100) : 0;
      extra = '<div class="xprog"><span class="tst" role="img" aria-label="' + act2 + ' tester attivi su 12">' + Array.from({ length: 12 }, (_, k) => '<i class="' + (k < act2 ? 'on' : '') + '"></i>').join('') + '</span><b>' + (bi.full ? 'Giorno ' + bi.day + ' di 14' : act2 + ' tester su 12') + '</b></div>'
        + (bi.full ? '<div class="bar w" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + w + '"><i style="width:' + w + '%"></i></div>' : '<p class="xnote">Il conto dei 14 giorni parte quando ci sono tutti e 12 i tester.</p>')
        + (bi.ext ? '<p class="xnote">di cui ' + bi.ext + (bi.ext === 1 ? ' esterno' : ' esterni') + '</p>' : '');
    }
    const budget = x.own && !x.a.kept ?'<div><button type="button" class="btn ghost sm" data-act="budget" data-a="' + esc(x.a.id) + '">🌙 <span>Gestione Budget</span></button></div>' : '';
    const canRep = !x.own && !x.a.kept && (pubd || build), k = x.id + '-' + x.a.id;
    return '<article class="card app' + xcls(x.a.id) + '"><div class="xhd"><button class="who" data-act="user" data-id="' + esc(x.id) + '">' + av(x.id) + '<span class="n">' + esc(nameOf(x.id)) + '</span></button><span class="xrt">' + rwBadge(x.a) + (canRep ? '<button type="button" class="xmore" data-act="xmenu" aria-label="Altre azioni" aria-expanded="false">⋯</button>' : '') + '</span></div>'
      + (canRep ? '<div class="xmenu" hidden><button type="button" data-act="report" data-id="' + esc(x.id) + '" data-a="' + esc(x.a.id) + '">🚩 <span>Segnala</span></button></div>' : '')
      + '<div><div class="small muted mono xk">' + (isExtra(x.a.id) ? '' : '📱 ') + 'APP DA TESTARE' + (isExtra(x.a.id) ? ' · <span>🧩 App extra</span>' : '') + '</div><div class="aprow">' + appIc(x.a) + '<div style="min-width:0"><h3 class="appname">' + esc(x.a.name) + '</h3>' + rate(x.st) + '</div></div>'
      + '<div class="rchips"><span class="rch">' + esc(x.a.cat || 'Altro') + '</span>' + (isIos(x.a) ? '<span class="rch">🍎 iOS</span>' : isWeb(x.a) ? '<span class="rch">🌐 Web</span>' : '') + '<span class="rch">' + esc(x.u.country || 'Paese n.d.') + '</span>' + (state ? state.replace('class="pill ok"', 'class="rch ok"').replace('class="pill build"', 'class="rch cant"') : '') + (x.own ? '<span class="rch own">La tua app</span>' : '') + '</div>'
      + '<p class="xdet"><span>Cerca: ' + esc(x.a.want || 'tutti i paesi') + '</span> · <span>' + x.st.done + ' tester completati</span></p></div>'
      + (x.a.desc ? '<p class="desc">' + esc(x.a.desc) + '</p>' : '')
      + extra + (act ? '<div>' + act + '</div>' : '') + budget + '</article>';
  }).join('') + note;
}
const countryOk2 = () => !!countryOf(me);
function xtabs() {
  let b = 0, p = 0; S.users.forEach((u, id) => { appsOf(id).forEach(a => { if (isBuildApp(id, a)) b++; }); pubAppsOf(id).forEach(a => { if (isPubApp(id, a)) p++; }); });
  const t = [['all', 'Tutte', 0], ['build', '🚧 Il Cantiere', b], ['pub', '✅ Pubblicate', p]];
  return '<div class="seg" role="tablist" aria-label="Elenco app">' + t.map(x => '<button type="button" role="tab" aria-selected="' + (S.xt === x[0]) + '" class="' + (S.xt === x[0] ? 'on' : '') + '" data-act="xtab" data-t="' + x[0] + '">' + x[1] + (x[2] ? ' <span class="cnt">' + x[2] + '</span>' : '') + '</button>').join('') + '</div>';
}
function countryFilter() {
  const have = new Set(); S.users.forEach((u, id) => { if (id !== me && u.country && appsOf(id).length) have.add(u.country); });
  const list = COUNTRIES.filter(c => have.has(c) || c === S.fc);
  return '<label for="fc">Paese dello sviluppatore<select id="fc"><option value="">Tutti i paesi</option>' + list.map(c => '<option value="' + c + '"' + (c === S.fc ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></label>';
}
const fmtN = n => Number(n).toLocaleString(lang() === 'it' ? 'it-IT' : 'en-GB');
function statsBanner() {
  let devs = 0, apps = 0, tests = 0;
  S.users.forEach((u, id) => { if (!u || !u.nick) return; devs++; apps += appsOf(id).length; tests += id === me ? Math.min(100, myTesting()) : Math.min(100, Math.max(0, Math.floor(+u.testing || 0))); });
  const c = (x, n, l) => '<div class="sn" style="left:' + x + '%"><b>' + fmtN(n) + '</b><span>' + l + '</span></div>';
  return '<div class="stats" role="group" aria-label="' + fmtN(devs) + ' sviluppatori iscritti, ' + fmtN(tests) + ' test in corso, ' + fmtN(apps) + ' app pubblicate"><img src="contatore2.jpg" alt="" width="1600" height="888" decoding="async">'
    + c(46.3, devs, 'Sviluppatori<br>Iscritti') + c(67.4, tests, 'Test in<br>Corso') + c(88.5, apps, 'App<br>Pubblicate') + '</div>';
}
/* Recensioni: le app già in produzione su Google Play. Nessuna ricompensa legata alle recensioni; si scrive sullo store. */
function reviewItems() {
  const q = (S.rq || '').trim().toLowerCase(), arr = [];
  S.users.forEach((u, id) => { if (!u || !u.nick) return; pubAppsOf(id).forEach(a => {
    if (!isPubApp(id, a)) return;
    if (q && (a.name + ' ' + u.nick + ' ' + (a.cat || '')).toLowerCase().indexOf(q) < 0) return;
    /* Ordine: chi offre di più per il voto, poi chi ha meno voti, poi le più recenti. Una ricompensa senza voti ancora confermati conta al massimo 10 🌙, per non premiare promesse vuote. Il boost non conta qui: ha la sua fascia «In evidenza». */
    const vl = votesOf(id, a), vn = vl.length, rw = vrwOf(id, a), bx = boostOf(id, a.id), f = S.rf || 'rec', pl = isIos(a) ? 'ios' : isWeb(a) ? 'web' : 'and';
    if ((f === 'and' || f === 'ios' || f === 'web') && pl !== f) return;
    if (f === 'rw' && !rw) return;
    arr.push({ id, u, a, own: id === me, bo: bx && bRun(bx) ? bx : null, bw: bx && !bRun(bx) ? bx : null, vr: vn ? rw : Math.min(rw, 10), vn, av: vn ? voteAvg(vl) : -1 });
  }); });
  const rec = x => x.u.updatedAt || x.u.createdAt || 0, fs = S.rf || 'rec';
  arr.sort((x, y) => fs === 'vot' ? y.av - x.av || y.vn - x.vn || rec(y) - rec(x) : fs === 'new' ? rec(y) - rec(x) : y.vr - x.vr || x.vn - y.vn || rec(y) - rec(x));
  if (!arr.length) return '<div class="empty"><h3>' + (q || (S.rf && S.rf !== 'rec') ? 'Nessuna app trovata' : 'Ancora nessuna app in produzione') + '</h3><p class="muted">' + (q ? 'Prova con un altro nome, categoria o sviluppatore.' : S.rf && S.rf !== 'rec' ? 'Prova con un altro filtro.' : 'Quando uno sviluppatore spunta «già pubblicata» e aggiunge il link dello store o del sito, la sua app compare qui.') + '</p></div>';
  return arr.map(x => '<article class="card app" id="rc-' + esc(x.id + '_' + x.a.id) + '"><div class="aprow">' + appIc(x.a) + '<div style="min-width:0"><h3 class="appname">' + esc(x.a.name) + '</h3><span class="small muted"><span>di</span> ' + esc(x.u.nick) + (x.u.country ? ' · ' + esc(x.u.country) : '') + '</span></div>' + (x.own ? '<button type="button" class="mngb" data-act="vmng" data-a="' + esc(x.a.id) + '" aria-label="Gestisci vetrina">⚙️</button>' : '') + '</div>'
    + '<div class="rchips"><span class="rch">' + esc(x.a.cat || 'Altro') + '</span><span class="rch ok">' + storeChip(x.a) + '</span>' + (x.own ? '<span class="rch own">La tua app</span>' : '') + '</div>'
    + (x.bo && x.bo.d ? '<p class="bpromo">' + esc(x.bo.d) + '</p>' : '')
    + (x.a.pdesc ? '<p class="desc">' + esc(x.a.pdesc) + '</p>' : '')
    + (x.own && !x.a.pdesc ? '<p class="small muted">✍️ <span>Aggiungi una descrizione dal tasto</span> ⚙️</p>' : '')
    + voteBox(x.id, x.a, x.own, true) + '<div class="row"><a class="btn primary" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="' + esc(x.a.store) + '">' + storeBtn(x.a, x.own) + '</a>'
    + (x.own || x.a.kept ? '' : '<button type="button" class="btn ghost sm" data-act="report" data-id="' + esc(x.id) + '" data-a="' + esc(x.a.id) + '">Segnala</button>') + '</div>' + linkAdmBox(x.id, x.a) + '</article>').join('');
}
/* Fascia «In evidenza»: le app con uno slot attivo (max 10), come «Chi aiuta di più». Toccando un'app si va alla sua scheda. */
function boostStrip() {
  const top = boostTop().filter(b => pubAppsOf(b.uid).some(a => a.id === b.id));
  const free = Math.max(0, BOOST_SLOTS - top.length);
  return '<section class="tophd card"><div class="row between"><h3>🚀 In evidenza</h3><span class="topmo"><span>Slot</span> ' + top.length + '/' + BOOST_SLOTS + '</span></div><div class="topstrip">'
    + top.map((b, i) => { const a = pubAppsOf(b.uid).find(x => x.id === b.id); return '<button type="button" class="topdv' + (b.uid === me ? ' mine' : '') + '" data-act="bstPick" data-k="' + esc(b.uid + '_' + b.id) + '"><span class="topic">' + appIc(a, '') + '<span class="topmed" aria-hidden="true">' + (i < 3 ? ['🥇', '🥈', '🥉'][i] : '<span class="topnum">' + (i + 1) + '</span>') + '</span></span><span class="topn">' + esc(shortN(a.name)) + '</span><span class="bcost">' + b.m + ' 🌙</span></button>'; }).join('')
    + Array.from({ length: Math.min(free, 3) }, () => '<button type="button" class="topdv free" data-act="bstFree"><span class="topic"><span class="topfree">＋</span></span><span class="topn"><span>Promuovi</span></span><span class="small muted"><span>da</span> ' + BOOST_MIN + ' 🌙</span></button>').join('')
    + '</div></section>';
}
/* Filtri rapidi di Recensioni: ordinamenti e piattaforma. */
const RF = [['rec', 'Più ricompensa'], ['vot', 'Più votate'], ['new', 'Recenti'], ['rw', 'Con ricompensa'], ['and', 'Android'], ['ios', 'iOS'], ['web', 'Siti']];
const rfBar = () => RF.map(f => '<button type="button" class="rfc' + ((S.rf || 'rec') === f[0] ? ' on' : '') + '" data-act="rfilt" data-f="' + f[0] + '">' + f[1] + '</button>').join('');
function rfDraw() { const b = $('#rflt'), l = $('#rlist'); if (b) b.innerHTML = rfBar(); if (l) l.innerHTML = reviewItems(); }
/* Regole e voti: tutto il testo informativo, in una finestra. */
function openRules() {
  const r = (e, t, d) => '<div class="rrule"><span class="re">' + e + '</span><span><b>' + t + '</b><span>' + d + '</span></span></div>';
  openModal('Regole e voti', r('⚠️', 'Solo app e siti già online', 'In questa sezione vanno solo app già pubblicate su Google Play o App Store e siti già online. Per le app Android serve aver superato il test chiuso. Le altre verranno rimosse dalla vetrina.')
    + r('⭐', 'Voti in IronBlind', 'Il voto da 1 a 10 è interno a IronBlind e non è una recensione sullo store. Chi vota allega la prova di installazione (per un sito, di utilizzo) e il proprietario può offrire Lune dopo averla confermata.')
    + r('✍️', 'Recensioni sugli store', 'Su Google Play e App Store restano libere e senza ricompense.')
    + '<div><button type="button" class="btn primary" data-act="aboutClose">Ho capito</button></div>');
}
/* Strumenti del proprietario, fuori dalla card pubblica. */
function openMng(aid) {
  const a = pubAppsOf(me).find(x => x.id === aid); if (!a) return;
  const bi = boostInfo(aid), cur = bi.cur, rw = vrwOf(me, a), go = (to, cls, t) => '<button type="button" class="btn' + cls + '" data-act="vmgo" data-to="' + to + '" data-a="' + esc(aid) + '">' + t + '</button>';
  const row = (k, v, btn) => '<div class="mrow"><b>' + k + '</b><div class="small muted">' + v + '</div>' + btn + '</div>';
  openModal('Gestisci vetrina', row('✍️ <span>Descrizione</span>', a.pdesc ? 'Presente: compare nella tua card pubblica.' : 'Manca: senza testo la tua app si presenta solo con il nome e l\'icona.', go('pdesc', a.pdesc ? '' : ' primary', a.pdesc ? 'Modifica descrizione' : 'Aggiungi descrizione'))
    + row('🚀 <span>In evidenza</span>', bi.run ? '🚀 In evidenza ancora ' + boostLeft(cur) + ' · ' + cur.m + ' 🌙 impegnate · ' + Math.max(1, boostPos(cur)) + 'ª posizione' : bi.wait ? '⏳ Slot prenotato: parte tra ' + fmtLeft((+cur.at || 0) - Date.now()) + ' · ' + cur.m + ' 🌙 impegnate' : 'Non è in evidenza.', go('boost', '', cur ? '➕ Aggiungi altre Lune' : '🚀 Metti in evidenza'))
    + row('🌙 <span>Ricompensa per i voti</span>', rw ? '<b>' + rw + ' 🌙</b> <span>per ogni voto</span>' : 'Nessuna ricompensa per i voti.', go('rw', '', '🌙 <span>Ricompensa per i voti</span>')));
}
const shortN = s => { s = String(s || ''); return s.length > 9 ? s.slice(0, 8) + '…' : s; };
const reviewsView = () => '<h2 class="rtitle">Recensioni</h2><div class="rbar"><span class="rbt"><b>Solo app e siti online</b> · <span>Voti interni 1–10, separati dagli store</span></span><button type="button" class="rlk" data-act="rulesOpen">Leggi regole</button></div>'
  + '<input id="rq" class="rsrch" type="search" value="' + esc(S.rq || '') + '" placeholder="Cerca un\'app" aria-label="Cerca un\'app"><div class="rflt" id="rflt">' + rfBar() + '</div>' + boostStrip() + '<div id="rlist">' + reviewItems() + '</div>';
/* Le mie app con la ricompensa attuale e l'accesso alla Gestione Budget. */
const rwStatus = a => a ? (rwReward(a) ? '<span class="rwb in">Guadagna +' + rwReward(a) + ' 🌙</span>' : '<span class="muted">Nessun budget attivo</span>') : '';
function ownRw() {
  const l = appsOf(me); if (!l.length) return '';
  const a = l.find(x => x.id === S.rwSel) || l[0];
  return '<section class="card rwcard"><h3>🌙 <span>Ricompensa per i tuoi tester</span></h3><p class="small muted">Offri Lune a chi completa i 14 giorni di test: le app con la ricompensa più alta compaiono in cima a Esplora.</p>'
    + '<div class="rwrow">' + (l.length > 1 ? '<select id="rwsel" class="rwsel" aria-label="App">' + l.map(x => '<option value="' + esc(x.id) + '"' + (x.id === a.id ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select>' : '<b>' + esc(a.name) + '</b>')
    + '<span id="rwst">' + rwStatus(a) + '</span><button type="button" class="btn ghost sm" data-act="budget" data-a="' + esc(a.id) + '"><span>Gestisci budget</span></button></div></section>';
}
/* Scelta dell'app con cui proporre lo scambio (quando ne ho più di una compatibile). */
function openPropPick(oid, oa) {
  const them = appOf(oid, oa); if (!them) return;
  const el = appsOf(me).filter(m => canTest(oid, me, m.id) && canTest(me, oid, oa) && !pairOpen(oid, m.id, oa));
  if (!el.length) { toast('Nessuna delle tue app è compatibile o libera per questo scambio.'); return; }
  openModal('Con quale tua app?', '<p class="small muted"><span>Scegli l\'app che metti in scambio con</span> <b>' + esc(them.name) + '</b></p>'
    + el.map(m => '<button type="button" class="popt" role="radio" aria-checked="false" data-act="proppick" data-ma="' + esc(m.id) + '">' + appIc(m) + '<span class="pon"><b>' + esc(m.name) + '</b><span class="small muted">' + (rwReward(m) ? 'Guadagna +' + rwReward(m) + ' 🌙' : 'Nessun budget attivo') + '</span></span><i class="prd" aria-hidden="true"></i></button>').join('')
    + '<button type="button" class="btn primary" disabled data-act="propose" data-id="' + esc(oid) + '" data-oa="' + esc(oa) + '" data-ma="">Proponi scambio</button><button type="button" class="btn ghost" data-act="aboutClose">Annulla</button>');
}
/* Chi aiuta di più: chi ha più scambi aperti e già avviati, nel mese in corso. Si ricalcola a ogni apertura, quindi si aggiorna di giorno in giorno. */
/* Per la fila uso l'app che sta facendo i test (non quella già in vetrina): prima con icona, poi qualunque, poi una pubblicata. */
function topApp(uid) {
  const l = appsOf(uid), t = l.filter(a => !isPubApp(uid, a));
  return t.find(a => a.icon) || t[0] || l.find(a => a.icon) || l[0];
}
function topHelpers() {
  const t0 = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(), c = new Map();
  /* Scambi aperti con il test già avviato (campo pubblico `testing`, aggiornato ogni volta che l'utente apre l'app). Conta solo chi ha usato l'app nel mese in corso. */
  S.users.forEach((u, id) => {
    if (!u || !u.nick) return;
    const n = id === me ? Math.min(100, myTesting()) : Math.min(100, Math.max(0, Math.floor(+u.testing || 0)));
    if (n > 0 && (id === me || ((u.seen && u.seen.at) || 0) >= t0)) c.set(id, n);
  });
  const l = [...c].sort((a, b) => b[1] - a[1] || String(nameOf(a[0])).localeCompare(String(nameOf(b[0])))).slice(0, 10);
  if (!l.length) return '';
  const mese = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'][new Date().getMonth()];
  return '<section class="tophd card"><div class="row between"><h3>🏆 Chi aiuta di più</h3><span class="topmo">' + mese + '</span></div><div class="topstrip">'
    + l.map(([u, n], i) => '<button type="button" class="topdv" data-act="user" data-id="' + esc(u) + '"><span class="topic">' + appIc(topApp(u) || { name: nameOf(u) }, '') + (i < 3 ? '<span class="topmed" aria-hidden="true">' + ['🥇', '🥈', '🥉'][i] + '</span>' : '') + '</span><span class="topn">' + esc(shortN(nameOf(u).length < 3 ? 'Dev ' + nameOf(u) : nameOf(u))) + '</span><span class="small muted">' + n + (n === 1 ? ' scambio' : ' scambi') + '</span></button>').join('') + '</div></section>';
}
/* Invito discreto verso Recensioni (In evidenza / Voti): si può nascondere, la scelta resta sul telefono. */
const invHidden = () => { try { return localStorage.getItem('ib_inv') === '1'; } catch (e) { return false; } };
const invBox = () => invHidden() ? '' : '<div class="invb"><div class="invg"><button type="button" class="invc" data-act="invgo" data-f="rec"><span class="invt" aria-hidden="true">🚀</span><b>In evidenza</b><span>Promuovi la tua app</span></button>'
  + '<button type="button" class="invc" data-act="invgo" data-f="rw"><span class="invt" aria-hidden="true">⭐</span><b>Vota e guadagna</b><span>Lune per ogni voto</span></button></div>'
  + '<div class="invx"><button type="button" class="btn ghost sm" data-act="invhide">Nascondi</button></div></div>';
const exploreView = () => statsBanner() + ownRw() + xtabs() + '<div class="grid2">' + countryFilter() + '</div>' + invBox() + topHelpers() + '<div id="list" class="stack">' + exploreItems() + '</div>' + inviteBox(true);

/* Archivio personale: scambi completati nascosti dall'elenco (salvati nel tuo profilo, l'altro non se ne accorge). */
const archSet = () => new Set(((S.users.get(me) || {}).arch) || []);
/* Preparazione del test (prima che parta): cosa tocca a me e se il mio test è bloccato. Si ricava dai dati dello scambio, senza leggere le email. */
/* Rinnovo: uno scambio concluso si può ripetere per altri 14 giorni con le stesse app (Google a volte chiede un secondo giro di test). */
function renewOk(s) {
  if (!s || s.status !== 'active') return false;
  const o = s.a === me ? s.b : s.a, mA = aidOf(s, me), oA = aidOf(s, o);
  const e1 = elapsed(s, me), e2 = elapsed(s, o); /* basta che i 14 giorni siano completati per entrambi: il feedback si può dare anche dopo */
  if (e1 === null || e2 === null || e1 < TEST_DAYS || e2 < TEST_DAYS) return false;
  if (!appOf(me, mA) || !appOf(o, oA)) return false;
  return !mine().some(x => x.status !== 'declined' && x.id !== s.id && (x.prev === s.id || (members(x).indexOf(o) > -1 && aidOf(x, me) === mA && aidOf(x, o) === oA && !isDone(x))));
}
const renewBtn = (s, cls) => renewOk(s) ? '<button type="button" class="btn ' + (cls || 'primary') + '" data-act="renewOpen" data-id="' + esc(s.id) + '">🔁 Rinnova per altri 14 giorni</button>' : '';
function openRenew(id) {
  const s = S.swaps.get(id) && Object.assign({ id }, S.swaps.get(id)); if (!s || !renewOk(s)) return;
  const o = s.a === me ? s.b : s.a;
  openModal('Rinnovare il test?', '<p>Mandi a ' + esc(nameOf(o)) + ' una richiesta per altri 14 giorni, con le stesse due app.</p><ul class="guide"><li>Email e aggiunta ai tester sono già a posto: non si ripetono.</li><li>Quando avvii serve un nuovo screenshot di installazione.</li><li>Lune e feedback come in un nuovo scambio.</li></ul><p class="small muted">Se ' + esc(nameOf(o)) + ' rifiuta, non cambia nulla.</p>'
    + '<div class="row"><button type="button" class="btn ghost" data-act="aboutClose">Annulla</button><button type="button" class="btn primary" data-act="renewGo" data-id="' + esc(id) + '">Invia la richiesta</button></div>');
}
async function renewGo(id) {
  const s = S.swaps.get(id) && Object.assign({ id }, S.swaps.get(id)); if (!s || !renewOk(s) || busy) return;
  const o = s.a === me ? s.b : s.a, mA = aidOf(s, me), oA = aidOf(s, o), mineA = appOf(me, mA), them = appOf(o, oA);
  if (!compat(me, mA, o, oA)) { toast('Scambio non compatibile con i paesi richiesti.'); return; }
  const ac = accessDoc(mA); if (ac.err) { toast(ac.err); return; }
  if (!rwCanPromise(mA)) { toast('Non hai abbastanza Lune libere per la ricompensa della tua app. Abbassala da Gestione Budget.'); return; }
  busy = true;
  try {
    const apps = {}; apps[me] = { name: mineA.name }; apps[o] = { name: them.name };
    const appIds = {}; appIds[me] = mA; appIds[o] = oA;
    const rw = {}; if (rwReward(mineA)) rw[me] = rwReward(mineA); if (rwReward(them)) rw[o] = rwReward(them);
    const sdoc = { a: me, b: o, members: [me, o], apps, appIds, status: 'proposed', createdAt: Date.now(), start: {}, fb: {}, prev: id };
    if (Object.keys(rw).length) sdoc.rw = rw;
    const ref = await addDoc(collection(db, 'swaps'), sdoc);
    await setDoc(doc(db, 'swaps', ref.id, 'links', me), ac.doc);
    closeAbout(); toast('Richiesta di rinnovo inviata'); S.tab = 'swaps'; S.route = { t: 'swap', id: ref.id };
  } catch (e) { toastErr(e); } finally { busy = false; render(true); }
}
function prepState(s) {
  if (s.prev || s.status !== 'active' || isDone(s) || elapsed(s, me) !== null) return null;
  const o = s.a === me ? s.b : s.a, oA = appOf(o, aidOf(s, o)) || {}, mA = appOf(me, aidOf(s, me)) || {};
  const oL = isLite(oA), mL = isLite(mA), oG = !oL && oA.acc === 'group', mG = !mL && mA.acc === 'group';
  const mail = k => !!(s.mail && s.mail[k]), rd = k => !!(s.ready && s.ready[k]), jn = !!(s.joined && s.joined[me]);
  const needMail = (!oG && !oL) || (!mG && !mL);
  let task = '';
  if (oG && !jn) task = 'group';
  else if (needMail && !mail(me) && !rd(o)) task = 'mail';
  else if (!mL && !mG && !rd(me) && ((mail(me) && mail(o)) || rd(o))) task = 'ready';
  return { o, task, blocked: !(oL || (oG ? jn : rd(o))) };
}
function prepLine(p) {
  const n = esc(nameOf(p.o));
  if (p.task === 'mail') return '<div class="state or">✉️ Tocca a te: condividi la tua email</div>';
  if (p.task === 'ready') return '<div class="state or">✅ Tocca a te: conferma di aver aggiunto ' + n + ' ai tester</div>';
  if (p.task === 'group') return '<div class="state or">👥 Tocca a te: entra nel gruppo Google di ' + n + '</div>';
  return p.blocked ? '<div class="state wait">⏳ In attesa di ' + n + '</div>' : '';
}
function swapCard(s, arch) {
  const o = s.a === me ? s.b : s.a; const el = elapsed(s, me);
  const oa = (s.apps && s.apps[o] && s.apps[o].name) || 'la sua app', ma = (s.apps && s.apps[me] && s.apps[me].name) || 'la tua app';
  let h = '<article class="card"><div class="row between"><button class="who" data-act="swap" data-id="' + esc(s.id) + '">' + av(o) + '<span class="n">' + esc(nameOf(o)) + '</span>' + (unreadInfo(s).n ? '<span class="dot" role="status" aria-label="' + unreadInfo(s).n + ' novità">' + (unreadInfo(s).n > 9 ? '9+' : unreadInfo(s).n) + '</span>' : '') + '</button>' + statusPill(s) + '</div>'
    + '<div class="pair"><div class="side"><span class="sdk">TU TESTI</span><div class="sdn"><b>' + esc(oa) + '</b>' + xtagS(aidOf(s, o)) + '</div></div>'
    + '<div class="side"><span class="sdk">LUI TESTA</span><div class="sdn"><b>' + esc(ma) + '</b>' + xtagS(aidOf(s, me)) + '</div></div></div>'
    + (unreadOf(s).length ? '<div class="row">' + unreadOf(s).map(l => '<span class="pill warn">' + l + '</span>').join('') + '</div>' : '');
  const pr = prepState(s), pl = fbLine(s) || (pr ? prepLine(pr) : '');
  if (s.status === 'active' && !isDone(s)) h += '<div class="trk">' + tracker(el) + '<div class="trkf"><span class="trkd">' + esc(dayLabel(el)) + '</span><span class="trkl"><span class="lg on"></span><span>Trascorso</span><span class="lg now"></span><span>Oggi</span><span class="lg"></span><span>Da fare</span></span></div></div>' + (pl || '') + (testedToday(s) ? '<div><span class="pill ok">✅ Testato oggi</span></div>' : '');
  if (s.status === 'proposed' && s.b === me) h += '<div class="row"><button class="btn primary" data-act="accept" data-id="' + esc(s.id) + '">Accetta</button><button class="btn ghost" data-act="decline" data-id="' + esc(s.id) + '">Rifiuta</button></div>';
  else h += '<div class="row">' + (pr && pr.task === 'mail' ? '<button class="btn or" data-act="shareEmail" data-id="' + esc(s.id) + '">✉️ Condividi email</button>' : '') + '<button class="btn" data-act="swap" data-id="' + esc(s.id) + '">Apri</button>'
    + (renewOk(s) ? renewBtn(s, 'primary') : '')
    + (isDone(s) ? '<button class="btn ghost" data-act="' + (arch ? 'unarchive' : 'archive') + '" data-id="' + esc(s.id) + '">' + (arch ? 'Ripristina' : 'Archivia') + '</button>' : '') + '</div>';
  return h + '</article>';
}
function swapsView() {
  const ar = archSet(), base = mine().filter(s => s.status !== 'declined');
  const mineName = s => (s.apps && s.apps[me] && s.apps[me].name) || '';
  const names = [...new Set(base.map(mineName).filter(Boolean))];
  if (S.swapApp && names.indexOf(S.swapApp) < 0) S.swapApp = '';
  const every = S.swapApp ? base.filter(s => mineName(s) === S.swapApp) : base, all = every.filter(s => !ar.has(s.id)), arch = every.filter(s => ar.has(s.id) && isDone(s));
  const cntOf = n => base.filter(s => !n || mineName(s) === n).length;
  const filt = names.length > 1 ? '<div class="dd' + (S.swapMenu ? ' open' : '') + '"><button type="button" class="ddb" data-act="swapmenu" aria-haspopup="listbox" aria-expanded="' + !!S.swapMenu + '"><span class="ddt"><span class="lab">Filtra per app</span><span class="val">' + (S.swapApp ? esc(S.swapApp) : 'Tutte le mie app') + '</span></span><span class="cnt">' + cntOf(S.swapApp) + '</span><svg class="chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8l5 5 5-5"/></svg></button>'
    + (S.swapMenu ? '<div class="menu" role="listbox" aria-label="Filtra per app">' + [''].concat(names).map((n, i) => (i === 1 ? '<div class="sep" role="separator"></div>' : '') + '<button type="button" class="opt" role="option" aria-selected="' + (S.swapApp === n) + '" data-act="swapapp" data-n="' + esc(n) + '"><span class="t">' + (n ? esc(n) : 'Tutte le mie app') + '</span><span class="cnt">' + cntOf(n) + '</span></button>').join('') + '</div>' : '') + '</div>' : '';
  if (!every.length) return '<div class="empty"><h3>Nessuno scambio</h3><p class="muted">Scegli un\'app in Esplora e proponi uno scambio: tu testi la sua, lui testa la tua.</p><div><button class="btn primary" data-act="tab" data-tab="explore">Vai a Esplora</button></div></div>';
  const sec = (t, l) => l.length ? '<section class="stack"><h2>' + t + '</h2>' + l.map(x => swapCard(x)).join('') + '</section>' : '';
  /* In corso: filtro per il test di oggi (registrato con «Apri applicazione»). Si azzera da solo a ogni nuova giornata. */
  const prog = all.filter(s => s.status === 'active' && !isDone(s));
  if (S.swapTf === undefined) S.swapTf = getTf();
  const isBlk = s => { const p = prepState(s); return !!(p && p.blocked); }, nPrep = prog.filter(isBlk).length, ready = prog.filter(s => !isBlk(s));
  const tf = S.swapTf === 'todo' || S.swapTf === 'done' || (S.swapTf === 'prep' && nPrep) ? S.swapTf : '';
  const nDone = ready.filter(testedToday).length, shown = tf === 'prep' ? prog.filter(isBlk) : tf === 'todo' ? ready.filter(s => !testedToday(s)) : tf === 'done' ? ready.filter(testedToday) : prog;
  const tfBar = prog.length ? '<div class="seg" role="tablist" aria-label="Filtra per test di oggi">' + [['', 'Tutti', prog.length]].concat(nPrep ? [['prep', 'Da preparare', nPrep]] : [], [['todo', 'Da testare', ready.length - nDone], ['done', 'Testati', nDone]]).map(x => '<button type="button" role="tab" aria-selected="' + (tf === x[0]) + '" class="' + (tf === x[0] ? 'on' : '') + (x[2] ? '' : ' zero') + '" data-act="swaptf" data-v="' + x[0] + '">' + x[1] + ' <span class="cnt">' + x[2] + '</span></button>').join('') + '</div>' : '';
  const inCorso = prog.length ? '<section class="stack"><h2>In corso</h2>' + tfBar + (shown.length ? shown.map(x => swapCard(x)).join('') : '<p class="muted">' + (tf === 'todo' ? 'Hai testato tutto per oggi.' : 'Nessun test registrato oggi.') + '</p>') + '</section>' : '';
  /* Filtro per sezione: In corso / Richieste ricevute / Richieste inviate / Completati. */
  const recv = all.filter(s => s.status === 'proposed' && s.b === me), sent = all.filter(s => s.status === 'proposed' && s.a === me), ended = all.filter(isDone);
  const SECS = [['run', 'In corso', prog.length], ['recv', 'Richieste ricevute', recv.length], ['sent', 'Richieste inviate', sent.length], ['end', 'Completati', ended.length + arch.length]];
  if (!SECS.some(x => x[0] === S.swapSec)) S.swapSec = 'run';
  const secBar = '<div class="secgrid" role="tablist" aria-label="Sezione">' + SECS.map(x => '<button type="button" role="tab" aria-selected="' + (S.swapSec === x[0]) + '" class="' + (S.swapSec === x[0] ? 'on' : '') + (x[0] === 'recv' && x[2] ? ' hot' : '') + (x[2] ? '' : ' zero') + '" data-act="swapsec" data-v="' + x[0] + '"><span>' + x[1] + '</span><span class="cnt">' + x[2] + '</span></button>').join('') + '</div>';
  const none = '<p class="muted">Nessuno scambio in questa sezione.</p>';
  let body;
  if (S.swapSec === 'run') body = inCorso || none;
  else if (S.swapSec === 'recv') body = recv.length ? '<section class="stack">' + recv.map(x => swapCard(x)).join('') + '</section>' : none;
  else if (S.swapSec === 'sent') body = sent.length ? '<section class="stack">' + sent.map(x => swapCard(x)).join('') + '</section>' : none;
  else body = (ended.length ? '<section class="stack">' + ended.map(x => swapCard(x)).join('') + '</section>' : (arch.length ? '' : none))
    + (arch.length ? '<section class="stack"><div><button class="btn ghost" data-act="toggleArch">' + (S.showArch ? 'Nascondi archiviati' : 'Archiviati (' + arch.length + ')') + '</button></div>'
      + (S.showArch ? arch.map(x => swapCard(x, true)).join('') : '') + '</section>' : '');
  return filt + secBar + body;
}

function fbList(uid) {
  const a = []; S.fb.forEach(f => { if (f.to === uid && fbPub(f)) a.push(f); }); a.sort((x, y) => (y.at || 0) - (x.at || 0));
  if (!a.length) return '<p class="muted small">Nessun feedback ricevuto.</p>';
  return a.map(f => '<div class="fbitem"><div class="row between"><b>' + esc(nameOf(f.from)) + '</b><span class="small muted mono">' + fmtD(f.at || Date.now()) + '</span></div><span class="st ' + rcls(f.stars) + '" aria-label="' + f.stars + ' stelle su 5">' + stars(f.stars) + '</span>' + (f.text ? '<p class="desc">' + esc(f.text) + '</p>' : '') + '</div>').join('');
}
/* Feedback ricevuti: riga compatta con titolo, ★ media · conteggio e freccia; l'elenco si apre e si chiude. */
function fbBlock(uid) {
  const a = []; S.fb.forEach(f => { if (f.to === uid && fbPub(f)) a.push(f); });
  if (!a.length) return '<section class="card"><h3>Feedback ricevuti</h3>' + fbList(uid) + '</section>';
  const avg = a.reduce((s, f) => s + (+f.stars || 0), 0) / a.length, open = !!S.fbOpen;
  return '<section class="card fbblock"><button type="button" class="fbhd" data-act="fbToggle" aria-expanded="' + open + '" aria-controls="fbls"><span class="fbt">Feedback ricevuti</span><span class="fbbadge"><span class="fbs" aria-hidden="true">★</span> ' + avg.toFixed(1) + ' · ' + a.length + '</span><span class="fbarr" aria-hidden="true">▾</span></button>'
    + '<div id="fbls"' + (open ? '' : ' hidden') + '>' + fbList(uid) + '</div></section>';
}
function statBlock(uid, a, multi) {
  const st = stats(uid, a);
  /* Tester esterni dichiarati: contano come completati quando sono passati 14 giorni dalla data di inizio, prima sono "in corso". */
  const ex = a && a.ext && a.ext.n > 0 && a.ext.start ? Math.min(50, Math.floor(a.ext.n)) : 0, exDone = ex && Date.now() - a.ext.start >= 14 * DAY ? ex : 0;
  /* In corso: tester degli scambi che hanno avviato il test sulla mia app e non hanno ancora lasciato il feedback. */
  let swRun = 0; if (a && uid === me) mine().forEach(sw => { if (sw.status !== 'active' || aidOf(sw, me) !== a.id) return; const o = sw.a === me ? sw.b : sw.a; if (ms(sw.start && sw.start[o]) && !(sw.fb && sw.fb[o])) swRun++; });
  const done = Math.min(12, st.done + exDone), run = Math.min(12 - done, ex - exDone + swRun), exDay = ex && !exDone ? Math.max(1, Math.floor((Date.now() - a.ext.start) / DAY) + 1) : 0;
  const exNote = ex ? '<p class="small muted">' + (exDone ? 'Inclusi ' + ex + ' tester esterni dichiarati da te.' : '🔄 ' + ex + ' tester esterni dichiarati in corso: giorno ' + Math.min(14, exDay) + ' di 14.') + '</p>' : '';
  const info = '<p class="small muted">Google Play chiede 12 tester per 14 giorni consecutivi. Conta ogni persona che ha testato la tua app per 14 giorni e ha lasciato il feedback.' + (run ? ' I tester in corso non contano finché non finiscono i 14 giorni e lasciano il feedback.' : '') + '</p>';
  const rt = '<div class="row between"><span class="small muted">Valutazione media</span>' + rate(st) + '</div>';
  const leg = run ? '<div class="stleg"><span><i class="d ok"></i><span>Completato</span></span><span><i class="d run"></i><span>In corso</span></span><span><i class="d no"></i><span>Mancante</span></span></div>' : '';
  if (multi === 'part') return { done, run, key: a ? a.id : 'main', name: a ? a.name : '', body: meter(done, run) + exNote + rt, run2: run };
  return '<div class="card"><div class="row between"><h3>Tester completati' + (multi && a ? ' · ' + esc(a.name) : '') + '</h3><span class="mono">' + done + '/12' + (run ? ' <small class="runcnt">+' + run + ' in corso</small>' : '') + '</span></div>' + meter(done, run) + leg + info + exNote + rt + '</div>';
}
/* Più app: una sola card con una riga espandibile per app e il testo esplicativo una volta sola. */
function statBlocks(uid, list) {
  if (list.length < 2) return list.length ? statBlock(uid, list[0], false) : statBlock(uid);
  const p = list.map(a => statBlock(uid, a, 'part')), tot = p.reduce((s, x) => s + x.done, 0), run = p.some(x => x.run);
  return '<div class="card"><div class="row between"><h3>Tester completati</h3><span class="mono muted">' + tot + ' / ' + (12 * p.length) + '</span></div>'
    + '<div class="stleg"><span><i class="d ok"></i><span>Completato</span></span><span><i class="d run"></i><span>In corso</span></span><span><i class="d no"></i><span>Mancante</span></span></div>'
    + p.map(x => { const o = !!(S.stOpen && S.stOpen[x.key]); return '<div class="stacc' + (o ? ' open' : '') + '"><button type="button" class="sth" data-act="stToggle" data-k="' + esc(x.key) + '" aria-expanded="' + o + '"><span class="stn">' + esc(x.name) + '</span>' + (x.run ? '<span class="runcnt">+' + x.run + ' in corso</span>' : '') + '<span class="mono">' + x.done + '/12</span><span class="fbarr" aria-hidden="true">▾</span></button><div class="stb"' + (o ? '' : ' hidden') + '>' + x.body + '</div></div>'; }).join('')
    + '<p class="small muted">Google Play chiede 12 tester per 14 giorni consecutivi. Conta ogni persona che ha testato la tua app per 14 giorni e ha lasciato il feedback.' + (run ? ' I tester in corso non contano finché non finiscono i 14 giorni e lasciano il feedback.' : '') + '</p></div>';
}
const keepNote = ap => ap && ap.pub && storeRe(ap).test(ap.store || '') ? '<p class="small"><b>✓ L\'app resta in vetrina Recensioni perché è già pubblicata.</b> La puoi togliere dal Profilo quando vuoi.</p>' : '';
/* Profilo: app pubblicate rimaste in vetrina dopo aver svuotato lo slot. */
function keptCard() {
  const l = keptOf(me); if (!l.length) return '';
  return '<section class="card"><h3>✅ <span>Le mie app in vetrina</span></h3><p class="small muted">Sono già pubblicate su Google Play e non occupano nessuno slot.</p>'
    + l.map(a => '<div class="box"><div class="aprow">' + appIc(a) + '<div style="min-width:0"><b>' + esc(a.name) + '</b><div class="small muted">' + esc(a.cat || 'Altro') + '</div></div></div><div class="row"><button type="button" class="btn ghost sm" data-act="unkeep" data-k="' + esc(me + '_' + a.id) + '">Togli dalla vetrina</button></div></div>').join('') + '</section>';
}
function appFields(k, ap, title, bonus) {
  const n = openCount(k), lock = n > 0 && !!ap.name, dis = lock ? ' disabled' : '';
  const wopts = '<option value="">Qualsiasi paese</option>' + COUNTRIES.map(c => '<option value="' + c + '"' + (ap.want === c ? ' selected' : '') + '>Solo ' + c + '</option>').join('');
  const opts = CATS.map(c => '<option value="' + c + '"' + ((ap.cat || 'Altro') === c ? ' selected' : '') + '>' + c + '</option>').join('');
  const note = lock ? '<div class="banner">App bloccata: hai ' + n + (n === 1 ? ' scambio aperto' : ' scambi aperti') + '. Puoi cambiarla quando tutti gli scambi di questa app sono completati, rifiutati o chiusi. Li trovi in <b>Scambi</b>.' + (k === 'main' && bonus < MAX_EXTRA ? ' Vuoi far testare un\'altra app subito? Usa le Lune qui sopra.' : '') + '</div>'
    : (k !== 'main' && !ap.name ? '<p class="small muted">Spazio sbloccato. Lascialo vuoto se non ti serve.</p>' : '');
  const lk = linkFor(k);
  let conclude = '';
  if (k !== 'main' && ap.name && !lock) {
    conclude = S.confirmK === k
      ? '<div class="box"><p class="small"><b>Concludere questa app?</b> Viene tolta dal profilo e lo slot si azzera. Per usarlo di nuovo serviranno altre Lune. Gli scambi già completati restano.</p>' + keepNote(ap) + '<div class="row"><button type="button" class="btn primary sm" data-act="concludeApp" data-k="' + k + '">Sì, concludi</button><button type="button" class="btn ghost sm" data-act="noConclude">Annulla</button></div></div>'
      : '<div><button type="button" class="btn ghost sm" data-act="askConclude" data-k="' + k + '">Concludi app e libera lo slot</button></div>';
  }
  const free = !lock && !!ap.name;
  const pill = k === 'main' ? (lock ? '<span class="pill warn">Bloccata</span>' : '<span class="pill ok">Principale</span>' + (free ? ' <span class="pill build">Slot libero</span>' : ''))
    : (lock ? '<span class="pill warn">Bloccata</span>' : ap.name ? '<span class="pill build">Slot libero</span>' : '<span class="pill ok">Sbloccato · libero</span>');
  /* Slot libero (nessuno scambio aperto): si può svuotare per riusarlo con un'altra app; senza nome non compare più nei contatori. */
  const clr = !free ? '' : S.confirmC === k
    ? '<div class="box"><p class="small"><b>Svuotare questo slot?</b> Nome, link, descrizione e tester esterni dell\'app vengono cancellati e l\'app non compare più nei contatori. Lo slot resta tuo. Gli scambi già completati e i feedback restano.</p>' + keepNote(ap) + '<div class="row"><button type="button" class="btn primary sm" data-act="clearApp" data-k="' + k + '">Sì, svuota</button><button type="button" class="btn ghost sm" data-act="noClear">Annulla</button></div></div>'
    : '<div><button type="button" class="btn ghost sm" data-act="askClear" data-k="' + k + '">Svuota i campi dello slot</button></div>';
  const rwb = ap.name ? '<div class="rwrow"><span class="small">🌙 <span>Ricompensa per tester:</span> <b>' + (rwReward(ap) ? rwReward(ap) + ' 🌙' : '—') + '</b></span><button type="button" class="btn ghost sm" data-act="budget" data-a="' + k + '"><span>Gestione Budget</span></button></div>' : '';
  const open = !!(S.sheet && S.sheet.k === k), st = open ? (S.sheet.step || 1) : 1, STT = ['App', 'Test e tester', 'Pubblicazione'];
  const stp = (n, body) => '<div data-st="' + n + '"' + (st === n ? '' : ' hidden') + '>' + body + '</div>';
  const go = (n, t, c) => '<button type="button" class="btn ' + c + '" data-act="sheetGo" data-k="' + k + '" data-s="' + n + '">' + t + '</button>';
  const bar = '<div class="steps" aria-hidden="true">' + [1, 2, 3].map(n => '<i' + (n <= st ? ' class="on"' : '') + '></i>').join('') + '</div>';
  const pf = isWeb(ap) ? 'web' : isIos(ap) ? 'ios' : 'and', ios = pf === 'ios', pd = lock ? ' disabled aria-disabled="true"' : '';
  const plat = '<div><span class="lab-t">Piattaforma</span><input type="hidden" id="f-plat-' + k + '" value="' + (pf === 'and' ? '' : pf) + '"><div class="plat">'
    + '<button type="button" class="plb" data-act="platSet" data-k="' + k + '" data-p="and" aria-pressed="' + (pf === 'and') + '"' + pd + '><span>🤖 Android</span><small>Google Play</small></button>'
    + '<button type="button" class="plb" data-act="platSet" data-k="' + k + '" data-p="ios" aria-pressed="' + ios + '"' + pd + '><span>🍎 iOS</span><small>TestFlight</small></button>'
    + '<button type="button" class="plb" data-act="platSet" data-k="' + k + '" data-p="web" aria-pressed="' + (pf === 'web') + '"' + pd + '><span>🌐 Web</span><small>Sito / PWA</small></button></div></div>';
  const dpl = (p, body) => '<div data-pl="' + p + '"' + (p.split(' ').includes(pf) ? '' : ' hidden') + '>' + body + '</div>';
  const sName = '' + plat + '<label for="f-app-' + k + '">Nome dell\'app<input id="f-app-' + k + '" maxlength="50"' + dis + ' value="' + esc(ap.name || '') + '"><span class="field-note" id="c-f-app-' + k + '">' + (ap.name || '').length + '/50</span></label>';
  const sIco = '' + '<div class="lab-ic"><span class="lab-t">Icona dell\'app</span><div class="icrow">' + icoPv(k, ap) + '<div class="icbtns"><label class="btn ghost sm" for="f-ico-' + k + '">Scegli immagine</label><button type="button" class="btn ghost sm" id="ico-rm-' + k + '" data-act="icoRm" data-k="' + k + '"' + (icoVal(k, ap) ? '' : ' hidden') + '>Rimuovi</button></div></div><input type="file" id="f-ico-' + k + '" class="ico-in" accept="image/png,image/jpeg,image/webp"><span class="field-note" id="ico-n-' + k + '">PNG, JPG o WebP. Meglio un quadrato, come l\'icona che hai su Play Store. Viene ridotta e compressa sul tuo telefono.</span></div>';
  const sCat = '' + '<label for="f-cat-' + k + '">Categoria<select id="f-cat-' + k + '"' + dis + '>' + opts + '</select></label>';
  const sLink = '' + '<label for="f-link-' + k + '"><span data-pl="and"' + (pf === 'and' ? '' : ' hidden') + '>Link di adesione al test</span><span data-pl="ios"' + (ios ? '' : ' hidden') + '>Link pubblico TestFlight</span><span data-pl="web"' + (pf === 'web' ? '' : ' hidden') + '>Link pubblico del sito</span><span class="req" id="f-reqlk-' + k + '" aria-hidden="true"> *</span><input id="f-link-' + k + '" type="url" inputmode="url"' + dis + ' value="' + esc(lk) + '" placeholder="' + (ios ? 'https://testflight.apple.com/join/...' : pf === 'web' ? 'https://www.tuosito.it' : 'https://play.google.com/apps/testing/...') + '"><span class="field-note">Resta privato: lo vede solo chi accetta uno scambio con te.</span></label>'
    + dpl('ios', '<div class="banner">Con TestFlight non servono email né gruppi: il tester apre il tuo link, installa TestFlight e prova la tua app. Le build di TestFlight durano 90 giorni.</div>')
    + dpl('web', '<div class="banner">Per siti, web app e PWA non servono email né gruppi: il tester apre il tuo link nel browser e prova l\'app. Se serve un login, descrivilo in «Cosa deve provare il tester» (account demo o registrazione libera).</div>');
  const sAcc = '' + '<label for="f-acc-' + k + '">Come accederanno i tester alla tua app?<select id="f-acc-' + k + '"' + dis + '><option value="">Lista email</option><option value="group"' + (ap.acc === 'group' ? ' selected' : '') + '>Gruppo Google</option></select><span class="field-note">Lista email: aggiungi le email dei tester in Play Console. Gruppo Google: colleghi il gruppo una volta sola e i tester entrano da soli.</span></label>';
  const sGrp = '' + '<div id="f-grpw-' + k + '"' + (ap.acc === 'group' ? '' : ' hidden') + '><div class="banner">Con il Gruppo Google servono <b>entrambi i link</b>: il link di adesione al test (per installare l\'app) e il link del gruppo (per entrare tra i tester). Se ne manca uno, il tester non può completare l\'adesione.</div><label for="f-grp-' + k + '">Link del gruppo Google<span class="req" aria-hidden="true"> *</span><input id="f-grp-' + k + '" type="url" inputmode="url" maxlength="300"' + dis + ' value="' + esc(groupFor(k)) + '" placeholder="https://groups.google.com/g/..."><span class="field-note">Resta privato: lo vede solo chi accetta uno scambio con te. Se il gruppo richiede approvazione, accetta le richieste da Google Gruppi.</span></label></div>';
  const sWant = '' + '<label for="f-want-' + k + '">Tester che ti servono<select id="f-want-' + k + '">' + wopts + '</select><span class="field-note">Vedrai e potrai scambiare solo con chi è di quel paese e accetta il tuo.</span></label>';
  const sDesc = '' + '<label for="f-desc-' + k + '">Cosa deve provare il tester<textarea id="f-desc-' + k + '" maxlength="500"' + dis + ' placeholder="Cosa fa l\'app e cosa vorresti che controllasse">' + esc(ap.desc || '') + '</textarea><span class="field-note" id="c-f-desc-' + k + '">' + (ap.desc || '').length + '/500</span></label>';
  const ttl = ap.name ? 'Modifica app' : 'Aggiungi un\'app';
  const hd = '<div class="row between"><div><h3>' + ttl + '</h3><span class="small muted sub">Passo ' + st + ' di 3 · ' + STT[st - 1] + '</span></div><button type="button" class="btn ghost sm" data-act="sheetClose" aria-label="Chiudi">✕</button></div>' + bar
    + '<div class="row small muted"><span>' + title + '</span>' + pill + '</div>' + note;
  const s1 = stp(1, sName + sIco + sCat + sWant + sDesc + '<div class="row">' + go(2, 'Avanti', 'primary') + '<button type="button" class="btn ghost" data-act="sheetClose">Annulla</button></div>');
  const s2 = stp(2, sLink + dpl('and', sAcc + sGrp + extBox(k, ap)) + '<div class="row">' + go(3, 'Avanti', 'primary') + go(1, 'Indietro', 'ghost') + '</div>');
  const s3 = stp(3, dpl('and ios web', pubBox(k, ap)) +'<p class="sheeterr" role="alert" hidden><b></b><span class="small sherr-h" hidden>Si trova nella sezione «Il tuo profilo», sopra «Le mie app»: chiudi questa finestra e compilalo.</span></p><div class="row"><button type="submit" class="btn primary">Salva app</button>' + go(2, 'Indietro', 'ghost') + '</div>' + clr + conclude);
  return '<div class="asbg"' + (open ? '' : ' hidden') + ' data-k="' + k + '"><div class="slot assheet' + (k === 'main' ? ' main' : '') + '" role="dialog" aria-label="' + ttl + '">' + hd + s1 + s2 + s3 + '</div></div>';
}
/* Caselle degli slot: Principale + 3 extra (in uso / liberi / da sbloccare con le Lune). */
function slotGrid(u, ap, unl, canUnlock) {
  const E = extraCount(u), fr = Math.max(0, unl - E), lk = MAX_EXTRA - unl;
  let h = '<div class="slots" role="list" aria-label="I tuoi slot"><div class="sl ' + (ap.name ? 'use' : 'free') + '" role="listitem"><span class="i" aria-hidden="true">📱</span><b>Principale</b><span>' + (ap.name ? 'in uso' : 'libero') + '</span></div>';
  for (let i = 1; i <= MAX_EXTRA; i++) {
    if (i <= E) h += '<div class="sl use" role="listitem"><span class="i" aria-hidden="true">🧩</span><b>Extra ' + i + '</b><span>in uso</span></div>';
    else if (i <= unl) h += '<div class="sl free" role="listitem"><span class="i" aria-hidden="true">➕</span><b>Extra ' + i + '</b><span>libero</span></div>';
    else h += canUnlock ? '<button type="button" class="sl lock" role="listitem" data-act="slotOpen"><span class="i" aria-hidden="true">🔒</span><b>Extra ' + i + '</b><span>' + MOON_COST + ' 🌙</span></button>'
      : '<div class="sl lock" role="listitem"><span class="i" aria-hidden="true">🔒</span><b>Extra ' + i + '</b><span>' + MOON_COST + ' 🌙</span></div>';
  }
  const inUse = (ap.name ? 1 : 0) + E, fre = 1 + unl - inUse;
  return h + '</div><p class="small muted slnote"><b>' + inUse + ' in uso</b>' + (fre ? ' · ' + fre + ' liber' + (fre === 1 ? 'o' : 'i') : '') + (lk ? ' · ' + lk + ' da sbloccare' : ' · tutti gli slot sono sbloccati') + '</p>';
}
/* Riga dell'elenco "Le mie app" nel Profilo. */
function appRow(k, ap, bonus) {
  const n = openCount(k), lock = n > 0;
  const rwb = '<div class="rwrow"><span class="small">🌙 <span>Ricompensa per tester:</span> <b>' + (rwReward(ap) ? rwReward(ap) + ' 🌙' : '—') + '</b></span><button type="button" class="btn ghost sm" data-act="budget" data-a="' + k + '"><span>Gestione Budget</span></button></div>';
  return '<div class="box approw"><div class="aprow">' + appIc(ap) + '<div style="min-width:0"><b>' + esc(ap.name) + '</b><div class="small muted">' + esc(ap.cat || 'Altro') + (k === 'main' ? ' · Principale' : '') + '</div><div class="row"><span class="pill ok">' + (isWeb(ap) ? '🌐 Web' : isIos(ap) ? '🍎 iOS' : '🤖 Android') + '</span>' + (lock ? '<span class="pill warn">Bloccata · ' + n + (n === 1 ? ' scambio' : ' scambi') + '</span>' : '') + (ap.pub ? '<span class="pill build">✅ In vetrina</span>' : '') + '</div></div></div>' + rwb
    + '<div class="row"><button type="button" class="btn ghost sm" data-act="sheetOpen" data-k="' + k + '">Modifica</button><button type="button" class="btn ghost sm" data-act="appDel" data-k="' + k + '">Elimina</button></div></div>';
}
const dateVal = t => { if (!t) return ''; const d = new Date(t), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const icoVal = (k, ap) => (S.ico && k in S.ico) ? S.ico[k] : ((ap && ap.icon) || '');
const icoPv = (k, ap) => '<span id="ico-pv-' + k + '">' + appIc(Object.assign({}, ap, { icon: icoVal(k, ap) }), 'lg') + '</span>';
/* Riduce l'immagine scelta a 96x96 e la comprime fino a stare sotto il limite. */
function icoPrepare(file) {
  return new Promise((res, rej) => {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) return rej(new Error('type'));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'), m = Math.min(img.width, img.height);
        x.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 96, 96); URL.revokeObjectURL(url);
        for (const q of [0.8, 0.65, 0.5, 0.35]) { let d = c.toDataURL('image/webp', q); if (d.indexOf('data:image/webp') !== 0) d = c.toDataURL('image/jpeg', q); if (d.length <= ICO_MAX && ICO_RE.test(d)) return res(d); }
        rej(new Error('size'));
      } catch (e) { rej(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('read')); };
    img.src = url;
  });
}
function extBox(k, ap) {
  const e = ap.ext || {};
  return '<div class="box"><b>Hai già un test attivo fuori da IronBlind?</b>'
    + '<div class="grid2"><label for="f-extn-' + k + '">Tester esterni<input id="f-extn-' + k + '" type="number" inputmode="numeric" min="0" max="50" value="' + (e.n > 0 ? e.n : '') + '" placeholder="0"></label>'
    + '<label for="f-exts-' + k + '">Data di inizio del test<input id="f-exts-' + k + '" type="date" max="' + dateVal(Date.now()) + '" value="' + dateVal(e.start) + '"></label></div>'
    + '<span class="field-note">Se hai già tester trovati altrove, l\'app compare nel Cantiere con il giorno di test. La data la trovi in Google Play Console. Resta un dato dichiarato da te.</span></div>';
}
function pubBox(k, ap) {
  const pfx = isWeb(ap) ? 'web' : isIos(ap) ? 'ios' : 'and', ios = pfx === 'ios', pl = (p, t) => '<span data-pl="' + p + '"' + (p === pfx ? '' : ' hidden') + '>' + t + '</span>';
  return '<div class="box"><p class="banner">🧪 <b>App ancora in test?</b> Lascia tutto com\'è e premi <b>Salva app</b>.</p><label class="check" for="f-pub-' + k + '"><input type="checkbox" id="f-pub-' + k + '" class="pubck"' + (ap.pub ? ' checked' : '') + '><span>' + pl('and', 'È già online su Google Play') + pl('ios', 'È già online su App Store') + pl('web', 'Il sito è già online') + '</span></label>'
    + '<div class="pubf" id="f-pubf-' + k + '"' + (ap.pub ? '' : ' hidden') + '><label for="f-store-' + k + '">' + pl('and', 'Link su Google Play') + pl('ios', 'Link su App Store') + pl('web', 'Link del sito') + '<span class="req" aria-hidden="true"> *</span><input id="f-store-' + k + '" type="url" inputmode="url" maxlength="300" value="' + esc(ap.store || '') + '" placeholder="' + (ios ? 'https://apps.apple.com/app/...' : pfx === 'web' ? 'https://www.tuosito.it' : 'https://play.google.com/store/apps/details?id=...') + '"><span class="field-note">' + pl('web', 'Compare nella vetrina «Pubblicate» di Esplora con il pulsante «Apri il sito». Spunta solo se il sito è già online e pubblico.') + pl('ios', 'Compare nella vetrina «Pubblicate» di Esplora. Spunta solo se l\'app ha superato il test chiuso: se non è ancora online verrà tolta dalla vetrina.') + pl('and', 'Compare nella vetrina «Pubblicate» di Esplora. Spunta solo se l\'app ha superato il test chiuso: se non è ancora online verrà tolta dalla vetrina.') + '</span></label>'
    + '<label for="f-pdesc-' + k + '">Descrizione per la vetrina<span class="req" aria-hidden="true"> *</span><textarea id="f-pdesc-' + k + '" maxlength="200" rows="3" placeholder="Es. Appunti con disegni a mano libera, senza pubblicità.">' + esc(ap.pdesc || '') + '</textarea><span class="field-note" id="c-f-pdesc-' + k + '">' + (ap.pdesc || '').length + '/200</span><span class="field-note">Racconta cosa fa l\'app a chi la scopre in Recensioni. Le istruzioni per i tester vanno nella descrizione del test, nel passo precedente.</span></label></div></div>';
}
function profileView(uid, edit) {
  const u = S.users.get(uid) || {}; const ap = u.app || {};
  if (!edit) {
    const list = appsOf(uid);
    return '<button class="btn ghost sm back" data-act="back">← Indietro</button>'
      + '<div class="card"><div class="row">' + av(uid) + '<div><h2>' + esc(nameOf(uid)) + '</h2><span class="chip">' + esc(u.country || 'Paese n.d.') + '</span></div></div>' + (u.bio ? '<p class="desc">' + esc(u.bio) + '</p>' : '') + '</div>'
      + list.map(a => '<div class="card"><span class="small muted mono">APP DA TESTARE</span><div class="aprow">' + appIc(a) + '<h3 class="appname">' + esc(a.name) + '</h3></div><div class="row"><span class="chip">' + esc(a.cat || 'Altro') + '</span><span class="chip">Cerca: ' + esc(a.want || 'tutti i paesi') + '</span></div>' + (a.desc ? '<p class="desc">' + esc(a.desc) + '</p>' : '') + '</div>').join('')
      + statBlocks(uid, list) + voteSummary(uid) + fbBlock(uid)
      + (isOwner() && uid !== me ? '<section class="card"><h3>Amministrazione</h3><p class="small muted">Per chi usa l\'app solo per portare gente fuori, senza testare.</p><div><button type="button" class="btn ghost sm" data-act="blkAsk" data-id="' + esc(uid) + '">🚫 Blocca ed elimina</button></div></section>' : '');
  }
  const copts = (u.country ? '' : '<option value="">Scegli il tuo paese</option>') + COUNTRIES.map(c => '<option value="' + c + '"' + (u.country === c ? ' selected' : '') + '>' + c + '</option>').join('');
  const bonus = creditsTotal(u); const shown = slotsShown(u);
  const mineList = appsOf(uid);
  const target = !ap.name ? 'main' : (shown.find(k => !hasExtra(u, k)) || '');
  const canUnlock = !target && !!S.users.get(me) && extraCount(u) < MAX_EXTRA;
  const unl = Math.min(MAX_EXTRA, Math.max(creditsTotal(u), extraCount(u)));
  return (!S.users.get(me) ? '<div class="banner">Completa il profilo e pubblica la tua app per poter proporre scambi.</div>' : '')
    + moonCard(u)
    + inviteBox(false)
    + '<form id="pf" class="pfform" autocomplete="off" novalidate><section class="card"><h2>Il tuo profilo</h2>'
    + '<label for="f-nick">Nome visibile<input id="f-nick" maxlength="30" value="' + esc(u.nick || '') + '" placeholder="Come ti chiamano gli altri"></label>'
    + '<label for="f-bio">Chi sei<textarea id="f-bio" maxlength="200" placeholder="Una riga su di te">' + esc(u.bio || '') + '</textarea><span class="field-note" id="c-f-bio">' + (u.bio || '').length + '/200</span></label>'
    + '<label for="f-email">Email dell\'account Google per i test<input id="f-email" type="email" inputmode="email" value="' + esc(S.priv.email || '') + '" placeholder="nome@gmail.com"><span class="field-note">Resta privata. Viene condivisa solo dentro uno scambio e solo se condividi anche tu.</span></label>'
    + '<label for="f-country">Il tuo paese<select id="f-country">' + copts + '</select><span class="field-note">Serve per far combaciare le richieste di tester. Lo scrivi tu, non viene verificato.</span></label>'
    + '<fieldset class="devs"><legend class="lab-t">Con che dispositivi puoi testare?</legend><label class="check" for="f-dev-and"><input type="checkbox" id="f-dev-and"' + (devsOf(u).includes('and') ? ' checked' : '') + '><span>🤖 Android</span></label><label class="check" for="f-dev-ios"><input type="checkbox" id="f-dev-ios"' + (devsOf(u).includes('ios') ? ' checked' : '') + '><span>🍎 iPhone / iPad</span></label><span class="field-note">Ti mostriamo solo le app che puoi provare davvero.</span></fieldset>'
    + '<div><button class="btn primary" type="submit">Salva profilo</button></div>'
    + '</section><section class="card appscard"><div class="band"><h2><span aria-hidden="true">📱</span><span>Le mie app</span></h2><span class="fbbadge" id="appcnt">' + ((ap.name ? 1 : 0) + extraCount(u)) + ' / ' + (1 + unl) + ' slot</span></div>' + slotGrid(u, ap, unl, canUnlock) + '<span class="small muted">Android</span>'
    + (ap.name ? appRow('main', ap, bonus) : '') + shown.filter(k => hasExtra(u, k)).map(k => appRow(k, u.extra[k], bonus)).join('')
    + (!ap.name && !shown.some(k => hasExtra(u, k)) ? '<p class="small muted">Non hai ancora aggiunto nessuna app.</p>' : '')
    + (target ? '<button type="button" class="btn primary" data-act="sheetOpen" data-k="' + target + '">+ Aggiungi app</button>'
      : (canUnlock ? '<button type="button" class="btn primary" data-act="slotOpen">+ Aggiungi app</button><p class="small muted">Hai usato lo slot gratuito. Sblocca uno slot con le Lune o subito per ' + SLOT_PRICE + '.</p>' + (S.slotReq ? '<p class="small"><b>Pagamento in verifica:</b> lo slot si sblocca appena confermato.</p>' : '')
        : '<button type="button" class="btn primary" disabled>+ Aggiungi app</button><p class="small muted">Hai raggiunto il limite di ' + (1 + MAX_EXTRA) + ' app. Libera uno slot per inserirne un\'altra.</p>'))
    + appFields('main', ap, '📱 La tua app', bonus)
    + shown.map((k, i) => appFields(k, (u.extra && u.extra[k]) || {}, '🧩 Slot App Extra #' + (i + 1), bonus)).join('')
    + '</section></form>'
    + keptCard()
    + statBlocks(uid, mineList) + voteSummary(uid) + fbBlock(uid);
}

/* ---------- Chi siamo & guida ---------- */
/* Vero se l'app è aperta come PWA installata (schermata Home) o come app Android, falso nel browser. */
function isInstalled() {
  try {
    const mm = q => !!(window.matchMedia && window.matchMedia(q).matches);
    return mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || mm('(display-mode: minimal-ui)')
      || navigator.standalone === true || (document.referrer || '').indexOf('android-app://') === 0;
  } catch (e) { return false; }
}
const ICON_INFO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>';
/* ---------- Lingua e traguardi con il robottino ---------- */
const langKey = 'ironblind-lang';
function langPref() { try { const v = localStorage.getItem(langKey); return v === 'it' || v === 'en' ? v : 'auto'; } catch (e) { return 'auto'; } }
function lang() {
  const p = langPref(); if (p !== 'auto') return p;
  const n = (navigator.languages && navigator.languages[0]) || navigator.language || 'it';
  return /^it(\b|-|_)/i.test(n) ? 'it' : 'en';
}
setLangGetter(lang);
startI18n();
/* ---------- Aspetto: Dispositivo / Chiaro / Scuro (si ricorda su questo telefono) ---------- */
const themeKey = 'ironblind-theme', THEME_NAME = { auto: 'Dispositivo', light: 'Chiaro', dark: 'Scuro' };
function themePref() { try { const v = localStorage.getItem(themeKey); return v === 'dark' || v === 'auto' ? v : 'light'; } catch (e) { return 'light'; } }
function applyTheme() { document.documentElement.setAttribute('data-theme', themePref()); }
applyTheme();
function themeBox() {
  return '<section class="card"><button type="button" class="menuitem" data-act="themeOpen" aria-haspopup="dialog"><span class="row"><span aria-hidden="true">🎨</span><span><b>Aspetto</b><br><span class="small muted">' + THEME_NAME[themePref()] + '</span></span></span><span aria-hidden="true">›</span></button></section>';
}
function themeOpen() {
  const p = themePref(), o = [['auto', '📱', 'Dispositivo', 'Segue il tema del telefono'], ['light', '☀️', 'Chiaro', 'Sempre chiaro'], ['dark', '🌙', 'Scuro', 'Sempre scuro']];
  openModal('Aspetto', '<div role="radiogroup" aria-label="Aspetto">' + o.map(x => '<button type="button" class="aspopt" role="radio" aria-checked="' + (x[0] === p) + '" data-act="themeSet" data-v="' + x[0] + '"><span class="asi" aria-hidden="true">' + x[1] + '</span><span class="ast"><b>' + x[2] + '</b><small>' + x[3] + '</small></span><span class="asc" aria-hidden="true">✓</span></button>').join('') + '</div>');
  const bg = $('#about'); if (bg) { bg.classList.add('sheetm'); applyDom(bg); }
}
function langBox() {
  const p = langPref(), cur = lang() === 'it' ? 'italiano' : 'English';
  return '<section class="card"><h3>🌍 Lingua / Language</h3><p class="small muted">La lingua dell\'app e dei messaggi segue quella del telefono: italiano se è in italiano, altrimenti inglese. Ora: ' + cur + '.</p>'
    + '<label for="langsel">Lingua<select id="langsel"><option value="auto"' + (p === 'auto' ? ' selected' : '') + '>Automatica (segue il telefono)</option><option value="it"' + (p === 'it' ? ' selected' : '') + '>Italiano</option><option value="en"' + (p === 'en' ? ' selected' : '') + '>English</option></select></label>'
    + '<div><button type="button" class="btn ghost sm" data-act="msPreview">Vedi un messaggio di esempio</button></div></section>';
}
/* Ogni traguardo: chi parla (bot = robottino, boy = ragazzo con la sciarpa), titolo e battute in italiano e inglese. */
const MS = {
  first_swap: { t: ['Primo scambio!', 'First swap!'], l: [['bot', 'Bip bip! Due sviluppatori, due app, zero scuse. Il tuo primo scambio è partito: ora tocca a voi tenere gli occhi aperti.', 'Beep boop! Two developers, two apps, zero excuses. Your first swap is on: now keep your eyes open.']] },
  day7: { t: ['Metà strada!', 'Halfway there!'], l: [['bot', 'Giorno 7 su 14. Il tuo tester è ancora vivo e l\'app pure. Per ora, direi che va alla grande.', 'Day 7 of 14. Your tester is still alive and so is your app. So far, so good.']] },
  day14: { t: ['14 giorni completati!', '14 days done!'], l: [['boy', 'Ce l\'hai fatta! Quattordici giorni e nessun bug ti ha fermato. Ora lascia il feedback: il tuo tester se lo merita.', 'You made it! Fourteen days and no bug could stop you. Now leave your feedback: your tester earned it.']] },
  firstfb: { t: ['Primo feedback ricevuto', 'First feedback received'], l: [['boy', 'Qualcuno ha dedicato 14 giorni alla tua app e te l\'ha anche scritto. Dai un\'occhiata al tuo profilo.', 'Someone spent 14 days on your app and wrote it down. Check out your profile.']] },
  moons20: { t: ['20 Lune!', '20 Moons!'], l: [['bot', 'Hai raccolto 20 Lune. Valgono uno slot extra gratis: la pazienza paga, anche quando non sembrava.', 'You collected 20 Moons. That is a free extra slot: patience pays, even when it did not look like it.']] },
  tester6: { t: ['Sei a metà!', 'You are halfway!'], l: [['boy', '6 tester su 12. Il traguardo si vede già da qui. Non fermarti ora!', '6 testers out of 12. The finish line is already in sight. Do not stop now!']] },
  tester12: { big: true, t: ['12 tester su 12!', '12 testers out of 12!'], l: [
    ['bot', 'Bip bip! 12 tester su 12. Quasi non ci credo.', 'Beep boop! 12 testers out of 12. I can hardly believe it.'],
    ['boy', 'Ce l\'abbiamo fatta! Adesso Google Play non ha più scuse.', 'We did it! Google Play has no more excuses.'],
    ['bot', 'Vai a richiedere l\'accesso alla produzione. Noi facciamo il tifo da qui. 🚀', 'Go request production access. We will cheer from here. 🚀']] }
};
MS.welcome = { big: true, t: ['Benvenuto a bordo!', 'Welcome aboard!'], l: [
  ['bot', 'Bip bip! Sei tra i primi 100 sviluppatori di IronBlind. Per ringraziarti ti regaliamo 20 Lune: valgono uno slot extra gratis.', 'Beep boop! You are one of the first 100 developers on IronBlind. To thank you, here are 20 Moons: that is a free extra slot.'],
  ['boy', 'Grazie di esserci dall\'inizio: senza di te questa avventura non partirebbe. Benvenuto nell\'equipaggio!', 'Thank you for being here from the start: without you this adventure would not take off. Welcome to the crew!'],
  ['bot', 'Trovi le Lune nel tuo Profilo. Buon test! 🚀', 'You will find your Moons in your Profile. Happy testing! 🚀']] };
const MS_ORDER = ['tester12', 'tester6', 'moons20', 'firstfb', 'day14', 'day7', 'first_swap'];
const msStoreKey = () => 'ironblind-ms-' + me;
function msLoad() { try { const v = JSON.parse(localStorage.getItem(msStoreKey()) || 'null'); return v && Array.isArray(v.seen) ? v : null; } catch (e) { return null; } }
function msSave(v) { try { localStorage.setItem(msStoreKey(), JSON.stringify(v)); } catch (e) { /* senza memoria locale i traguardi si ripetono */ } }
/* Traguardi raggiunti adesso, calcolati solo da dati veri. */
function msReached() {
  const r = [];
  const my = mine().filter(s => s.status !== 'declined');
  if (my.some(s => s.status === 'active')) r.push('first_swap');
  my.forEach(s => { const el = elapsed(s, me); if (el !== null && el >= 7) r.push('day7:' + s.id); if (el !== null && el >= 14) r.push('day14:' + s.id); });
  let got = 0; S.fb.forEach(f => { if (f.to === me) got++; });
  if (got > 0) r.push('firstfb');
  if (moonBase(S.users.get(me)) >= 20) r.push('moons20');
  const best = Math.max(0, ...appsOf(me).map(a => stats(me, a).done));
  if (best >= 6) r.push('tester6');
  if (best >= 12) r.push('tester12');
  return r;
}
const msBase = k => k.split(':')[0];
/* ---------- Presentazione di benvenuto: si mostra una volta ai nuovi iscritti (e da Impostazioni). ---------- */
const INTRO = [
  { img: 'avatar-bot.png', round: 1, t: 'Benvenuto su IronBlind 👋', p: 'Per pubblicare su Google Play servono 12 tester per 14 giorni. Qui li trovi scambiandoti i test 1 a 1 con altri sviluppatori, su Android, iOS e Web.' },
  { img: 'profile.jpg', t: 'Crea il tuo profilo 🧩', p: 'Aggiungi la tua app e scegli la piattaforma: Android (link di test su Google Play o gruppo Google), iOS (link TestFlight) oppure Web (link del sito o della PWA). Indica anche con che dispositivi puoi testare. La tua email resta privata finché non decidi di condividerla.' },
  { img: 'explore.jpg', t: 'Scegli chi testare 🔍', p: 'Sfoglia le app in Esplora e proponi uno scambio: tu testi la sua app, lui testa la tua. Vedi solo le app che puoi provare con i tuoi dispositivi. Le app con più Lune per i tester stanno in cima.' },
  { img: 'swaps.jpg', t: 'Passo dopo passo ✅', p: 'App Android: condividete le email e aggiungetevi come tester. App iOS o Web: basta aprire il link e provare l\'app. Poi mandate uno screenshot: l\'altro conferma che l\'app è stata aperta.' },
  { emoji: '📅', t: 'Testa ogni giorno 📅', p: 'Per 14 giorni apri l\'app dal pulsante «Apri applicazione». In Scambi i filtri «Da testare» e «Testati» ti dicono cosa manca oggi.' },
  { emoji: '🌙', t: 'Guadagna Lune 🌙', p: '1 Luna per ogni giorno di test in cui apri IronBlind, più 5 Lune quando apri l\'app testata (una volta al giorno). Dopo i 14 giorni e il feedback ricevi anche la ricompensa dello sviluppatore.' },
  { emoji: '🧩', t: 'Usa le Lune 🧩', p: '20 Lune sbloccano un\'app in più, fino a 3. Offri Lune ai tuoi tester per salire in Esplora. I primi 3 amici che pubblicano la loro prima app ti regalano 100 Lune ciascuno, poi 10 Lune per ogni amico in più.' }
];
let introI = 0;
function closeIntro() { const m = $('#intro'); if (m) m.remove(); document.removeEventListener('keydown', introKey); }
function introKey(e) { if (e.key === 'Escape') closeIntro(); else if (e.key === 'ArrowRight') introShow(introI + 1); else if (e.key === 'ArrowLeft') introShow(introI - 1); }
function introShow(k) {
  const m = $('#intro'); if (!m) return;
  introI = Math.max(0, Math.min(INTRO.length - 1, k));
  m.querySelector('.intro-track').style.transform = 'translateX(-' + introI * 100 + '%)';
  m.querySelectorAll('.intro-dots i').forEach((d, j) => { d.className = j === introI ? 'on' : ''; });
  const last = introI === INTRO.length - 1;
  m.querySelector('.intro-go').textContent = last ? 'Inizia' : 'Avanti';
  m.querySelector('.intro-go').dataset.act = last ? 'introClose' : 'introNext';
  m.querySelector('.intro-skip').style.visibility = last ? 'hidden' : 'visible';
}
function openIntro() {
  if ($('#intro')) return;
  const bg = document.createElement('div'); bg.id = 'intro'; bg.className = 'intro'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true'); bg.setAttribute('aria-label', 'Presentazione di IronBlind');
  bg.innerHTML = '<button type="button" class="btn ghost sm intro-skip" data-act="introClose">Salta</button><div class="intro-view"><div class="intro-track">'
    + INTRO.map(s => '<div class="intro-slide"><div class="intro-art">' + (s.emoji ? '<span class="intro-emoji" aria-hidden="true">' + s.emoji + '</span>' : s.round ? '<img class="intro-bot" src="' + s.img + '" alt="">' : '<div class="intro-shot" style="background-image:url(' + s.img + ')" role="img" aria-label=""></div>') + '</div><h2>' + esc(s.t) + '</h2><p>' + esc(s.p) + '</p></div>').join('')
    + '</div></div><div class="intro-bottom"><div class="intro-dots">' + INTRO.map(() => '<i></i>').join('') + '</div><button type="button" class="btn primary intro-go" data-act="introNext">Avanti</button></div>';
  let x0 = null; const v = bg.querySelector('.intro-view');
  v.addEventListener('pointerdown', e => { x0 = e.clientX; });
  v.addEventListener('pointerup', e => { if (x0 === null) return; const d = e.clientX - x0; x0 = null; if (Math.abs(d) > 40) introShow(introI + (d < 0 ? 1 : -1)); });
  document.body.appendChild(bg); document.addEventListener('keydown', introKey); introI = 0; introShow(0);
  const g = bg.querySelector('.intro-go'); if (g) g.focus();
}
function checkIntro() {
  try {
    if (!me || $('#intro')) return;
    const key = 'ironblind-intro-' + me; let seen = null; try { seen = localStorage.getItem(key); } catch (e) { return; }
    if (seen) return;
    try { localStorage.setItem(key, '1'); } catch (e) { return; }
    const u = S.users.get(me);
    /* chi ha già un profilo creato da più di 2 giorni non la rivede */
    if (u && u.nick && !(u.createdAt && Date.now() - u.createdAt < 2 * DAY)) return;
    openIntro();
  } catch (e) { /* la presentazione non deve bloccare l'app */ }
}
/* ---------- Novità: finestra mostrata una volta per aggiornamento. Per annunciare una novità cambia id e testi qui sotto. ---------- */
const NEWS = {
  id: '20270102c',
  items: [
    '🧪 Tester QA: nuova sezione nella barra in basso. È una bacheca di soli contatti: pubblica il tuo profilo se offri test oppure contatta chi li offre. Accordi e pagamenti avvengono fuori da IronBlind.',
    '⚙️ Impostazioni: ora si aprono dall\'icona in alto, accanto alla campanella.',
    '📝 Feedback su Play: a test avviato puoi offrire Lune in cambio di un commento onesto scritto nel test chiuso su Google Play. Confermi lo screenshot e le Lune passano al tester.'
  ]
};
function checkNews() {
  try {
    const u = me && S.users.get(me); if (!u || !u.nick || $('#intro') || $('#about') || $('#ms') || $('#slotm')) return;
    const key = 'ironblind-news-' + me; let seenId = null; try { seenId = localStorage.getItem(key); } catch (e) { return; }
    if (seenId === NEWS.id) return;
    try { localStorage.setItem(key, NEWS.id); } catch (e) { return; }
    if (!seenId && u.createdAt && Date.now() - u.createdAt < 2 * DAY) return; /* chi si è appena iscritto non ha bisogno delle novità */
    openModal('Novità di IronBlind', '<p>Abbiamo aggiornato l\'app:</p><ul class="guide">' + NEWS.items.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul><div><button type="button" class="btn primary" data-act="aboutClose">Ho capito</button></div>');
  } catch (e) { /* le novità non devono bloccare l'app */ }
}
/* ---------- Promemoria giornaliero: il robottino ricorda i test ancora da fare oggi (una volta al giorno, alla prima apertura) ---------- */
const dailyKey = () => 'ironblind-daily-' + me;
/* Feedback reciproco: tocca a me (14 giorni fatti, manca il mio) oppure aspetto l'altro (ho già inviato il mio) */
const fbTodo = s => s.status === 'active' && !isDone(s) && !(s.fb && s.fb[me]) && elapsed(s, me) !== null && elapsed(s, me) >= TEST_DAYS;
const fbWait = s => s.status === 'active' && !isDone(s) && !!(s.fb && s.fb[me]) && !(s.fb[s.a === me ? s.b : s.a]);
const fbCount = () => { try { return mine().filter(fbTodo).length; } catch (e) { return 0; } };
const fbGo = () => { S.tab = 'swaps'; S.route = null; S.swapSec = 'run'; S.swapTf = ''; try { localStorage.setItem(TF_KEY, ''); } catch (x) { /* il filtro resta solo per questa visita */ } };
function fbLine(s) {
  const n = esc(nameOf(s.a === me ? s.b : s.a));
  if (fbTodo(s)) return '<div class="state or">⭐ Tocca a te: lascia il feedback a ' + n + '</div>';
  if (fbWait(s)) return '<div class="state or">⏳ Manca il feedback di ' + n + '</div>';
  return '';
}
const fbProg = (m, l) => '<div class="fbsteps"><span class="fd y">✓</span><span>14 giorni</span><i></i><span class="fd ' + (m ? 'y' : 'n') + '">' + (m ? '✓' : '!') + '</span><span>Tuo feedback</span><i></i><span class="fd ' + (l ? 'y' : 'n') + '">' + (l ? '✓' : '!') + '</span><span>Suo feedback</span></div>';
const prepCount = () => { try { return mine().filter(s => { const p = prepState(s); return p && p.task; }).length; } catch (e) { return 0; } };
const prepGo = () => { S.tab = 'swaps'; S.route = null; S.swapSec = 'run'; S.swapTf = 'prep'; try { localStorage.setItem(TF_KEY, 'prep'); } catch (x) { /* il filtro resta solo per questa visita */ } };
function checkDaily(tries) {
  try {
    tries = tries || 0;
    const u = me && S.users.get(me); if (!u || !u.nick) return;
    if ($('#intro') || $('#about') || $('#ms') || $('#slotm')) { if (tries < 12) setTimeout(() => checkDaily(tries + 1), 1500); return; }
    const today = String(dkey(Date.now()));
    let last = ''; try { last = localStorage.getItem(dailyKey()) || ''; } catch (e) { return; }
    if (last === today) return;
    const n = mine().filter(s => openState(s) === 'todo').length, pc = prepCount(), fc = fbCount();
    if (!n && !pc && !fc) { if (tries < 3 && !mine().length) setTimeout(() => checkDaily(tries + 1), 2000); return; }
    try { localStorage.setItem(dailyKey(), today); } catch (e) { return; }
    const l1 = n ? '<b>Hai ancora ' + n + ' test da fare oggi</b><span>Apri l\'app dallo scambio: il test di oggi ti dà +5 🌙.</span>' : '<b>Hai scambi che aspettano te</b>';
    const l2 = (pc ? '<span>' + (pc === 1 ? 'C\'è 1 scambio in attesa di una tua azione.' : 'Ci sono ' + pc + ' scambi in attesa di una tua azione.') + '</span>' : '')
      + (fc ? '<span>' + (fc === 1 ? 'Hai 1 feedback da lasciare.' : 'Hai ' + fc + ' feedback da lasciare.') + '</span>' : '');
    openModal('Promemoria di oggi', '<div class="daily"><img class="daily-bot" src="robot.png" width="72" height="72" alt=""><div class="daily-bub">' + l1 + l2 + '</div></div>'
      + '<div class="row daily-btns"><button type="button" class="btn primary" data-act="' + (n ? 'dailyGo' : pc ? 'prepGo' : 'fbGo') + '">Vai ai miei scambi</button>' + (n && pc ? '<button type="button" class="btn" data-act="prepGo">Vedi cosa devo fare</button>' : '') + '<button type="button" class="btn" data-act="aboutClose">Più tardi</button></div>');
  } catch (e) { /* il promemoria non deve bloccare l'app */ }
}
/* ---------- Novità all'apertura: un riepilogo di ciò che è successo ad app chiusa (una volta per apertura) ---------- */
let digestDone = false, digestTimer = 0;
const digestKey = () => 'ironblind-digest-' + me;
const DG_TXT = { 'Nuovo messaggio': ['💬', 'ti ha scritto'], 'Ha avviato il test': ['▶️', 'ha avviato il test'], 'Ti ha aggiunto ai tester': ['✅', 'ti ha aggiunto ai tester'], 'È entrato nel gruppo': ['👥', 'è entrato nel gruppo'], 'Ha condiviso la sua email': ['✉️', 'ha condiviso la sua email'], 'Ha lasciato il feedback': ['⭐', 'ha lasciato il feedback'], 'Ha accettato lo scambio': ['🤝', 'ha accettato lo scambio'], 'Ha inviato lo screenshot': ['📸', 'ha inviato lo screenshot: confermalo'], 'Ti ha chiesto una prova di utilizzo': ['📷', 'ti ha chiesto una prova di utilizzo: invia uno screenshot'], 'Non è convinto della prova di utilizzo': ['📷', 'non è convinto della prova: invia un nuovo screenshot'], 'Ha inviato la prova di utilizzo': ['📷', 'ha inviato la prova di utilizzo: controllala'], 'Non trova la tua installazione': ['📸', 'non trova la tua installazione: invia un nuovo screenshot'], 'Ti chiede un feedback su Play': ['📝', 'ti chiede un feedback su Play: ricevi delle Lune'], 'Ha inviato il feedback su Play': ['📝', 'ha inviato il feedback su Play: controllalo'] };
function digestItems() {
  let shown = []; try { shown = JSON.parse(localStorage.getItem(digestKey()) || '[]'); } catch (e) { shown = []; }
  const items = [], keys = [];
  mine().forEach(s => {
    if (s.status === 'declined') return;
    const o = s.a === me ? s.b : s.a, who = nameOf(o);
    if (s.status === 'proposed') {
      if (s.b === me && shown.indexOf('prop:' + s.id) < 0) { items.push({ id: s.id, ico: '🤝', who, txt: 'ti ha proposto uno scambio' }); keys.push('prop:' + s.id); }
      return;
    }
    unreadOf(s).forEach(l => { const d = DG_TXT[/^\d+ nuovi messaggi$/.test(l) ? 'Nuovo messaggio' : l]; if (d) items.push({ id: s.id, ico: d[0], who, txt: d[1] }); });
  });
  const fc = fbCount();
  if (fc) items.unshift({ id: 'fb', ico: '⭐', who: fc === 1 ? 'Hai 1 feedback' : 'Hai ' + fc + ' feedback', txt: 'da lasciare' });
  const vc = vpending().length;
  if (vc) items.unshift({ id: 'votes', ico: '⭐', who: vc === 1 ? 'Hai 1 voto' : 'Hai ' + vc + ' voti', txt: 'da confermare' });
  const pc = prepCount();
  if (pc) items.unshift({ id: 'prep', ico: '👉', who: pc === 1 ? 'Hai 1 scambio' : 'Hai ' + pc + ' scambi', txt: 'che aspetta te: email o conferma' });
  return { items, keys, shown };
}
function closeDigest() { clearTimeout(digestTimer); const b = $('#digest'); if (b) b.remove(); }
function checkDigest(tries) {
  try {
    if (digestDone || !me) return;
    const u = S.users.get(me); if (!u || !u.nick) return;
    if (!readsReady && (tries || 0) < 10) { setTimeout(() => checkDigest((tries || 0) + 1), 600); return; } /* aspetto cosa ho già letto dal server */
    if ($('#intro') || $('#about') || $('#ms') || $('#slotm')) { if ((tries || 0) < 12) setTimeout(() => checkDigest((tries || 0) + 1), 1500); return; }
    const need = mine().filter(s => s.status === 'active'); /* aspetto i messaggi di ogni scambio attivo, al massimo qualche secondo */
    if (need.some(s => !msgFirst.has(s.id)) && (tries || 0) < 8) { setTimeout(() => checkDigest((tries || 0) + 1), 700); return; }
    digestDone = true;
    const d = digestItems(); if (!d.items.length) return;
    try { localStorage.setItem(digestKey(), JSON.stringify(d.shown.concat(d.keys).slice(-200))); } catch (e) { /* senza memoria locale le proposte si ripresentano */ }
    scheduleReadsSave();
    const max = 4, list = d.items.slice(0, max), more = d.items.length - list.length;
    const bn = document.createElement('div'); bn.id = 'digest'; bn.setAttribute('role', 'status');
    bn.innerHTML = '<div class="dg-h"><b>' + (d.items.length === 1 ? '1 novità' : d.items.length + ' novità') + '</b><button type="button" class="dg-x" data-act="dgClose">Chiudi</button></div><ul>'
      + list.map(i => '<li><button type="button" data-act="dgGo" data-id="' + esc(i.id) + '"><span aria-hidden="true">' + i.ico + '</span><span><b>' + esc(i.who) + '</b> <span>' + i.txt + '</span></span></button></li>').join('')
      + (more > 0 ? '<li class="dg-more"><button type="button" data-act="dgGo" data-id="">Vedi tutte in Scambi</button></li>' : '') + '</ul>';
    closeDigest(); document.body.appendChild(bn); applyDom(bn);
    requestAnimationFrame(() => bn.classList.add('in'));
    digestTimer = setTimeout(closeDigest, 10000);
  } catch (e) { /* il riepilogo non deve bloccare l'app */ }
}
/* ---------- Campanello: novità ancora da vedere (calcolate dai dati già letti, senza storico) ---------- */
const bellKey = () => 'ironblind-bell-' + me;
const bellDismissed = () => { try { return JSON.parse(localStorage.getItem(bellKey()) || '[]'); } catch (e) { return []; } };
const bellDismiss = ids => { try { localStorage.setItem(bellKey(), JSON.stringify(bellDismissed().concat(ids).slice(-200))); } catch (e) { /* senza memoria locale le proposte restano in elenco */ } scheduleReadsSave(); };
/* Cosa hai già letto si salva anche su Firestore (raccolta reads), così non ricompare se cancelli i dati del browser o cambi telefono. */
let readsReady = false, readsTimer = 0;
const readsRef = () => doc(db, 'reads', me);
const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const readsLocal = () => ({ seen: getSeen(), bell: bellDismissed(), digest: lsGet(digestKey(), []) });
function scheduleReadsSave() { if (!me || !readsReady) return; clearTimeout(readsTimer); readsTimer = setTimeout(saveReads, 3000); }
async function saveReads() {
  if (!me) return;
  try { const L = readsLocal(); await setDoc(readsRef(), { seen: L.seen, bell: L.bell, digest: L.digest }); } catch (e) { /* offline o regole non aggiornate: resta la memoria locale */ }
}
async function loadReads() {
  const who = me; if (!who) return;
  try {
    const sn = await getDoc(readsRef()); if (who !== me) return;
    const r = sn.exists() ? sn.data() : {}, L = readsLocal(), seen = Object.assign({}, r.seen || {});
    Object.keys(L.seen).forEach(id => {
      const a = seen[id] || {}, b = L.seen[id] || {}, m = { msg: Math.max(+a.msg || 0, +b.msg || 0) };
      ['start', 'fb', 'acc', 'ready', 'joined', 'mail'].forEach(k => { m[k] = !!(a[k] || b[k]); });
      seen[id] = m;
    });
    const uni = (x, y) => Array.from(new Set((Array.isArray(x) ? x : []).concat(Array.isArray(y) ? y : []))).slice(-200);
    const bell = uni(r.bell, L.bell), digest = uni(r.digest, L.digest);
    try { localStorage.setItem(seenKey(), JSON.stringify(seen)); localStorage.setItem(bellKey(), JSON.stringify(bell)); localStorage.setItem(digestKey(), JSON.stringify(digest)); } catch (e) { /* senza memoria locale vale solo il server */ }
    readsReady = true;
    if (JSON.stringify([seen, bell, digest]) !== JSON.stringify([r.seen || {}, r.bell || [], r.digest || []])) scheduleReadsSave();
    updateBell(); render(true);
  } catch (e) { readsReady = true; /* offline o regole non aggiornate: resta la memoria locale */ }
}
function notifItems() {
  const dis = bellDismissed(), items = [];
  mine().forEach(s => {
    if (s.status === 'declined') return;
    const o = s.a === me ? s.b : s.a, who = nameOf(o);
    if (s.status === 'proposed') { if (s.b === me && dis.indexOf(s.id) < 0) items.push({ id: s.id, ico: '🤝', who, txt: 'ti ha proposto uno scambio' }); return; }
    unreadOf(s).forEach(l => { const d = DG_TXT[/^\d+ nuovi messaggi$/.test(l) ? 'Nuovo messaggio' : l]; if (d) items.push({ id: s.id, ico: d[0], who, txt: d[1] }); });
  });
  return items;
}
let bellPrev = null;
function bellRows(items) {
  return items.length ? items.map(i => '<li><button type="button" data-act="bellGo" data-id="' + esc(i.id) + '"><span class="em" aria-hidden="true">' + i.ico + '</span><span class="tx"><span><b>' + esc(i.who) + '</b> <span>' + i.txt + '</span></span></span></button></li>').join('')
    : '<li class="bempty"><b>Tutto letto</b><span>Quando arriva una novità, la trovi qui.</span></li>';
}
function updateBell() {
  const bt = $('#bell'); if (!bt) return;
  bt.hidden = !me; if (!me) { closeBell(); bellPrev = null; const m0 = $('#mbal'); if (m0) m0.hidden = true; return; }
  const mb = $('#mbal'), mu = S.users.get(me);
  if (mb) { mb.hidden = !(mu && mu.nick); if (!mb.hidden) { const hv = moonBalance(mu), tx = '🌙 ' + (hv >= 100000 ? Math.round(hv / 1000) + 'k' : fmtN(hv)); if (mb.textContent !== tx) mb.textContent = tx; } }
  const items = notifItems(), n = items.length, bd = $('#bd');
  bd.textContent = n > 9 ? '9+' : String(n); bd.classList.toggle('on', n > 0);
  bt.setAttribute('aria-label', n ? 'Notifiche, ' + n + ' da vedere' : 'Notifiche');
  if (bellPrev !== null && n > bellPrev) { bt.classList.remove('ring'); void bt.offsetWidth; bt.classList.add('ring'); }
  bellPrev = n;
  const ls = $('#bellls'); if (ls) { ls.innerHTML = bellRows(items); applyDom(ls); }
}
function closeBell() { const p = $('#bellpn'); if (p) p.remove(); const bt = $('#bell'); if (bt) bt.setAttribute('aria-expanded', 'false'); }
function openBell() {
  closeDigest(); closeBell();
  const p = document.createElement('div'); p.id = 'bellpn'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Notifiche');
  p.innerHTML = '<div class="bph"><b>Notifiche</b><button type="button" class="bl" data-act="bellAll">Segna tutto come letto</button></div><ul class="bls" id="bellls">' + bellRows(notifItems()) + '</ul>';
  document.body.appendChild(p); applyDom(p);
  const bt = $('#bell'); if (bt) { bt.setAttribute('aria-expanded', 'true'); const r = bt.getBoundingClientRect(); p.style.top = Math.round(r.bottom + 8) + 'px'; }
}
function checkMilestones() {
  try {
    if (!me || !S.users.get(me) || $('#ms') || $('#intro')) return;
    const reached = msReached(); let st = msLoad();
    if (!st) { msSave({ seen: reached }); return; } /* prima volta su questo dispositivo: niente raffica di messaggi vecchi */
    const fresh = reached.filter(k => st.seen.indexOf(k) < 0);
    if (!fresh.length) return;
    fresh.sort((x, y) => MS_ORDER.indexOf(msBase(x)) - MS_ORDER.indexOf(msBase(y)));
    const k = fresh[0]; st.seen.push(k); msSave(st); showMilestone(msBase(k));
  } catch (e) { /* un errore nei traguardi non deve bloccare l'app */ }
}
let msPrevI = 0;
function closeMs() { const m = $('#ms'); if (m) m.remove(); document.removeEventListener('keydown', msKey); }
function msKey(e) { if (e.key === 'Escape') closeMs(); }
function showMilestone(key) {
  const d = MS[key]; if (!d || $('#ms')) return;
  const i = lang() === 'it' ? 0 : 1, who = { bot: [i ? 'The little robot' : 'Il robottino', 'avatar-bot.png'], boy: [i ? 'The guy with the scarf' : 'Il ragazzo con la sciarpa', 'avatar-boy.png'] };
  const rows = d.l.map((x, n) => '<div class="ms-row ' + x[0] + '" style="animation-delay:' + (n * 0.9) + 's"><img class="ms-av" src="' + who[x[0]][1] + '" alt="' + esc(who[x[0]][0]) + '" width="56" height="56"><div class="ms-bubble">' + esc(x[1 + i]) + '</div></div>').join('');
  let conf = '';
  if (d.big && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    for (let n = 0; n < 28; n++) conf += '<i style="left:' + Math.round(Math.random() * 100) + '%;animation-delay:' + (Math.random() * 1.6).toFixed(2) + 's;background:' + ['#2748D8', '#1B8750', '#f3d77a', '#9DB2FF', '#fff'][n % 5] + '"></i>';
  }
  const bg = document.createElement('div'); bg.id = 'ms'; bg.className = 'modal-bg';
  bg.innerHTML = (conf ? '<div class="confetti" aria-hidden="true">' + conf + '</div>' : '') + '<div class="modal ms" role="dialog" aria-modal="true" aria-labelledby="ms-t"><h2 id="ms-t">' + esc(d.t[i]) + '</h2><div class="ms-chat">' + rows + '</div><button type="button" class="btn primary" data-act="msClose">' + (i ? 'Thanks!' : 'Grazie!') + '</button></div>';
  bg.addEventListener('click', e => { if (e.target === bg) closeMs(); });
  document.body.appendChild(bg); document.addEventListener('keydown', msKey);
  const b = bg.querySelector('[data-act="msClose"]'); if (b) b.focus();
}
/* I campi per scegliere la foto vivono fuori dalla pagina che si ridisegna: se l'app si aggiorna mentre la galleria è aperta, la scelta non va persa. */
['proofin', 'usein', 'votein', 'pfin'].forEach(i => { if (document.getElementById(i)) return; const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.id = i; f.hidden = true; document.body.appendChild(f); });
document.addEventListener('change', async e => {
  const t = e.target; if (!t || (t.id !== 'proofin' && t.id !== 'usein' && t.id !== 'pfin') || !t.files || !t.files[0]) return;
  if (!(S.route && S.route.t === 'swap')) { toast('Foto ricevuta, ma la scheda dello scambio non è aperta: riaprila e riprova.'); t.value = ''; return; }
  const id = S.route.id, key = t.id === 'usein' ? 'draftU' : t.id === 'pfin' ? 'draftP' : 'draft', fl = t.files[0];
  try {
    S[key] = { id, img: await compressImage(fl) }; t.value = ''; render(true);
    /* La foto scelta è solo un'anteprima: va inviata con il pulsante sotto. Lo portiamo in vista così non si perde. */
    toast('Screenshot caricato: ora tocca il pulsante per inviarlo.');
    const bt = document.querySelector(key === 'draftU' ? '[data-act="sendUse"]' : key === 'draftP' ? '[data-act="sendPf"]' : '[data-act="sendProof"],[data-act="startTest"]');
    if (bt) bt.scrollIntoView({ block: 'center', behavior: window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  } catch (x) { t.value = ''; toast('Non riesco a leggere la foto (' + (x && x.message === 'big' ? 'troppo grande' : x && x.message === 'img' ? 'formato non supportato' : (x && x.message) || 'errore') + '). Prova con uno screenshot dalla Galleria.'); }
});
document.addEventListener('change', async e => {
  const t = e.target; if (!t || t.id !== 'votein' || !t.files || !t.files[0]) return;
  if (!S.vote) { t.value = ''; return; }
  try {
    const d = await compressImage(t.files[0]); t.value = ''; S.vote.img = d;
    const pv = $('#v-pv'); if (pv) { pv.src = d; pv.hidden = false; }
    const sb = $('#v-send'); if (sb) sb.disabled = false;
    const dt = $('#v-dt'); if (dt) { dt.textContent = 'Screenshot pronto'; applyDom(dt); }
  } catch (x) { t.value = ''; toast('Non riesco a leggere la foto. Prova con uno screenshot dalla Galleria.'); }
});
document.addEventListener('change', e => { const t = e.target; if (t && t.id === 'langsel') { try { localStorage.setItem(langKey, t.value); } catch (x) { /* nessuna memoria locale */ } startI18n(); render(true); } });

/* ---------- Aggiornamento automatico: confronta la versione in uso con quella pubblicata e propone di ricaricare ---------- */
const APP_V = (() => { try { return new URL(import.meta.url).searchParams.get('v') || ''; } catch (e) { return ''; } })();
let updLast = 0, updShown = false;
async function checkUpdate() {
  try {
    if (!APP_V || updShown || document.visibilityState !== 'visible' || Date.now() - updLast < 120000) return;
    updLast = Date.now();
    const r = await fetch('./?cb=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return;
    const m = (await r.text()).match(/app\.js\?v=([0-9a-z]+)/i); if (!m || m[1] === APP_V) return;
    updShown = true;
    /* Schermata libera (nessun modulo aperto, nessun campo in uso o con testo scritto): si ricarica da sola, una sola volta per versione. */
    let done = ''; try { done = sessionStorage.getItem('ib-upd') || ''; } catch (e) { /* nessuna memoria */ }
    const ae = document.activeElement, typing = !!(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));
    const filled = Array.from(document.querySelectorAll('textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=button]):not([type=submit])')).some(f => (f.value || '').trim() !== '' && f.id !== 'langsel');
    if (done !== m[1] && !S.sheet && !typing && !filled) {
      try { sessionStorage.setItem('ib-upd', m[1]); } catch (e) { /* nessuna memoria */ }
      location.reload(); return;
    }
    const el = document.createElement('div'); el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:16px;right:16px;bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:70;display:flex;gap:10px;align-items:center;justify-content:space-between;background:var(--ink);color:var(--bg);padding:10px 14px;border-radius:10px;font-size:14px;box-shadow:0 4px 16px rgba(0,0,0,.25)';
    el.innerHTML = '<span>🔄 Nuova versione disponibile</span><button type="button" style="background:var(--accent);color:var(--accent-ink);border:0;border-radius:8px;padding:8px 14px;font:inherit;font-weight:600">Aggiorna</button>';
    el.querySelector('button').addEventListener('click', () => { location.reload(); });
    document.body.appendChild(el); applyDom(el);
  } catch (e) { /* offline: riprova più tardi */ }
}
document.addEventListener('visibilitychange', checkUpdate);
setTimeout(checkUpdate, 4000);

/* ---------- Notifiche di sistema (solo con l'app aperta o in secondo piano) ---------- */
const notifKey = () => 'ironblind-notif-' + me;
const notifSupported = () => 'Notification' in window && 'serviceWorker' in navigator;
function notifOn() { try { return notifSupported() && Notification.permission === 'granted' && localStorage.getItem(notifKey()) === '1'; } catch (e) { return false; } }
function sysNotify(title, body, swapId) {
  try {
    if (!notifOn() || document.visibilityState !== 'hidden') return;
    navigator.serviceWorker.ready.then(reg => reg.showNotification(tr(title), {
      body: tr(body || ''), icon: 'icon-192.png', badge: 'icon-192.png', tag: 'swap-' + swapId, renotify: true, data: { swap: swapId }
    })).catch(() => { /* notifica non mostrata */ });
  } catch (e) { /* notifiche non disponibili */ }
}
function notify(text, swapId) { toast(text); sysNotify('IronBlind', text, swapId); }
async function enableNotif() {
  try {
    if (!notifSupported()) { toast('Questo browser non supporta le notifiche.'); return; }
    const p = await Notification.requestPermission();
    if (p !== 'granted') { toast('Permesso negato. Puoi attivarlo dalle impostazioni del sito nel browser.'); render(true); return; }
    try { localStorage.setItem(notifKey(), '1'); } catch (e) { /* senza memoria locale non resta attivo */ }
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(tr('Notifiche attive'), { body: tr('Ti avviso di nuovi messaggi e richieste finché l\'app resta aperta.'), icon: 'icon-192.png', badge: 'icon-192.png', tag: 'ironblind-test' });
    toast('Notifiche attivate.');
  } catch (e) { toast('Non sono riuscito ad attivare le notifiche.'); }
  render(true);
}
function disableNotif() { try { localStorage.removeItem(notifKey()); } catch (e) { /* nulla */ } toast('Notifiche disattivate.'); render(true); }
function notifBox() {
  if (!notifSupported()) return '';
  const denied = Notification.permission === 'denied', on = notifOn();
  return '<section class="card"><div class="row between"><h3>🔔 Notifiche sul telefono</h3>' + (on ? '<span class="pill ok">Attive</span>' : '') + '</div>'
    + '<p class="small muted">Ricevi una notifica per nuovi messaggi, proposte e scambi accettati. Funziona finché l\'app è aperta o in secondo piano: se Android la chiude, non arrivano.</p>'
    + (denied ? '<p class="small">Le notifiche sono bloccate per questo sito: abilitale dalle impostazioni del browser.</p>'
      : '<div>' + (on ? '<button type="button" class="btn ghost" data-act="notifOff">Disattiva notifiche</button>' : '<button type="button" class="btn primary" data-act="notifOn">Attiva notifiche</button>') + '</div>')
    + '</section>';
}
/* ---------- Promemoria giornaliero alle 15:00 (arriva anche con l'app chiusa, tramite Firebase Cloud Messaging) ---------- */
/* Chiave pubblica web push: Console Firebase > Impostazioni progetto > Cloud Messaging > Certificati push web. Finché è vuota il riquadro non compare. */
const VAPID_KEY = 'BCUY7gGov09sAAL_BMKUtQtJFwwN0C8vcN9vM7uVg1GKzw_ZJEPOQU-2pzYFXxu945DFuOgqBvFY5ItpkseIic8';
const remKey = () => 'ironblind-rem-' + me;
const remSupported = () => !!VAPID_KEY && notifSupported() && 'PushManager' in window;
function remOn() { try { return remSupported() && Notification.permission === 'granted' && localStorage.getItem(remKey()) === '1'; } catch (e) { return false; } }
async function remToken() {
  const m = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js');
  if (!(await m.isSupported())) return '';
  const reg = await navigator.serviceWorker.ready;
  return (await m.getToken(m.getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg })) || '';
}
async function saveRem() {
  let tok = '';
  /* Su alcuni telefoni il permesso risulta concesso un attimo dopo la richiesta: riprova qualche volta prima di arrendersi. */
  for (let i = 0; i < 4 && !tok; i++) {
    try { tok = await remToken(); }
    catch (e) {
      if (i < 3 && /permission/.test(e.code || '')) { await new Promise(r => setTimeout(r, 800)); continue; }
      e.step = 'recapito: ' + (e.code || e.name || 'errore') + ', permesso ' + (('Notification' in window) ? Notification.permission : 'assente'); throw e;
    }
  }
  if (!tok) { const e = new Error('token'); e.step = 'recapito: non disponibile su questo browser'; throw e; }
  try { await setDoc(doc(db, 'push', me), { token: tok, lang: lang(), at: serverTimestamp() }); } catch (e) { e.step = 'salvataggio: ' + (e.code || e.name || 'errore'); throw e; }
}
async function enableRem() {
  try {
    if (!remSupported()) { toast('Questo browser non supporta le notifiche.'); return; }
    const p = await Notification.requestPermission();
    if (p !== 'granted') { toast('Permesso negato. Puoi attivarlo dalle impostazioni del sito nel browser.'); render(true); return; }
    await saveRem();
    try { localStorage.setItem(remKey(), '1'); } catch (e) { /* senza memoria locale non resta attivo */ }
    toast('Promemoria attivato.');
  } catch (e) { toast(e && e.step ? 'Non sono riuscito ad attivare il promemoria (' + e.step + ').' : 'Non sono riuscito ad attivare il promemoria.'); }
  render(true);
}
async function disableRem() {
  try { localStorage.removeItem(remKey()); } catch (e) { /* nulla */ }
  try { await deleteDoc(doc(db, 'push', me)); } catch (e) { /* nessun recapito da togliere */ }
  toast('Promemoria disattivato.'); render(true);
}
/* A ogni accesso rinnova il recapito, che può cambiare. */
function refreshRem() { if (remOn()) saveRem().catch(() => { /* resta il recapito precedente */ }); }
function remBox() {
  if (!remSupported()) return '';
  const denied = Notification.permission === 'denied', on = remOn();
  return '<section class="card"><div class="row between"><h3>⏰ Promemoria giornaliero</h3>' + (on ? '<span class="pill ok">Attivo</span>' : '') + '</div>'
    + '<p class="small muted">Ogni giorno alle 15:00 ti avviso se hai ancora app da testare. Arriva anche con l\'app chiusa.</p>'
    + (denied ? '<p class="small">Le notifiche sono bloccate per questo sito: abilitale dalle impostazioni del browser.</p>'
      : '<div>' + (on ? '<button type="button" class="btn ghost" data-act="remOff">Disattiva il promemoria</button>' : '<button type="button" class="btn primary" data-act="remOn">Attiva il promemoria</button>') + '</div>')
    + '</section>';
}
/* Il tocco sul promemoria apre Scambi, sezione In corso, filtro «Da testare». */
let pendingGo = '';
try { const g = new URLSearchParams(location.search).get('go'); if (g === 'todo' || g === 'prep') pendingGo = g; } catch (e) { /* nessun parametro */ }
function goTodo(kind) {
  if (!me) return; kind = kind === 'prep' || pendingGo === 'prep' ? 'prep' : 'todo'; pendingGo = '';
  S.tab = 'swaps'; S.route = null; S.swapSec = 'run'; S.swapTf = kind;
  try { localStorage.setItem(TF_KEY, kind); } catch (e) { /* nulla */ }
  try { history.replaceState(null, '', location.pathname); } catch (e) { /* nulla */ }
  render(true); window.scrollTo(0, 0);
}
let pendingSwap = null;
try { const q = new URLSearchParams(location.search).get('swap'); if (q) pendingSwap = q; } catch (e) { /* nessun parametro */ }
try {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* senza service worker niente notifiche di sistema */ });
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.swap) { pendingSwap = e.data.swap; openPendingSwap(); } else if (e.data && (e.data.go === 'todo' || e.data.go === 'prep')) goTodo(e.data.go); });
  }
} catch (e) { /* ambiente senza service worker */ }
function openPendingSwap() {
  if (!pendingSwap || !me || !S.swaps.has(pendingSwap)) return;
  S.route = { t: 'swap', id: pendingSwap }; pendingSwap = null;
  try { history.replaceState(null, '', location.pathname); } catch (e) { /* nulla */ }
  render(true);
}

function settingsView() {
  return '<section class="card"><h3>⚙️ Impostazioni</h3><p class="small muted">Notifiche, lingua, informazioni sull\'app e account.</p></section>'
    + notifBox() + remBox() + themeBox() + langBox() + aboutBox()
    + '<section class="card"><h3>Seguici</h3><div class="row"><a class="btn ghost sm" target="_blank" rel="noopener noreferrer" href="https://www.instagram.com/ironblind_test_app">Instagram</a><a class="btn ghost sm" target="_blank" rel="noopener noreferrer" href="https://www.facebook.com/share/18xtgUa4cQ/">Facebook</a><a class="btn ghost sm" target="_blank" rel="noopener noreferrer" href="https://x.com/Ironblind89">X</a></div></section>'
    + adminBox() + deleteBox()
    + '<section class="card"><button type="button" class="btn ghost" data-act="logout">Esci</button></section>';
}
function aboutBox() {
  return '<section class="card"><button type="button" class="menuitem" data-act="introOpen"><span class="row"><span aria-hidden="true">👋</span><b>Rivedi la presentazione</b></span><span aria-hidden="true">›</span></button>'
    + '<button type="button" class="menuitem" data-act="installOpen"><span class="row"><span aria-hidden="true">📱</span><b>Come installare l\'app</b></span><span aria-hidden="true">›</span></button>'
    + '<button type="button" class="menuitem" data-act="aboutOpen"><span class="row">' + ICON_INFO + '<b>Chi siamo</b></span><span aria-hidden="true">›</span></button>'
    + (PAYPAL_ME ? '<a class="menuitem" style="text-decoration:none" target="_blank" rel="noopener noreferrer" href="' + esc(tipUrl()) + '"><span class="row"><span aria-hidden="true">☕</span><b>Offrimi un caffè</b></span><span aria-hidden="true">›</span></a>' : '') + '</section>';
}
let aboutFocus = null;
function closeAbout() {
  const m = $('#about'); if (m) m.remove();
  document.removeEventListener('keydown', aboutKey);
  if (aboutFocus && document.contains(aboutFocus)) aboutFocus.focus(); aboutFocus = null;
}
function aboutKey(e) { if (e.key === 'Escape') closeAbout(); }
function openModal(title, body) {
  if ($('#about')) return;
  aboutFocus = document.activeElement;
  const bg = document.createElement('div'); bg.id = 'about'; bg.className = 'modal-bg';
  bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="about-t"><div class="row between"><h2 id="about-t">' + title + '</h2><button type="button" class="btn ghost sm" data-act="aboutClose" aria-label="Chiudi">✕</button></div>'
    + '<div class="stack">' + body + '</div></div>';
  bg.addEventListener('click', e => { if (e.target === bg) closeAbout(); });
  document.body.appendChild(bg); document.addEventListener('keydown', aboutKey);
  const cb = bg.querySelector('[data-act="aboutClose"]'); if (cb) cb.focus();
}
function openAbout() {
  openModal('Chi siamo', '<div><h3>🚀 Chi siamo</h3><p style="margin-top:6px">IronBlind (ironblind.it) nasce per aiutare gli sviluppatori indipendenti a superare il requisito di 12 tester per 14 giorni imposto da Google Play Console. La nostra community permette agli sviluppatori di fare squadra, testare reciprocamente le app e scambiare feedback costruttivi.</p></div>'
    + '<div class="step"><h3>🌍 Android, iOS e Web</h3><p class="small muted">Oggi puoi scambiare test per app Android (Google Play), iOS (TestFlight) e Web / PWA (siti e web app). Per iOS e Web basta il link pubblico: niente email né gruppi. Su Esplora vedi solo le app che puoi provare con i tuoi dispositivi.</p></div>'
    + '<div class="step"><h3>🔒 Privacy degli scambi</h3><p class="small muted">Email, link di test e chat di uno scambio li vedono solo i due partecipanti. Gli screenshot di installazione li vede solo l\'altro partecipante e vengono cancellati dopo la sua conferma. Il proprietario del sito può vedere l\'elenco degli scambi (chi, quali app, stato) per annullare quelli rimasti fermi e cancellarne le foto, ma non legge email, link, chat né screenshot.</p></div>'
    + (PAYPAL_ME ? '<div class="step"><h3>☕ Sostieni IronBlind</h3><p>IronBlind è gratuita. Se ti è utile puoi offrirmi un caffè con PayPal, con l\'importo che preferisci. Non sblocca nulla: è solo un grazie.</p><a class="btn primary" style="text-align:center;text-decoration:none" target="_blank" rel="noopener noreferrer" href="' + esc(tipUrl()) + '">Offrimi un caffè con PayPal</a></div>' : ''));
}
function openInstall() {
  openModal('Come installare l\'app', '<div class="step"><h3>📱 Come installare IronBlind sul telefono (PWA)</h3>'
    + '<p>IronBlind è una Progressive Web App (PWA). Puoi aggiungerla alla schermata Home del telefono per usarla come un\'app nativa:</p>'
    + '<ul class="guide"><li><b>Android (Chrome):</b> Menu ⋮ in alto a destra ➔ "Aggiungi a schermata Home" o "Installa app".</li>'
    + '<li><b>iPhone/iPad (Safari):</b> Tasto Condividi (quadrato con freccia in alto) ➔ "Aggiungi alla schermata Home".</li></ul>'
    + (isInstalled() ? '<p class="small muted">Stai già usando l\'app installata: non devi fare nulla.</p>' : '') + '</div>');
}
/* Gestione Budget: quante Lune offri a ogni tester che completa i 14 giorni di una tua app. Si possono offrire solo Lune che si hanno. */
function rwLimits(aid) {
  const u = S.users.get(me) || {}, need = rwNeed(appOf(me, aid));
  const freeX = Math.max(0, moonHeld(u) - rwReserve(aid));
  return { freeX, need, lock: rwReserve(), max: Math.min(REWARD_MAX, need > 0 ? Math.floor(freeX / need) : freeX), held: moonHeld(u), bal: moonBalance(u) };
}
function rwCalc(aid, v) {
  const L = rwLimits(aid), r = Math.max(0, Math.floor(+v) || 0), lock = r * L.need;
  const empty = v === '' || isNaN(+v) || +v < 0;
  const bad = empty || r > L.max;
  return { L, r, lock, left: Math.max(0, L.freeX - lock), bad, msg: empty ? 'Inserisci un numero da 0 in su.' : r > L.max ? (L.max >= REWARD_MAX ? 'La ricompensa massima è ' + REWARD_MAX + ' Lune per tester.' : 'Non hai abbastanza Lune: al massimo ' + L.max + ' per tester.') : '' };
}
function vrwBox(aid, ap) {
  if (!isPubApp(me, ap)) return '<div class="bgt-box"><h3>⭐ <span>Ricompensa per i voti</span></h3><p class="small muted">Per offrire Lune a chi vota la tua app, l\'app deve essere in vetrina: nel Profilo spunta «già online» e aggiungi il link.</p></div>';
  const cur = vrwOf(me, ap), bal = moonBalance(S.users.get(me) || {}), pend = vpending().filter(q => q.key === appKey(ap)).length;
  return '<div class="bgt-box"><h3>⭐ <span>Ricompensa per i voti</span></h3>'
    + '<p class="small">Offri Lune a chi vota la tua app in vetrina. Le paghi solo dopo che confermi l\'installazione, senza vedere il voto.</p>'
    + '<label for="vrw-in">Lune per ogni voto confermato<input id="vrw-in" type="number" min="0" step="1" inputmode="numeric" value="' + cur + '"></label>'
    + '<div class="bgt-calc"><div><span>Lune libere</span><b>' + bal + '</b></div><div><span>Voti in attesa</span><b>' + pend + '</b></div></div>'
    + '<div class="row"><button type="button" class="btn primary" data-act="vrwSet" data-a="' + esc(aid) + '">Salva</button><button type="button" class="btn ghost" data-act="vrwOff" data-a="' + esc(aid) + '"' + (cur ? '' : ' disabled') + '>Togli ricompensa</button></div>'
    + '<p class="small muted">Ogni voto in attesa blocca le Lune promesse finché rispondi.</p></div>';
}
/* Ricompensa per i voti di un'app già salvata in vetrina (senza slot): serve solo il blocco dei voti. */
function vbudgetView(aid) {
  const back = '<button class="btn ghost sm back" data-act="back">← Indietro</button>';
  const ap = pubAppsOf(me).find(x => x.id === aid); if (!ap) return back + '<div class="empty"><h3>App non trovata</h3></div>';
  return back + '<div class="bgt"><div class="bgt-top"><img src="avatar-bot.png" alt="" width="56" height="56"><div><h2>' + esc(ap.name) + '</h2><span class="small"><span>Ricompensa per i voti</span></span></div></div>' + vrwBox(aid, ap) + '</div>';
}
function budgetView(aid) {
  const back = '<button class="btn ghost sm back" data-act="back">← Indietro</button>';
  const ap = appOf(me, aid); if (!ap) return back + '<div class="empty"><h3>App non trovata</h3></div>';
  const cur = rwReward(ap), c = rwCalc(aid, S.rwv !== undefined && S.rwv.aid === aid ? S.rwv.v : String(cur));
  const ts = rwTotals(), paid = ts.out;
  return back + '<div class="bgt"><div class="bgt-top"><img src="avatar-bot.png" alt="" width="56" height="56"><div><h2>' + esc(ap.name) + '</h2><span class="small"><span>Gestione Budget</span></span></div></div>'
    + '<div class="bgt-st"><div><small>Saldo libero</small><b>' + c.L.bal + ' 🌙</b></div><div class="hi"><small>Ricompensa per tester</small><b>' + cur + ' 🌙</b></div></div>'
    + '<p class="small">Offri Lune a chi completa i 14 giorni di test sulla tua app. Più Lune offri, più in alto compari in Esplora. Puoi offrire solo le Lune che hai già.</p>'
    + (c.L.lock > 0 ? '<p class="small"><span>Lune che possiedi in tutto:</span> <b>' + c.L.held + ' 🌙</b> · <span>già promesse:</span> <b>' + c.L.lock + ' 🌙</b></p>' : '')
    + (c.L.need === 0 ? '<p class="small"><b>✅ Hai già i 12 tester che ti servono.</b> Puoi comunque alzare la ricompensa: vale per tutti i tester in più, le Lune si scalano solo quando ne prendi uno e la tua app resta in alto in Esplora.</p>' : '')
    + '<div class="bgt-box"><h3>🚀 <span>Inietta Lune nella ricompensa</span></h3>'
    + '<label for="rw-in">Lune per ogni tester<input id="rw-in" type="number" min="0" max="' + REWARD_MAX + '" step="1" inputmode="numeric" value="' + esc(S.rwv !== undefined && S.rwv.aid === aid ? S.rwv.v : String(cur)) + '"></label>'
    + '<div class="bgt-bar" aria-hidden="true"><i id="rw-bar" style="width:' + (c.L.freeX ? Math.min(100, c.lock / c.L.freeX * 100) : 0) + '%"></i></div>'
    + '<div class="bgt-calc"><div><span>Tester che ti servono</span><b>' + c.L.need + '</b></div><div><span>Lune libere</span><b>' + c.L.freeX + '</b></div><div><span>Lune che verranno bloccate</span><b id="rw-lock">' + c.lock + '</b></div><div><span>Ti restano libere</span><b id="rw-left">' + c.left + '</b></div><div><span>Massimo per tester</span><b>' + c.L.max + '</b></div></div>'
    + '<div class="bgt-msg" id="rw-msg" role="status">' + esc(c.msg) + '</div>'
    + '<div class="row"><button type="button" class="btn primary" id="rw-go" data-act="rwSet" data-a="' + esc(aid) + '"' + (c.bad ? ' disabled' : '') + '><span>Inietta</span> 🌙</button><button type="button" class="btn ghost" data-act="rwOff" data-a="' + esc(aid) + '"' + (cur ? '' : ' disabled') + '><span>Togli ricompensa</span></button></div></div>'
    + vrwBox(aid, ap)
    + '<p class="small"><span>Pagate finora ai tester:</span> <b>' + paid + ' 🌙</b></p>'
    + '<p class="small muted">I tester che ti servono sono 12, meno gli esterni che hai dichiarato e meno gli scambi già presi. Il massimo per tester è le tue Lune libere diviso questo numero.</p>'
    + '<p class="small muted">Il tester riceve le Lune quando completa i 14 giorni e lascia il feedback. La ricompensa promessa a chi ha già uno scambio con te non cambia se poi la modifichi.</p>'
    + '<p class="small muted">Le Lune sono un riconoscimento interno di IronBlind: non hanno valore in denaro.</p></div>';
}
function moonCard(u) {
  if (!S.users.get(me)) return '';
  const bal = moonBalance(u), held = moonHeld(u), pct = Math.min(100, Math.round(bal / MOON_COST * 100));
  const can = bal >= MOON_COST && creditsTotal(u) < MAX_EXTRA;
  return '<div class="card"><div class="row between"><h2>Le tue Lune</h2><span class="pill ok" aria-label="' + bal + ' Lune">' + moonLabel(bal) + '</span></div>'
    + '<div class="bar" role="img" aria-label="' + bal + ' su ' + MOON_COST + ' Lune"><i style="width:' + pct + '%"></i></div>'
    + '<p class="small muted">Ogni giorno di test completato in cui accedi a IronBlind ti dà +1 Luna (massimo 14 per scambio). Con ' + MOON_COST + ' Lune sblocchi uno slot extra.</p>'
    + '<p class="small muted">Non c\'è un limite alle Lune che puoi tenere. Puoi usarle anche per offrire una ricompensa ai tester della tua app, dalla scheda dell\'app.</p>'
    + (rwReserve() > 0 ? '<p class="small muted"><span>Lune promesse come ricompensa:</span> <b>' + rwReserve() + '</b></p>' : '')
    + (can ? '<div><button type="button" class="btn primary" data-act="moonRedeem">Usa ' + MOON_COST + ' Lune per sbloccare uno Slot Extra</button></div>'
      : (bal >= MOON_COST ? '<p class="small muted">Hai già il massimo di slot extra.</p>' : '')) + '</div>';
}
/* ---------- Slot extra: Lune, inviti o pagamento ---------- */
function closeSlot() { const m = $('#slotm'); if (m) m.remove(); document.removeEventListener('keydown', slotKey); }
function slotKey(e) { if (e.key === 'Escape') closeSlot(); }
function openSlot() {
  closeSlot();
  const u = S.users.get(me) || {}; const bal = moonBalance(u); const code = esc(me);
  const optA = '<div class="step"><h3>🌕 Con le Lune (gratis)</h3><p class="small muted">Ogni giorno di test completato in cui accedi a IronBlind = +1 Luna. Hai ' + moonLabel(bal) + ': servono ' + MOON_COST + '.</p>'
    + (bal >= MOON_COST ? '<div><button type="button" class="btn primary" data-act="moonRedeem">Usa ' + MOON_COST + ' Lune per sbloccare uno Slot Extra</button></div>'
      : '<div class="bar"><i style="width:' + Math.round(bal / MOON_COST * 100) + '%"></i></div><p class="small muted">Te ne mancano ' + (MOON_COST - bal) + '.</p>') + '</div>';
  const optI = '<div class="step"><h3>👥 Invita un amico (gratis)</h3><p class="small muted">Quando si registra con il tuo link e pubblica la sua prima app, ricevi ' + INVITE_MOONS + ' 🌙: bastano per uno slot extra.</p><div><button type="button" class="btn" data-act="invite">Invita un amico</button></div></div>';
  const optB = !PAYPAL_ME ? '' : '<div class="step"><h3>⚡ Subito: ' + SLOT_PRICE + '</h3>'
    + '<p class="small muted">Paga con PayPal e scrivi nella nota il tuo codice. Dopo la verifica, di solito entro 24 ore, lo slot si sblocca da solo.</p>'
    + '<div class="box"><span class="small muted">Il tuo codice</span><code class="small" style="overflow-wrap:anywhere">' + code + '</code><div><button type="button" class="btn sm" data-act="copy" data-text="' + code + '" data-msg="Codice copiato">Copia codice</button></div></div>'
    + '<a class="btn primary" style="text-align:center;text-decoration:none" target="_blank" rel="noopener noreferrer" href="' + esc(payUrl()) + '">Paga ' + SLOT_PRICE + ' con PayPal</a>'
    + (S.slotReq ? '<p class="small"><b>Richiesta già inviata:</b> stiamo verificando il pagamento.</p>' : '')
    + '<label for="slot-payer">Nome o email usati su PayPal<input id="slot-payer" maxlength="100" placeholder="Facoltativo, aiuta a trovare il pagamento"></label>'
    + '<div><button type="button" class="btn" data-act="slotPaid">Ho pagato, avvisa</button></div></div>';
  const bg = document.createElement('div'); bg.id = 'slotm'; bg.className = 'modal-bg';
  bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="slot-t"><div class="row between"><h2 id="slot-t">Slot app extra</h2><button type="button" class="btn ghost sm" data-act="slotClose" aria-label="Chiudi">✕</button></div>'
    + '<p>Hai usato lo slot gratuito. Per far testare un\'altra app scegli una strada:</p>' + optA + optI + optB + '</div>';
  bg.addEventListener('click', e => { if (e.target === bg) closeSlot(); });
  document.body.appendChild(bg); document.addEventListener('keydown', slotKey);
  const cb = bg.querySelector('[data-act="slotClose"]'); if (cb) cb.focus();
}
/* ---------- Descrizione per la vetrina (pdesc), modificabile dalla card ---------- */
function closePdesc() { const m = $('#pdescm'); if (m) m.remove(); }
function openPdesc(aid) {
  closePdesc(); const a = pubAppsOf(me).find(x => x.id === aid); if (!a) return;
  const bg = document.createElement('div'); bg.id = 'pdescm'; bg.className = 'modal-bg'; bg.dataset.a = aid;
  bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="pd-t"><div class="row between"><h2 id="pd-t">✍️ Descrizione per la vetrina</h2><button type="button" class="btn ghost sm" data-act="pdescClose" aria-label="Chiudi">✕</button></div>'
    + '<p class="small muted">Racconta cosa fa l\'app a chi la scopre in Recensioni. Le istruzioni per i tester non vanno qui.</p>'
    + '<label for="pd-t2">Descrizione<textarea id="pd-t2" rows="4" maxlength="200" placeholder="Es. Appunti con disegni a mano libera, senza pubblicità.">' + esc(a.pdesc || '') + '</textarea><span class="field-note" id="c-pd-t2">' + (a.pdesc || '').length + '/200</span></label>'
    + '<div id="pd-e" class="small" role="alert"></div>'
    + '<button type="button" class="btn primary" data-act="pdescSave">Salva descrizione</button><button type="button" class="btn" data-act="pdescClose">Annulla</button></div>';
  bg.addEventListener('click', e => { if (e.target === bg) closePdesc(); });
  document.body.appendChild(bg); const t = $('#pd-t2'); if (t) t.focus();
}
async function pdescSave() {
  const bg = $('#pdescm'); if (!bg) return; const aid = bg.dataset.a, v = ($('#pd-t2').value || '').trim().slice(0, 200), er = t => { const e = $('#pd-e'); if (e) e.textContent = t; };
  const a = pubAppsOf(me).find(x => x.id === aid); if (!a) { er('App non trovata.'); return; }
  if (!v) { er('Scrivi una breve descrizione.'); return; }
  try {
    if (a.kept) await updateDoc(doc(db, 'showcase', me + '_' + aid), { pdesc: v });
    else await updateDoc(doc(db, 'users', me), aid === 'main' ? { 'app.pdesc': v } : { ['extra.' + aid + '.pdesc']: v });
  } catch (e) { er('Non riuscito: riprova tra poco.'); throw e; }
  closePdesc(); toast('Descrizione salvata.');
}
/* ---------- In evidenza: Lune impegnate per 7 giorni ---------- */
function closeBoost() { const m = $('#boostm'); if (m) m.remove(); document.removeEventListener('keydown', boostKey); }
function boostKey(e) { if (e.key === 'Escape') closeBoost(); }
function openBoost(aid) {
  closeBoost();
  const u = S.users.get(me) || {}, bal = moonBalance(u), cur = boostOf(me, aid), old = cur && cur.d ? cur.d : '';
  const rk = () => {
    const v = Math.max(0, Math.floor(+($('#bo-m') || {}).value || 0)), f = boostInfo(aid), r = $('#bo-r'), k = $('#bo-rk'), a = $('#bo-af'); if (r) r.textContent = bal - v;
    const st = cur ? 0 : boostStart(me + '_' + aid), now = Date.now();
    if (k) k.innerHTML = '<span>' + (f.run ? 'La tua app è in evidenza: ' + Math.max(1, f.pos) + 'ª posizione con ' + cur.m + ' 🌙.' : f.wait ? 'Il tuo slot è prenotato e parte tra ' + fmtLeft(cur.at - now) + '.' : 'La tua app non è ancora in evidenza.') + '</span>'
      + '<span>' + (cur ? 'Aggiungendo Lune sali in classifica. La durata dello slot non cambia.' : st === null || st > now + BOOST_MS ? 'Gli slot sono tutti prenotati: riprova tra qualche giorno.' : st > now + 6e4 ? 'I ' + BOOST_SLOTS + ' slot sono pieni: ne prenoti uno che parte tra ' + fmtLeft(st - now) + ' e dura ' + BOOST_DAYS + ' giorni.' : 'C\'è uno slot libero: parti subito e resti in evidenza per ' + BOOST_DAYS + ' giorni.') + '</span>';
    if (a) a.textContent = 'Minimo ' + BOOST_MIN + '. Con questo impegno arrivi a ' + ((cur ? cur.m : 0) + v) + ' 🌙 totali.';
  };
  const bg = document.createElement('div'); bg.id = 'boostm'; bg.className = 'modal-bg'; bg.dataset.a = aid;
  bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="boost-t"><div class="row between"><h2 id="boost-t">🚀 Metti in evidenza</h2><button type="button" class="btn ghost sm" data-act="boostClose" aria-label="Chiudi">✕</button></div>'
    + '<div class="rnote"><b>Più visibilità per la tua app.</b> Impegna delle Lune: la tua app entra nella fascia «In evidenza» di Recensioni per ' + BOOST_DAYS + ' giorni. Ci sono ' + BOOST_SLOTS + ' slot: se sono pieni prenoti il primo che si libera e nessuno viene superato prima della fine della sua settimana. Le Lune impegnate non vengono restituite.</div>'
    + '<div class="rank" id="bo-rk"></div>'
    + '<label for="bo-m">Lune da impegnare<input id="bo-m" type="number" inputmode="numeric" min="' + BOOST_MIN + '" step="1" value="' + BOOST_MIN + '"></label>'
    + '<p class="small muted" id="bo-af"></p>'
    + '<label for="bo-d">Breve descrizione<textarea id="bo-d" rows="2" maxlength="100" placeholder="Es. Appunti con disegni a mano libera, senza pubblicità.">' + esc(old) + '</textarea></label>'
    + '<div class="row between"><span class="small">Lune disponibili</span><b>' + bal + '</b></div>'
    + '<div class="row between"><span class="small">Dopo l\'impegno</span><b id="bo-r"></b></div>'
    + '<div class="rwarn"><b>⚠️ Le Lune impegnate andranno perse.</b></div>'
    + '<div id="bo-e" class="small" role="alert"></div>'
    + '<button type="button" class="btn gold" data-act="boostGo">🚀 Conferma e impegna le Lune</button>'
    + '<button type="button" class="btn" data-act="boostClose">Annulla</button></div>';
  bg.addEventListener('click', e => { if (e.target === bg) closeBoost(); });
  bg.addEventListener('input', rk);
  document.body.appendChild(bg); document.addEventListener('keydown', boostKey); rk();
  const mi = $('#bo-m'); if (mi) mi.focus();
}
async function boostGo() {
  const bg = $('#boostm'); if (!bg) return; const aid = bg.dataset.a, u = S.users.get(me); const er = t => { const e = $('#bo-e'); if (e) e.textContent = t; };
  if (!u || !pubAppsOf(me).some(a => a.id === aid)) { er('App non trovata in vetrina.'); return; }
  const v = Math.floor(+$('#bo-m').value || 0), d = $('#bo-d').value.trim().slice(0, 100);
  if (v < BOOST_MIN) { er('Impegna almeno ' + BOOST_MIN + ' Lune.'); return; }
  if (v > moonBalance(u)) { er('Non hai abbastanza Lune.'); return; }
  if (!d) { er('Scrivi una breve descrizione.'); return; }
  const cur = boostOf(me, aid), bt = writeBatch(db), now = Date.now(); let at, end;
  if (cur) {
    /* Aggiungere Lune non cambia né l'inizio né la fine dello slot. Se la scadenza tecnica è passata le regole ripartirebbero da zero: si aspetta il prossimo slot. */
    if (cur.until <= now + 6e4) { er('Questo slot sta per finire: potrai aggiungere Lune con il prossimo.'); return; }
    at = +cur.at || now; end = bEnd(cur);
  } else {
    at = boostStart(me + '_' + aid);
    if (at === null || at > now + BOOST_MS) { er('Gli slot sono tutti prenotati: riprova tra qualche giorno.'); return; }
    end = at + BOOST_MS;
  }
  bt.set(doc(db, 'boosts', me + '_' + aid), { uid: me, id: aid, m: (cur ? cur.m : 0) + v, until: Math.min(end, now + BOOST_MS), d, at });
  bt.update(doc(db, 'users', me), { moonsBoost: moonsBoostOf(u) + v, moons: moonBase(u) });
  try { await bt.commit(); } catch (e) { er('Non riuscito: riprova tra poco.'); throw e; }
  closeBoost(); toast(cur ? 'Lune aggiunte!' : at > now + 6e4 ? 'Slot prenotato!' : 'App in evidenza per ' + BOOST_DAYS + ' giorni!');
}
/* Aggiunge uno slot pagato all'utente e toglie la sua richiesta, se c'è. */
async function grantSlot(uid) {
  const cur = await getDoc(doc(db, 'paid', uid)); const n = Math.min(MAX_EXTRA, ((cur.exists() && cur.data().slots) || 0) + 1);
  await setDoc(doc(db, 'paid', uid), { slots: n });
  try { await deleteDoc(doc(db, 'slotRequests', uid)); } catch (e) { /* nessuna richiesta */ }
  return n;
}
/* Proprietario (fisso) e amministratori nominati dal proprietario (documenti in «admins», id = email in minuscolo). */
const isOwner = () => !!(auth && auth.currentUser && auth.currentUser.email === ADMIN_EMAIL && auth.currentUser.emailVerified);
const isAdminUser = () => isOwner() || !!(S.adm && auth && auth.currentUser && auth.currentUser.emailVerified);
function adminsBox() {
  if (!isOwner()) return '';
  const l = []; (S.admins || new Map()).forEach((r, em) => l.push([em, r]));
  l.sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
  return '<section class="card"><h3>Amministratori (solo tu)</h3><p class="small muted">Chi nomini può moderare la vetrina e gli scambi fermi. Solo tu gestisci pagamenti e slot e nomini altri amministratori. La persona deve accedere con quell\'account Google, con email verificata.</p>'
    + '<label for="adm-mail">Email Google<input id="adm-mail" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="nome@gmail.com"></label><div><button type="button" class="btn primary sm" data-act="admAdd">Nomina amministratore</button></div>'
    + (l.length ? l.map(x => '<div class="box"><div class="row between"><b style="overflow-wrap:anywhere">' + esc(x[0]) + '</b><button type="button" class="btn ghost sm" data-act="admDel" data-id="' + esc(x[0]) + '">Revoca</button></div><span class="small muted">Nominato il ' + fmtD(x[1].at || Date.now()) + '</span></div>').join('') : '<p class="small muted">Nessun altro amministratore.</p>') + '</section>';
}
/* Utenti bloccati (solo proprietario): non possono più creare profilo né scambi. Blocco per identificativo dell'account. */
function blockedBox() {
  if (!isOwner()) return '';
  const l = []; (S.blk || new Map()).forEach((r, uid) => l.push([uid, r]));
  l.sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  return '<section class="card"><h3>Utenti bloccati (solo tu)</h3><p class="small muted">Per bloccare qualcuno apri il suo profilo e tocca «Blocca ed elimina».</p>'
    + (l.length ? l.map(x => '<div class="box"><div class="row between"><b style="overflow-wrap:anywhere">' + esc(x[1].name || 'Utente') + '</b><button type="button" class="btn ghost sm" data-act="blkDel" data-id="' + esc(x[0]) + '">Sblocca</button></div><span class="small muted">Bloccato il ' + fmtD(x[1].at || Date.now()) + (x[1].why ? ' · ' + esc(x[1].why) : '') + '</span></div>').join('') : '<p class="small muted">Nessun utente bloccato.</p>') + '</section>';
}
async function blockUser(uid, why) {
  const nm = String(nameOf(uid) || 'Utente').slice(0, 60);
  await setDoc(doc(db, 'blocked', uid), { at: Date.now(), by: me, name: nm, why: String(why || '').slice(0, 200) });
  const step = async f => { try { await f(); } catch (e) { /* si prosegue: il blocco è già attivo */ } };
  await step(async () => { const bt = writeBatch(db); [...S.showcase.keys()].filter(k => k.startsWith(uid + '_')).forEach(k => bt.delete(doc(db, 'showcase', k))); [...S.boosts.keys()].filter(k => k.startsWith(uid + '_')).forEach(k => bt.delete(doc(db, 'boosts', k))); await bt.commit(); });
  await step(async () => {
    for (const f of ['a', 'b']) {
      const sn = await getDocs(query(collection(db, 'swaps'), where(f, '==', uid)));
      const act = sn.docs.filter(d => d.data().status === 'active');
      for (let i = 0; i < act.length; i += 100) { const bt = writeBatch(db); act.slice(i, i + 100).forEach(d => bt.update(doc(db, 'swaps', d.id), { status: 'declined' })); await bt.commit(); }
    }
  });
  await step(() => deleteDoc(doc(db, 'qa', uid)));
  await step(() => deleteDoc(doc(db, 'userPrivate', uid)));
  await step(() => deleteDoc(doc(db, 'users', uid)));
}
function adminBox() {
  if (!isAdminUser()) return '';
  if (!isOwner()) return staleBox() + reportsBox();
  const l = []; S.reqs.forEach((r, uid) => l.push([uid, r]));
  l.sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
  const byCode = '<div class="box"><b>Sblocca con il codice</b><p class="small muted">Se hai ricevuto un pagamento ma non c\'è la richiesta, incolla qui il codice scritto nel messaggio di PayPal.</p><label for="adm-code">Codice utente<input id="adm-code" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Incolla il codice"></label><div><button type="button" class="btn primary sm" data-act="adminGrantCode">Sblocca +1 slot</button></div></div>';
  return '<section class="card"><h3>Richieste slot (solo tu)</h3>' + byCode + (l.length ? l.map(x => '<div class="box"><div class="row between"><b>' + esc(nameOf(x[0])) + '</b><span class="small muted">' + fmtD(x[1].at || Date.now()) + '</span></div><p class="small">PayPal: ' + esc(x[1].payer || 'non indicato') + '</p><code class="small" style="overflow-wrap:anywhere">' + esc(x[0]) + '</code><div class="row"><button type="button" class="btn primary sm" data-act="adminGrant" data-id="' + esc(x[0]) + '">Sblocca +1 slot</button><button type="button" class="btn ghost sm" data-act="adminDrop" data-id="' + esc(x[0]) + '">Elimina richiesta</button></div></div>').join('') : '<p class="small muted">Nessuna richiesta in attesa.</p>') + '</section>' + adminsBox() + blockedBox() + staleBox() + reportsBox();
}
/* Scambi fermi: solo il proprietario del sito. Si annullano e si cancellano gli screenshot. */
const lastAct = s => Math.max(s.createdAt || 0, s.acceptedAt || 0, ms(s.start && s.start[s.a]), ms(s.start && s.start[s.b]));
function staleBox() {
  let h = '<section class="card"><h3>Scambi fermi (admin)</h3><p class="small muted">Scambi attivi senza novità da molti giorni. Annullandoli si cancellano anche gli screenshot di installazione.</p>'
    + '<div class="row"><label for="st-days" style="flex:1">Giorni di fermo<input id="st-days" type="number" min="1" max="365" value="' + S.staleDays + '"></label><button type="button" class="btn sm" data-act="adminStale">Cerca</button></div>';
  if (S.stale) {
    if (!S.stale.length) h += '<p class="small muted">Nessuno scambio fermo.</p>';
    else h += S.stale.map(x => { const an = (x.s.apps && x.s.apps[x.s.a] && x.s.apps[x.s.a].name) || 'App', bn = (x.s.apps && x.s.apps[x.s.b] && x.s.apps[x.s.b].name) || 'App'; const d = Math.floor((Date.now() - lastAct(x.s)) / DAY);
      return '<div class="box"><b>' + esc(nameOf(x.s.a)) + ' (' + esc(an) + ') ⇄ ' + esc(nameOf(x.s.b)) + ' (' + esc(bn) + ')</b><p class="small muted">Fermo da ' + d + ' giorni</p><div class="row"><button type="button" class="btn primary sm" data-act="adminStaleOne" data-id="' + esc(x.id) + '">Annulla scambio e cancella foto</button><button type="button" class="btn ghost sm" data-act="adminProofOnly" data-id="' + esc(x.id) + '">Cancella solo la foto</button></div></div>'; }).join('')
      + '<div><button type="button" class="btn primary sm" data-act="adminStaleAll">Annulla tutti (' + S.stale.length + ') e cancella le foto</button></div>';
  }
  return h + '</section>';
}
function reportsBox() {
  const g = new Map(); S.reports.forEach(r => { const k = r.uid + '_' + r.aid; const e = g.get(k) || { uid: r.uid, aid: r.aid, n: 0 }; e.n++; g.set(k, e); });
  if (!g.size && !S.hidden.size) return '';
  const nm = (uid, aid) => { if (aid === 'qa') return 'Profilo QA · ' + nameOf(uid); if (aid === 'chat') return 'Chat QA · ' + nameOf(uid); const a = appOf(uid, aid) || keptOf(uid).find(x => x.id === aid); return (a ? a.name : 'App') + ' · ' + nameOf(uid); };
  let h = '<section class="card"><h3>Vetrina: segnalazioni (admin)</h3>';
  g.forEach((e, k) => { const a = appOf(e.uid, e.aid); h += '<div class="box"><div class="row between"><b>' + esc(nm(e.uid, e.aid)) + '</b><span class="small muted">' + e.n + (e.n === 1 ? ' segnalazione' : ' segnalazioni') + '</span></div>' + (a && a.store ? '<p class="small" style="overflow-wrap:anywhere"><a href="' + esc(a.store) + '" target="_blank" rel="noopener noreferrer">' + esc(a.store) + '</a></p>' : '') + '<div class="row"><button type="button" class="btn primary sm" data-act="hideApp" data-k="' + esc(k) + '">Togli dalla vetrina</button><button type="button" class="btn ghost sm" data-act="dropReports" data-k="' + esc(k) + '">Ignora</button></div></div>'; });
  if (S.hidden.size) { h += '<p class="small muted">Tolte dalla vetrina</p>'; S.hidden.forEach(k => { const i = k.lastIndexOf('_'); h += '<div class="box"><div class="row between"><b>' + esc(nm(k.slice(0, i), k.slice(i + 1))) + '</b><button type="button" class="btn ghost sm" data-act="unhideApp" data-k="' + esc(k) + '">Rimetti in vetrina</button></div></div>'; }); }
  return h + '</section>';
}
/* ---------- Tester QA a pagamento: bacheca di soli contatti. Nessun pagamento, importo o accordo viene salvato. ---------- */
const QA_SK = { c14: 'Closed test 14 giorni', opt: 'Opt-in giornaliero', bug: 'Log e crash report', ux: 'UX walkthrough', fb: 'Feedback scritto', pwa: 'Test PWA e siti', xb: 'Cross-browser' };
const QA_PL = { and: 'Android', ios: 'iOS', web: 'Web' };
const qaf = () => S.qaf || (S.qaf = { v: 'find', q: '', f: 'all', cty: '' });
const qaSaved = () => (S.qa && S.qa.get(me)) || null;
const qaVal = k => { const d = S.qaDraft; if (d && k in d) return d[k]; const q = qaSaved(); if (q && k in q) return q[k]; return k === 'plat' || k === 'sk' ? [] : k === 'slots' ? 1 : k === 'ok' ? false : ''; };
const qaShown = uid => !!(S.qa && S.qa.has(uid) && S.users.has(uid) && !S.hidden.has(uid + '_qa'));
function qaRep(uid) { let n = 0, sum = 0, done = 0; S.fb.forEach(f => { if (f.to === uid && fbPub(f)) { n++; sum += f.stars || 0; } if (f.from === uid) done++; }); return { n, avg: n ? sum / n : 0, done }; }
const qaAv = (uid, q) => '<span class="qav">' + (q && typeof q.icon === 'string' && q.icon.length <= ICO_MAX && ICO_RE.test(q.icon) ? '<img alt="" src="' + q.icon + '">' : '<span aria-hidden="true">' + esc((nameOf(uid)[0] || '?').toUpperCase()) + '</span>') + '</span>';
function qaCard(uid, q) {
  const u = S.users.get(uid) || {}, rp = qaRep(uid), own = uid === me;
  const devs = String(q.dev || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean).slice(0, 6);
  const sl = +q.slots > 0 ? '<span class="qaav ok"><i aria-hidden="true">●</i> <span>' + (q.slots === 1 ? '1 slot libero' : q.slots + ' slot liberi') + '</span></span>' : '<span class="qaav"><span>Non disponibile</span></span>';
  return '<article class="card qacard"><div class="row" style="gap:10px;flex-wrap:nowrap">' + qaAv(uid, q) + '<div style="min-width:0"><div class="qaname">' + esc(nameOf(uid)) + (own ? ' <span class="pill">Il tuo profilo</span>' : '') + '</div>'
    + '<div class="small muted qam">' + (u.country ? '<span>' + esc(u.country) + '</span><span aria-hidden="true">·</span>' : '') + (rp.n ? '<span class="qastar">★ ' + rp.avg.toFixed(1) + '</span>' : '<span>Nuovo</span>') + '<span aria-hidden="true">·</span><span>' + rp.done + ' test completati</span></div></div></div>'
    + '<div class="qatags">' + (q.plat || []).map(k => QA_PL[k] ? '<span class="qat">' + QA_PL[k] + '</span>' : '').join('') + devs.map(d => '<span class="qat">' + esc(d.slice(0, 40)) + '</span>').join('') + (q.sk || []).map(k => QA_SK[k] ? '<span class="qat s">' + QA_SK[k] + '</span>' : '').join('') + '</div>'
    + '<div class="row between">' + (q.rate ? '<span class="qafee">' + esc(q.rate) + '</span>' : '<span class="qafee"><span>Su accordo</span></span>') + sl + '</div>'
    + (q.bio ? '<p class="desc">' + esc(q.bio) + '</p>' : '')
    + (own ? '' : '<button type="button" class="btn primary qacta" data-act="qaChat" data-id="' + esc(uid) + '"><span>Scrivi su IronBlind</span><small>Chat interna, foto incluse</small></button>')
    + (own ? '' : '<div><button type="button" class="qarep" data-act="qaRep" data-id="' + esc(uid) + '">Segnala</button></div>') + '</article>';
}
function qaItems() {
  const f = qaf(), t = (f.q || '').trim().toLowerCase(), l = [];
  (S.qa || new Map()).forEach((q, uid) => {
    if (!qaShown(uid)) return;
    const u = S.users.get(uid) || {};
    if ((f.f === 'and' || f.f === 'ios' || f.f === 'web') && (q.plat || []).indexOf(f.f) < 0) return;
    if (f.f === 'd14' && (q.sk || []).indexOf('c14') < 0) return;
    if (f.f === 'cty' && u.country !== f.cty) return;
    if (t) {
      const hay = [nameOf(uid), u.country || '', q.dev || '', q.rate || ''].concat((q.sk || []).map(k => QA_SK[k] + ' ' + tr(QA_SK[k])), (q.plat || []).map(k => QA_PL[k])).join(' ').toLowerCase();
      if (hay.indexOf(t) < 0) return;
    }
    l.push([uid, q]);
  });
  l.sort((a, b) => ((+b[1].slots > 0) - (+a[1].slots > 0)) || (qaRep(b[0]).done - qaRep(a[0]).done) || ((b[1].at || 0) - (a[1].at || 0)));
  return l.length ? l.map(x => qaCard(x[0], x[1])).join('') : '<div class="empty"><p class="muted">Nessun tester trovato.</p></div>';
}
function qaForm() {
  const chk = (id, key, v, label) => '<label class="check" for="' + id + '"><input type="checkbox" id="' + id + '" data-qa="' + key + '" data-v="' + v + '"' + (qaVal(key).indexOf(v) > -1 ? ' checked' : '') + '><span>' + label + '</span></label>';
  const saved = qaSaved(), ic = qaVal('icon');
  return '<form id="qf" class="card qaform" autocomplete="off" novalidate><h3>Il tuo profilo QA</h3>'
    + (S.users.get(me) ? '' : '<div class="banner">Completa prima il tuo profilo nella sezione Profilo.</div>')
    + '<div class="lab-ic"><span class="lab-t">Immagine (facoltativa)</span><div class="icrow"><span id="qa-pv">' + qaAv(me, { icon: ic }) + '</span><div class="icbtns"><label class="btn ghost sm" for="qa-ico">Scegli immagine</label><button type="button" class="btn ghost sm" id="qa-rm" data-act="qaIcoRm"' + (ic ? '' : ' hidden') + '>Rimuovi</button></div></div><input type="file" id="qa-ico" class="ico-in" accept="image/png,image/jpeg,image/webp"><span class="field-note">Se non la metti compare la lettera del tuo nome.</span></div>'
    + '<fieldset class="devs"><legend class="lab-t">Piattaforme</legend>' + Object.keys(QA_PL).map(k => chk('qa-p-' + k, 'plat', k, QA_PL[k])).join('') + '</fieldset>'
    + '<label for="qa-dev">Dispositivi posseduti<input id="qa-dev" data-qa="dev" maxlength="120" value="' + esc(qaVal('dev')) + '" placeholder="Pixel 8 (Android 15), iPhone 15 Pro"><span class="field-note">Separali con la virgola.</span></label>'
    + '<fieldset class="devs"><legend class="lab-t">Tipi di test offerti</legend>' + Object.keys(QA_SK).map(k => chk('qa-s-' + k, 'sk', k, QA_SK[k])).join('') + '</fieldset>'
    + '<label for="qa-bio">Breve bio<input id="qa-bio" data-qa="bio" maxlength="120" value="' + esc(qaVal('bio')) + '" placeholder="Una riga su come lavori"></label>'
    + '<label for="qa-slots">Slot liberi<input id="qa-slots" data-qa="slots" type="number" inputmode="numeric" min="0" max="20" value="' + esc(String(qaVal('slots'))) + '"></label>'
    + '<label for="qa-rate">Tariffa indicativa (facoltativa, testo libero)<input id="qa-rate" data-qa="rate" maxlength="60" value="' + esc(qaVal('rate')) + '" placeholder="~€15 / test, su accordo"><span class="field-note">Solo un\'indicazione: IronBlind non gestisce pagamenti e non registra accordi.</span></label>'
    + '<div class="qahl"><b>Niente email né link pubblici.</b> I clienti ti scrivono nella chat di IronBlind. Se vuoi, sei tu a condividere un contatto esterno durante la conversazione.</div>'
    + '<label class="check qadec" for="qa-ok"><input type="checkbox" id="qa-ok" data-qa="ok"' + (qaVal('ok') ? ' checked' : '') + '><span>Dichiaro di offrire solo servizi tecnici di QA/test/bug report e nessuna recensione o valutazione a 5 stelle sugli store. Sono consapevole che IronBlind è solo una bacheca e non gestisce pagamenti.</span></label>'
    + '<div><button class="btn primary" type="submit" id="qa-pub"' + (qaVal('ok') ? '' : ' disabled') + '>' + (saved ? 'Aggiorna il profilo' : 'Pubblica il profilo') + '</button></div>'
    + (saved ? '<div><button type="button" class="btn ghost" data-act="qaDel">Elimina il mio profilo QA</button></div>' : '') + '</form>';
}
function qaView() {
  const f = qaf(), cs = []; (S.qa || new Map()).forEach((q, uid) => { const c = (S.users.get(uid) || {}).country; if (qaShown(uid) && c && cs.indexOf(c) < 0) cs.push(c); });
  const chip = (v, label) => '<button type="button" data-act="qaChip" data-v="' + v + '" aria-pressed="' + (f.f === v) + '">' + label + '</button>';
  return '<section class="qahead"><h2>Tester QA a pagamento</h2><p class="small muted">Bacheca di contatti: trova chi offre test, log e bug report.</p></section>'
    + '<div class="qaban" role="note"><b>Bacheca di soli contatti:</b> IronBlind ospita solo i profili. Accordi, test e trattative avvengono direttamente e all\'esterno tra te e il tester. Solo QA e test: nessun incentivo a recensioni sugli store.</div>'
    + '<div class="qapills" role="tablist"><button type="button" role="tab" aria-selected="' + (f.v === 'find') + '" data-act="qaTab" data-v="find">Trova tester</button><button type="button" role="tab" aria-selected="' + (f.v === 'msg') + '" data-act="qaTab" data-v="msg"><span>Messaggi</span>' + (qaUnread() ? '<span class="dot">' + qaUnread() + '</span>' : '') + '</button><button type="button" role="tab" aria-selected="' + (f.v === 'add') + '" data-act="qaTab" data-v="add">Il mio profilo</button></div>'
    + (f.v === 'add' ? qaForm() : f.v === 'msg' ? (f.cid ? qaThread() : qaInbox())
      : '<input id="qa-q" class="qasrch" type="search" autocomplete="off" value="' + esc(f.q) + '" placeholder="Cerca dispositivo, paese o competenza…" aria-label="Cerca dispositivo, paese o competenza">'
        + '<div class="qachips">' + chip('all', 'Tutti') + chip('and', 'Android') + chip('ios', 'iOS') + chip('web', 'Web') + '<button type="button" data-act="qaCty" aria-pressed="' + (f.f === 'cty') + '">' + (f.cty ? esc(f.cty) : 'Paese') + '</button>' + chip('d14', 'Test 14 giorni') + '</div>'
        + '<div id="qa-list" class="stack">' + qaItems() + '</div>');
}
function qaInput(e) {
  const t = e.target; if (!t || !t.id) return;
  if (t.id === 'qa-q') { qaf().q = t.value; const l = $('#qa-list'); if (l) l.innerHTML = qaItems(); return; }
  if (t.id === 'qa-msg') { S.qaTxt = t.value; return; }
  const k = t.dataset && t.dataset.qa; if (!k) return;
  const d = S.qaDraft || (S.qaDraft = {});
  if (k === 'plat' || k === 'sk') { const cur = qaVal(k).slice(), v = t.dataset.v, i = cur.indexOf(v); if (t.checked && i < 0) cur.push(v); if (!t.checked && i > -1) cur.splice(i, 1); d[k] = cur; }
  else if (k === 'ok') { d.ok = t.checked; const b = $('#qa-pub'); if (b) b.disabled = !t.checked; }
  else d[k] = t.value;
}
document.addEventListener('input', qaInput);
document.addEventListener('change', qaInput);
document.addEventListener('change', async e => {
  const t = e.target; if (!t || t.id !== 'qa-ico') return; const f = t.files && t.files[0]; if (!f) return;
  try { const d = await icoPrepare(f); (S.qaDraft || (S.qaDraft = {})).icon = d; const pv = $('#qa-pv'); if (pv) pv.innerHTML = qaAv(me, { icon: d }); const rm = $('#qa-rm'); if (rm) rm.hidden = false; }
  catch (er) { toast(er && er.message === 'type' ? 'Usa un\'immagine PNG, JPG o WebP.' : 'Non riesco a usare questa immagine: provane un\'altra.'); }
  t.value = '';
});
document.addEventListener('submit', async e => {
  if (!e.target || e.target.id !== 'qf') return; e.preventDefault();
  if (busy || !me) return;
  if (!S.users.get(me)) { toast('Completa prima il tuo profilo nella sezione Profilo.'); return; }
  const plat = qaVal('plat');
  if (!plat.length) { toast('Scegli almeno una piattaforma.'); return; }
  if (!qaVal('ok')) { toast('Conferma la dichiarazione per pubblicare.'); return; }
  const d = { uid: me, plat, dev: String(qaVal('dev')).trim().slice(0, 120), sk: qaVal('sk'), bio: String(qaVal('bio')).trim().slice(0, 120), slots: Math.max(0, Math.min(20, Math.floor(+qaVal('slots')) || 0)), rate: String(qaVal('rate')).trim().slice(0, 60), ok: true, at: Date.now() };
  const ic = qaVal('icon'); if (ic && ICO_RE.test(ic) && ic.length <= ICO_MAX) d.icon = ic;
  busy = true;
  try { await setDoc(doc(db, 'qa', me), d); S.qaDraft = null; qaf().v = 'find'; toast('Profilo pubblicato'); } catch (er) { toastErr(er); } finally { busy = false; render(true); }
});
/* ---------- Chat interna con i tester QA (id conversazione = tester_cliente) ---------- */
let qmUnsub = null;
const qaCid = (t, c) => t + '_' + c;
function qaChatList() { const m = new Map(); [S.qct, S.qcc].forEach(x => x && x.forEach((v, k) => m.set(k, v))); return Array.from(m.entries()).map(e => Object.assign({ cid: e[0] }, e[1])).sort((a, b) => (b.at || 0) - (a.at || 0)); }
const qaUnreadC = c => !!c && c.lf !== me && (c.at || 0) > ((c.t === me ? c.rt : c.rc) || 0);
const qaUnread = () => qaChatList().filter(qaUnreadC).length;
const qaTime = at => { const d = new Date(at || 0); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: '2-digit', month: '2-digit' }); };
const qaImgOk = s => typeof s === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(s) && s.length <= 410000;
function qaClose() { if (qmUnsub) { try { qmUnsub(); } catch (e) { /* già chiusa */ } } qmUnsub = null; S.qmsg = null; }
function qaOpenThread(cid) {
  qaClose(); S.qmsg = { cid, list: [] }; S.qaRd = ''; S.qaTxt = ''; S.qaPhoto = null;
  qmUnsub = onSnapshot(collection(db, 'qachats', cid, 'messages'), sn => { S.qmsg = { cid, list: sn.docs.map(d => Object.assign({ id: d.id }, d.data())).sort((a, b) => (a.at || 0) - (b.at || 0)) }; qaPaintMsgs(); qaMarkRead(); }, () => { /* la conversazione comincia al primo messaggio */ });
}
function qaMarkRead() {
  const f = qaf(); if (f.v !== 'msg' || !f.cid || S.tab !== 'qa') return;
  const ch = qaChatList().find(x => x.cid === f.cid); if (!ch || !qaUnreadC(ch) || S.qaRd === f.cid + ch.at) return;
  S.qaRd = f.cid + ch.at; updateDoc(doc(db, 'qachats', f.cid), { [ch.t === me ? 'rt' : 'rc']: Date.now() }).catch(() => { S.qaRd = ''; });
}
function qaMsgsHtml() {
  const l = (S.qmsg && S.qmsg.cid === qaf().cid) ? S.qmsg.list : [];
  return l.length ? l.map(m => '<div class="qm ' + (m.from === me ? 'me' : 'th') + '">' + (qaImgOk(m.img) ? '<img class="qmimg" alt="Foto" src="' + m.img + '">' : '') + (m.text ? '<span>' + esc(m.text) + '</span>' : '') + '<time>' + qaTime(m.at) + '</time></div>').join('') : '<p class="small muted">Scrivi il primo messaggio: presentati e spiega di che test hai bisogno.</p>';
}
function qaPaintMsgs() { const el = $('#qa-msgs'); if (!el) return; el.innerHTML = qaMsgsHtml(); const last = el.lastElementChild; if (last) last.scrollIntoView({ block: 'nearest' }); }
function qaInbox() {
  const l = qaChatList();
  return l.length ? l.map(c => { const o = c.t === me ? c.c : c.t, un = qaUnreadC(c); return '<button type="button" class="qconv' + (un ? ' un' : '') + '" data-act="qaOpen" data-id="' + esc(c.cid) + '">' + qaAv(o, S.qa && S.qa.get(o)) + '<span class="qcb"><span class="qaname">' + esc(nameOf(o)) + '</span><span class="qcl">' + (c.lf === me ? '<span>Tu:</span> ' : '') + '<span>' + esc(c.lt || '') + '</span></span></span><span class="qct"><span class="small muted">' + qaTime(c.at) + '</span>' + (un ? '<span class="dot">!</span>' : '') + '</span></button>'; }).join('')
    : '<div class="empty"><p class="muted">Non hai ancora messaggi. Apri un profilo in Trova tester e tocca «Scrivi su IronBlind».</p></div>';
}
function qaThread() {
  const cid = qaf().cid, p = cid.split('_'), o = p[0] === me ? p[1] : p[0];
  return '<button type="button" class="btn ghost sm" data-act="qaBack">← Tutti i messaggi</button>'
    + '<div class="card"><div class="row" style="gap:10px;flex-wrap:nowrap">' + qaAv(o, S.qa && S.qa.get(o)) + '<div style="min-width:0;flex:1"><div class="qaname">' + esc(nameOf(o)) + '</div><div class="small muted">' + (p[0] === o ? 'Tester QA' : 'Cliente') + '</div></div><button type="button" class="qarep" data-act="qaRepChat" data-id="' + esc(o) + '">Segnala</button></div></div>'
    + '<div class="qaban" role="note">Non inviare dati bancari in chat. IronBlind non gestisce pagamenti né accordi.</div>'
    + '<div id="qa-msgs" class="qchat" role="log" aria-live="polite">' + qaMsgsHtml() + '</div>'
    + (S.qaPhoto ? '<div class="qprev"><img alt="Foto da inviare" src="' + S.qaPhoto + '"><button type="button" class="qcbtn" data-act="qaPhotoRm" aria-label="Togli la foto">✕</button></div>' : '')
    + '<form id="qcf" class="qcomp" autocomplete="off"><button type="button" class="qcbtn" data-act="qaPick" aria-label="Allega foto">📷</button><input id="qa-msg" maxlength="1000" value="' + esc(S.qaTxt || '') + '" placeholder="Scrivi un messaggio…" aria-label="Messaggio"><button type="submit" class="qcbtn go" aria-label="Invia">➤</button></form>'
    + '<p class="small muted">Una foto per messaggio. Le foto vengono ridotte prima dell\'invio.</p>';
}
async function qaSend(cid, text, img) {
  const p = cid.split('_'), ch = qaChatList().find(x => x.cid === cid), now = Date.now(), lt = (text || '📷 Foto').slice(0, 80), cref = doc(db, 'qachats', cid), bt = writeBatch(db);
  if (!ch) bt.set(cref, { t: p[0], c: me, at: now, lt, lf: me, rt: 0, rc: now });
  else bt.update(cref, { at: now, lt, lf: me, [ch.t === me ? 'rt' : 'rc']: now });
  const m = { from: me, text, at: now }; if (img) m.img = img;
  bt.set(doc(collection(db, 'qachats', cid, 'messages')), m);
  await bt.commit();
  if (!ch) qaOpenThread(cid);
}
document.addEventListener('submit', async e => {
  if (!e.target || e.target.id !== 'qcf') return; e.preventDefault();
  const f = qaf(), text = String(S.qaTxt || '').trim().slice(0, 1000), img = S.qaPhoto;
  if (!me || !f.cid || S.qaSending || (!text && !img)) return;
  S.qaSending = true;
  try { await qaSend(f.cid, text, img); S.qaTxt = ''; S.qaPhoto = null; const i = $('#qa-msg'); if (i) i.value = ''; render(true); setTimeout(qaPaintMsgs, 50); }
  catch (er) { toastErr(er); } finally { S.qaSending = false; }
});
{ const qp = document.createElement('input'); qp.type = 'file'; qp.accept = 'image/*'; qp.id = 'qa-photo'; qp.hidden = true; document.body.appendChild(qp); }
document.addEventListener('change', async e => {
  const t = e.target; if (!t || t.id !== 'qa-photo' || !t.files || !t.files[0]) return;
  try { S.qaPhoto = await compressImage(t.files[0]); t.value = ''; render(true); }
  catch (x) { t.value = ''; toast('Non riesco a leggere la foto (' + (x && x.message === 'big' ? 'troppo grande' : 'formato non supportato') + ').'); }
});
const SUPPORT = 'Blinders.NL8993@gmail.com';
function deleteBox() {
  const user = auth && auth.currentUser;
  const hasPw = !!(user && user.providerData.some(p => p.providerId === 'password'));
  const head = '<section class="card"><h3>Account e privacy</h3><p class="small muted">Per informazioni o per segnalare un problema scrivi a <a href="mailto:' + SUPPORT + '">' + SUPPORT + '</a>. Puoi eliminare il tuo account e i tuoi dati in qualsiasi momento.</p>';
  if (!S.delOpen) return head + '<div><button class="btn ghost" data-act="delOpen">Elimina il mio account</button></div></section>';
  return head + '<div class="box"><b>Cosa succede</b>'
    + '<p class="small"><b>Vengono eliminati:</b> profilo, nome dell\'app, email e link di test, messaggi che hai inviato e testo dei feedback che hai scritto.</p>'
    + '<p class="small"><b>Vengono chiusi:</b> gli scambi in corso e le richieste in attesa.</p>'
    + '<p class="small"><b>Restano, in forma anonima:</b> le stelle che hai dato e gli scambi già completati, perché contano per l\'altro sviluppatore. I feedback ricevuti non sono più collegati a nessun profilo.</p>'
    + '<p class="small">L\'operazione non si può annullare.</p></div>'
    + '<label for="del-word">Scrivi ELIMINA per confermare<input id="del-word" autocomplete="off" autocapitalize="characters" placeholder="ELIMINA"></label>'
    + (hasPw ? '<label for="del-pass">La tua password<input id="del-pass" type="password" autocomplete="current-password"></label>' : '<p class="small muted">Ti verrà chiesto di accedere di nuovo con Google per confermare.</p>')
    + '<div class="row"><button class="btn primary" data-act="delGo">Elimina definitivamente</button><button class="btn ghost" data-act="delClose">Annulla</button></div></section>';
}
async function deleteAccount() {
  const user = auth.currentUser; if (!user) return;
  if ((($('#del-word') || {}).value || '').trim().toUpperCase() !== 'ELIMINA') { toast('Scrivi ELIMINA per confermare.'); return; }
  const hasPw = user.providerData.some(p => p.providerId === 'password');
  const pw = (($('#del-pass') || {}).value || '');
  if (hasPw && !pw) { toast('Scrivi la tua password per confermare.'); return; }
  busy = true;
  try {
    // 1. Conferma di nuovo chi sei, richiesto da Firebase per eliminare un account.
    if (hasPw) await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pw));
    else await reauthenticateWithPopup(user, new GoogleAuthProvider());
    await deleteDoc(doc(db, 'qa', me)).catch(() => {}); /* profilo QA a pagamento, se c'è */
    for (const c of qaChatList()) { try { const qm = await getDocs(query(collection(db, 'qachats', c.cid, 'messages'), where('from', '==', me))); for (const d of qm.docs) await deleteDoc(d.ref); } catch (e) { /* già tolti */ } }
    // 2. Chiude gli scambi aperti e toglie i tuoi dati dagli scambi.
    const swaps = []; S.swaps.forEach((sw, sid) => swaps.push([sid, sw]));
    for (const [sid, sw] of swaps) {
      if (sw.status !== 'declined' && !isDone(sw)) await updateDoc(doc(db, 'swaps', sid), { status: 'declined' });
      await deleteDoc(doc(db, 'swaps', sid, 'links', me));
      await deleteDoc(doc(db, 'swaps', sid, 'emails', me));
      await deleteDoc(doc(db, 'swaps', sid, 'proofs', me)).catch(() => {});
      await deleteDoc(doc(db, 'swaps', sid, 'checks', me)).catch(() => {});
      const mine_ = await getDocs(query(collection(db, 'swaps', sid, 'messages'), where('from', '==', me)));
      for (const d of mine_.docs) await deleteDoc(d.ref);
    }
    // 3. Rende anonimi i feedback che hai scritto: restano le stelle, sparisce il testo e il tuo nome.
    const fbs = await getDocs(query(collection(db, 'feedback'), where('from', '==', me)));
    for (const d of fbs.docs) await updateDoc(d.ref, { text: '', from: 'deleted' });
    // 4. Elimina profilo, dati privati e account.
    try { await deleteDoc(doc(db, 'slotRequests', me)); await deleteDoc(doc(db, 'paid', me)); } catch (e) { /* nessuna richiesta da togliere */ }
    for (const a of keptOf(me)) { try { await deleteDoc(doc(db, 'showcase', me + '_' + a.id)); } catch (e) { /* già tolta */ } }
    for (const k of Array.from((S.boosts || new Map()).keys())) if (k.indexOf(me + '_') === 0) { try { await deleteDoc(doc(db, 'boosts', k)); } catch (e) { /* già tolta */ } }
    try { await deleteDoc(doc(db, 'refs', me)); } catch (e) { /* nessun invito da togliere */ }
    try { await deleteDoc(doc(db, 'push', me)); } catch (e) { /* nessun promemoria da togliere */ }
    try { await deleteDoc(doc(db, 'reads', me)); } catch (e) { /* nessuna lettura da togliere */ }
    await deleteDoc(doc(db, 'userPrivate', me));
    await deleteDoc(doc(db, 'users', me));
    try { localStorage.removeItem(seenKey()); } catch (e) { /* nessuna memoria locale */ }
    await deleteUser(user);
    toast('Account eliminato.');
  } catch (e) {
    if (e && e.code && String(e.code).indexOf('auth/') === 0) { if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') authErr(e); }
    else toastErr(e);
  } finally { busy = false; if (me) render(true); }
}
function swapAppPicker(s, o) {
  if (s.status !== 'proposed' || s.a !== me) return '';
  const cur = aidOf(s, me), oA = aidOf(s, o);
  const opts = appsOf(me).filter(m => m.id === cur || (canTest(o, me, m.id) && canTest(me, o, oA) && !pairOpen(o, m.id, oA)));
  if (opts.length < 2) return '';
  return '<label for="swapapp">Cambia app<select id="swapapp" data-sid="' + esc(s.id) + '">' + opts.map(m => '<option value="' + esc(m.id) + '"' + (m.id === cur ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('') + '</select></label>';
}
async function changeSwapApp(sid, mA) {
  const s = S.swaps.get(sid); if (!s || s.status !== 'proposed' || s.a !== me || busy) return;
  const o = s.b, mineA = appOf(me, mA); if (!mineA) return;
  const ac = accessDoc(mA);
  if (ac.err) { toast(ac.err); render(true); return; }
  busy = true;
  try {
    const apps = Object.assign({}, s.apps); apps[me] = { name: mineA.name };
    const appIds = Object.assign({}, s.appIds || {}); appIds[me] = mA; appIds[o] = aidOf(s, o);
    await updateDoc(doc(db, 'swaps', sid), { apps, appIds });
    await setDoc(doc(db, 'swaps', sid, 'links', me), ac.doc);
    toast('App aggiornata');
  } catch (e) { toastErr(e); } finally { busy = false; render(true); }
}
function rwInfo(s, o) {
  const g = rwOf(s, o), p = rwOf(s, me); if (!g && !p) return '';
  const row = (t, n, done) => '<div class="rwrow"><span class="small">🌙 <span>' + t + '</span> <b>+' + n + ' 🌙</b></span><span class="pill ' + (done ? 'ok' : '') + '">' + (done ? 'Pagata' : 'Al completamento') + '</span></div>';
  return (g ? row('Ricompensa per il tuo test:', g, !!(s.fb && s.fb[me])) : '') + (p ? row('Ricompensa che offri a ' + nameOf(o) + ':', p, !!(s.fb && s.fb[o])) : '');
}
/* Feedback su Play: chi offre le Lune chiede un commento scritto nel test chiuso di Google Play; chi testa invia lo screenshot, chi offre conferma. */
function pfBox(s, o) {
  if (s.status !== 'active') return '';
  const id = s.id, ide = esc(id), who = esc(nameOf(o));
  const pm = S.pf && S.pf.get(id + ':' + me), pt = S.pf && S.pf.get(id + ':' + o);
  const started = !!ms(s.start && s.start[o]);
  let h = '';
  /* Io chiedo a lui */
  if (pm) {
    const r = Math.max(0, Math.floor(+pm.rw) || 0), live = pfLive(pm);
    if (pm.st === 'ok') h += '<div class="nt done" role="status"><p class="small">✓ Feedback su Play di ' + who + ' confermato: ' + r + ' 🌙 inviate.</p></div>';
    else if (live && pm.st === 'wait') h += '<div class="nt act" role="alert"><p class="small"><b>Feedback su Play di ' + who + '</b>: controlla che sia un commento inviato nel test chiuso della tua app. Puoi verificarlo anche in Play Console.</p>' + (pm.img ? '<img class="proof" src="' + pm.img + '" alt="Screenshot del feedback">' : '')
      + '<div class="row"><button class="btn primary" data-act="pfOk" data-id="' + ide + '">Confermo: invia ' + r + ' 🌙</button><button class="btn ghost" data-act="pfNo" data-id="' + ide + '">Non lo trovo</button></div></div>';
    else if (live) h += '<div class="nt wait" role="status"><p class="small">' + (pm.st === 'no' ? 'Hai segnalato che non lo trovi: aspetta un nuovo screenshot di ' + who + '.' : 'Richiesta inviata a ' + who + ': ' + r + ' 🌙 bloccate fino alla tua conferma.') + '</p><div><button class="btn ghost" data-act="pfDel" data-id="' + ide + '">Annulla la richiesta</button></div></div>';
    else h += '<div class="nt act" role="status"><p class="small"><b>Richiesta scaduta.</b> Le ' + r + ' 🌙 sono di nuovo libere.</p></div>';
  }
  if (started && !pt && (!pm || (pm.st !== 'ok' && !pfLive(pm)))) {
    h += '<div class="box mini"><p class="small"><b>Vuoi un feedback su Google Play?</b> Offri Lune a ' + who + ' se invia un commento onesto nel test chiuso della tua app. Le Lune restano bloccate finché non confermi il suo screenshot.</p>'
      + '<label for="pf-rw">Lune offerte<input id="pf-rw" type="number" min="1" max="' + PF_MAX + '" inputmode="numeric" value="' + ((pm && pm.rw) || 40) + '"></label>'
      + '<div><button class="btn primary" data-act="pfAsk" data-id="' + ide + '">Invia la richiesta</button></div>'
      + '<p class="small muted">Il feedback deve essere onesto, positivo o negativo: le Lune non dipendono dal voto.</p></div>';
  }
  /* Lui chiede a me */
  if (pt) {
    const r = Math.max(0, Math.floor(+pt.rw) || 0), live = pfLive(pt), draft = S.draftP && S.draftP.id === id ? S.draftP.img : null;
    if (pt.st === 'ok') h += '<div class="nt done" role="status"><p class="small">✓ Feedback su Play confermato da ' + who + ': hai ricevuto ' + r + ' 🌙.</p></div>';
    else if (!live) h += '<div class="nt act" role="status"><p class="small"><b>La richiesta di ' + who + ' è scaduta.</b></p></div>';
    else if (pt.st === 'wait') h += '<div class="nt wait" role="status"><p class="small">Screenshot inviato: aspetta che ' + who + ' confermi il feedback. Poi ricevi ' + r + ' 🌙.</p></div>';
    else h += '<div class="nt act" role="alert"><p class="small"><b>' + who + ' ti offre ' + r + ' 🌙 per un feedback su Google Play.</b></p>'
      + (pt.st === 'no' ? '<p class="small">Non ha trovato il tuo feedback: controlla di averlo inviato e allega un nuovo screenshot.</p>' : '')
      + '<ol class="small"><li>Apri la pagina del test su Google Play.</li><li>Scrivi un commento sincero e invialo allo sviluppatore.</li><li>Fai uno screenshot dell\'invio e allegalo qui.</li></ol>'
      + (draft ? '<img class="proof" src="' + draft + '" alt="Anteprima dello screenshot"><div><button class="btn primary" data-act="sendPf" data-id="' + ide + '">Invia lo screenshot</button></div>' : '')
      + '<button type="button" class="btn' + (draft ? '' : ' primary') + '" style="text-align:center" data-act="pickFile" data-k="pfin">' + (draft ? '📷 Cambia screenshot' : '📷 Allega screenshot') + '</button>'
      + '<p class="small muted">Le Lune arrivano quando ' + who + ' conferma. Conta che il commento sia vero, non il voto.</p></div>';
  }
  return h ? '<div class="step"><h3>📝 Feedback su Play</h3>' + h + '</div>' : '';
}
function swapView(id) {
  const s = S.swaps.get(id) && Object.assign({ id }, S.swaps.get(id));
  const back = '<button class="btn ghost sm back" data-act="back">← Indietro</button>';
  if (!s) return back + '<div class="empty"><h3>Scambio non trovato</h3></div>';
  const o = s.a === me ? s.b : s.a;
  const oApp = (s.apps && s.apps[o]) || {}, mApp = (s.apps && s.apps[me]) || {};
  let h = back + '<div class="card"><div class="row between"><button class="who" data-act="user" data-id="' + esc(o) + '">' + av(o) + '<span class="n">' + esc(nameOf(o)) + '</span></button>' + statusPill(s) + '</div>'
    + rwInfo(s, o)
    + (s.status === 'active' ? (() => { const ls = lastSeen(o); return '<div class="row" style="gap:6px"><span class="small muted">🕒 Ultimo accesso:</span><span class="pill ' + (ls.old ? 'warn' : 'ok') + '">' + ls.t + '</span></div>'; })() : '')
    + '<div class="box mini' + xcls(aidOf(s, o)) + '"><div class="row between"><span class="small muted mono">TU TESTI</span>' + xtag(aidOf(s, o)) + '</div><div class="aprow sm">' + appIc(oApp, 'sm') + '<b>' + esc(oApp.name || 'App') + '</b></div>' + (rwOf(s, o) ? '<div class="small"><span class="rwb in">Guadagna +' + rwOf(s, o) + ' 🌙</span> <span class="muted">' + (s.fb && s.fb[me] ? 'ricevute' : 'dopo i 14 giorni e il feedback') + '</span></div>' : '')
    + (s.status === 'active' ? (S.theirLink === undefined ? '<span class="small muted">Caricamento…</span>' : (S.theirLink ? link(S.theirLink) + openBox(s) : '<span class="small muted">Il link di test non è disponibile.</span>')) : '<span class="small muted">Il link di test si sblocca quando lo scambio viene accettato.</span>') + '</div>'
    + '<div class="box mini' + xcls(aidOf(s, me)) + '"><div class="row between"><span class="small muted mono">LUI TESTA</span>' + xtag(aidOf(s, me)) + '</div><div class="aprow sm">' + appIc(mApp, 'sm') + '<b>' + esc(mApp.name || 'La tua app') + '</b></div>' + (rwOf(s, me) ? '<div class="small"><span class="muted">Tu offri</span> <span class="rwb in">+' + rwOf(s, me) + ' 🌙</span> <span class="muted">' + (s.fb && s.fb[o] ? 'pagate' : 'bloccate fino al suo feedback') + '</span></div>' : '') + swapAppPicker(s, o) + '</div></div>';
  if (s.status === 'proposed') {
    if (s.b === me) return h + '<div class="card"><p>' + (s.prev ? '🔁 ' + esc(nameOf(o)) + ' ti propone di rinnovare il test per altri 14 giorni. Stesse app, email e tester già a posto.' : esc(nameOf(o)) + ' propone di testarsi a vicenda.') + '</p><div class="row"><button class="btn primary" data-act="accept" data-id="' + esc(id) + '">Accetta</button><button class="btn ghost" data-act="decline" data-id="' + esc(id) + '">Rifiuta</button></div></div>';
    return h + '<div class="card"><p>Richiesta inviata. Quando ' + esc(nameOf(o)) + ' accetta si apre la chat.</p><div><button class="btn ghost" data-act="decline" data-id="' + esc(id) + '">Annulla richiesta</button></div></div>';
  }
  const done = isDone(s);
  const mineE = S.myEmail, theirE = S.theirEmail;
  const oLive = appOf(o, aidOf(s, o)), oIos = isLite(oLive), mIos = isLite(appOf(me, aidOf(s, me))), oWeb = isWeb(oLive);
  const oGrp = !!S.theirGroup, mGrp = !!S.myGroup, needMail = (!oGrp && !oIos) || (!mGrp && !mIos), gLoad = S.theirLink === undefined || S.myGroup === undefined;
  let waitMail = false; /* tocca a me condividere la mia email */
  let waitMe = false; /* tocca a me confermare di aver aggiunto l'altro ai tester: lo evidenzio in cima */
  let step1 = '<div class="step"><h3><span class="k">1</span>' + (oGrp || mGrp || !needMail ? 'Accesso dei tester' : 'Scambio delle email') + '</h3>';
  if (oIos && !gLoad) step1 += '<div class="box mini"><p class="small"><b>' + esc(nameOf(o)) + ' ' + (oWeb ? 'usa un sito web.</b> Apri il suo link dal browser e prova l\'app.' : 'usa TestFlight (iOS).</b> Apri il suo link dal tuo iPhone o iPad, installa TestFlight e poi l\'app.') + ' Non serve scambiarsi email né entrare in gruppi.</p></div>';
  if (gLoad) step1 += '<p class="small muted">Caricamento…</p>';
  else {
  if (needMail) {
    if (mineE === undefined || (mineE && theirE === undefined)) {
      step1 += '<p class="small muted">Caricamento…</p>';
    } else if (mineE && theirE) {
      step1 += '<div class="box"><div class="mail"><span class="small muted">La tua</span><code>' + esc(mineE) + '</code></div><div class="mail"><span class="small muted">La sua</span><code>' + esc(theirE) + '</code><button class="btn sm" data-act="copy" data-text="' + esc(theirE) + '">Copia</button></div></div><p class="small muted">Aggiungi la sua email tra i tester della tua app in Play Console e usa il suo link per entrare nel test.</p>';
    } else {
      if (!mineE && S.priv.email) waitMail = true;
      step1 += '<div class="epair"><div class="ewho ' + (mineE ? 'ok' : 'no hot') + '"><span class="ic">' + (mineE ? '✅' : '✉️') + '</span><b>Tu</b><span class="s">' + (mineE ? 'Email condivisa' : 'Da condividere') + '</span></div><div class="ewho no"><span class="ic">⏳</span><b>' + esc(nameOf(o)) + '</b><span class="s">In attesa</span></div></div><p class="erule"><b>Regola:</b> se una delle due email manca, l\'altra non si vede e il test non parte.</p>'
        + '<p class="small muted">' + (mineE ? 'Hai condiviso la tua email. Aspetta che lo faccia anche ' + esc(nameOf(o)) + ' per vedere la sua.' : 'Le email si vedono solo quando le condividete entrambi. La sua si sblocca dopo che hai condiviso la tua.') + '</p>';
      if (!mineE) step1 += S.priv.email ? '<div class="rdy"><span class="rdyt">⚠️ Tocca a te</span><p>Condividi la tua email per sbloccare quella di ' + esc(nameOf(o)) + '.</p><button class="btn primary" data-act="shareEmail" data-id="' + esc(id) + '">✉️ Condividi la mia email</button></div>' : '<div><button class="btn" data-act="tab" data-tab="profile">Aggiungi la tua email nel profilo</button></div>';
    }
  }
  if (oGrp) {
    const jn = !!(s.joined && s.joined[me]);
    step1 += '<div class="box mini"><p class="small"><b>' + esc(nameOf(o)) + ' usa un gruppo Google per i tester.</b> Entra nel gruppo con l\'account Google che usi su Play Store, poi conferma qui.</p>' + (GROUP_RE.test(S.theirGroup) ? '<a href="' + esc(S.theirGroup) + '" target="_blank" rel="noopener noreferrer">Apri il gruppo Google</a>' : '<span class="small muted">Il link del gruppo non è disponibile.</span>')
      + (jn ? '<p class="small"><span class="pill ok">✓ Hai confermato di essere nel gruppo</span></p>' : '<div><button class="btn primary" data-act="joinGroup" data-id="' + esc(id) + '">Sono entrato nel gruppo</button></div>') + '</div>';
  }
  if (mGrp) step1 += (s.joined && s.joined[o]) ? '<p class="small"><span class="pill ok">✓ ' + esc(nameOf(o)) + ' è entrato nel gruppo</span></p>'
    : '<p class="small muted">Aspetta che ' + esc(nameOf(o)) + ' entri nel gruppo Google della tua app. Se il gruppo richiede approvazione, accettalo da Google Gruppi.</p>';
  else if (mIos) step1 += '<p class="small muted">' + (isWeb(appOf(me, aidOf(s, me))) ? 'La tua app è un sito web: ' : 'La tua app è su TestFlight: ') + esc(nameOf(o)) + ' entra dal tuo link pubblico, non devi aggiungere nessuno.</p>';
  else {
    if (!(s.ready && s.ready[me]) && !(mineE && theirE)) step1 += '<div class="box mini"><p class="small">Quando hai aggiunto la sua email tra i tester della tua app in Play Console, confermalo: solo allora ' + esc(nameOf(o)) + ' potrà installare e avviare il test.</p><div><button class="btn" disabled aria-disabled="true">Ho aggiunto la sua email ai tester</button></div></div>';
    else if (!(s.ready && s.ready[me])) { waitMe = true; step1 += '<div class="rdy"><span class="rdyt">⚠️ Tocca a te</span><p>Quando hai aggiunto la sua email tra i tester della tua app in Play Console, confermalo: solo allora ' + esc(nameOf(o)) + ' potrà installare e avviare il test.</p>' + (mineE && theirE ? '<button class="btn primary" data-act="ready" data-id="' + esc(id) + '">✅ Ho aggiunto la sua email ai tester</button>' : '<button class="btn" disabled aria-disabled="true">✅ Ho aggiunto la sua email ai tester</button>') + '</div>'; }
    else step1 += '<p class="small"><span class="pill ok">✓ Hai aggiunto ' + esc(nameOf(o)) + ' ai tester</span></p>';
  }
  }
  step1 += '</div>';
  if (s.prev) { step1 = '<div class="step"><h3><span class="k">1</span>Accesso dei tester</h3><p class="small"><span class="pill ok">✓ Già fatto nel primo test</span></p></div>'; waitMail = false; waitMe = false; }
  const el = elapsed(s, me), oel = elapsed(s, o);
  const pausedMe = el !== null && !(s.conf && s.conf[me]) && !!(S.myProof && proofLive(S.myProof) && S.myProof.st === 'no');
  let step2 = '<div class="step"><h3><span class="k">2</span>Test di 14 giorni</h3>'
    + '<div class="stack" style="gap:6px"><div class="row between"><b class="small">Tu su ' + esc(oApp.name || 'la sua app') + '</b><span class="small mono muted">' + esc(pausedMe ? 'In pausa: nuovo screenshot' : dayLabel(el)) + '</span></div>' + tracker(pausedMe ? null : el) + '</div>'
    + '<div class="stack" style="gap:6px"><div class="row between"><b class="small">Lui su ' + esc(mApp.name || 'la tua app') + '</b><span class="small mono muted">' + esc(dayLabel(oel)) + '</span></div>' + tracker(oel) + '</div>';
  if (el !== null && !done) {
    const mm = swapMoons(s), fl = Math.min(14, Math.floor(el)), lost = fl - mm;
    step2 += '<div class="row" style="gap:6px"><span class="small muted">' + moonLabel(mm) + ' in questo scambio</span>' + (lost > 0 ? '<span class="pill warn">' + lost + (lost === 1 ? ' giorno senza accesso' : ' giorni senza accesso') + '</span>' : '') + '</div>'
      + '<p class="small muted">Apri IronBlind ogni giorno: la Luna del giorno si ottiene solo se quel giorno accedi.</p>';
  }
  const rdy = !!s.prev || (oGrp ? !!(s.joined && s.joined[me]) : (oIos || !!(s.ready && s.ready[o])));
  const draft = S.draft && S.draft.id === id ? S.draft.img : null, saved = S.myProof && proofLive(S.myProof) ? S.myProof.img : null, shown = draft || saved;
  if (el === null) step2 += S.theirLink === undefined || S.myProof === undefined ? '<p class="small muted">Caricamento…</p>' : !S.theirLink
    ? '<p class="small muted">Potrai avviare il test quando avrai il link dell\'app da installare.</p>'
    : (rdy ? '<div class="box mini"><p class="small">' + (oWeb ? 'Per avviare il test allega uno screenshot dell\'app aperta nel browser, con il nome o l\'indirizzo del sito ben visibili.' : oIos ? 'Per avviare il test allega uno screenshot della pagina TestFlight dell\'app, con il pulsante "Apri" e il nome dell\'app ben visibili.' :'Per avviare il test allega uno screenshot della pagina dell\'app su Play Store, con il pulsante "Disinstalla" o "Apri" e il nome dell\'app ben visibili.') + ' Controlla che non mostri notifiche o dati personali: lo vede solo ' + esc(nameOf(o)) + ' e viene cancellato dopo la sua conferma.</p>'
        + (shown ? '<img class="proof" src="' + shown + '" alt="Anteprima dello screenshot">' : '')
        + '<button type="button" class="btn" style="text-align:center" data-act="pickFile" data-k="proofin">' + (shown ? '📷 Cambia screenshot' : '📷 Allega screenshot') + '</button>'
        + (shown ? '<div><button class="btn primary" data-act="startTest" data-id="' + esc(id) + '">Ho installato l\'app, avvia i 14 giorni</button></div>' : '') + '</div>'
      : (oGrp ? '<p class="small muted">Prima di installare entra nel gruppo Google di ' + esc(nameOf(o)) + ' e confermalo nel passo 1: il pulsante di avvio si sblocca dopo la tua conferma.</p>' : '<p class="small muted">Prima di installare aspetta che ' + esc(nameOf(o)) + ' ti aggiunga ai tester di Play Console: il pulsante di avvio si sblocca dopo la sua conferma.</p>'));
  if (S.myProof !== undefined && S.theirProof !== undefined) {
    // Tester: stato della conferma. Proprietario: screenshot da confermare.
    if (el === null) { /* non ho ancora avviato il mio test: niente da mostrare come tester */ }
    else if (s.conf && s.conf[me]) step2 += '<div class="nt done" role="status"><p class="small">✓ Installazione confermata da ' + esc(nameOf(o)) + '</p></div>';
    else if (S.myProof && proofLive(S.myProof) && S.myProof.st === 'no') step2 += '<div class="nt act" role="alert"><p class="small"><b>' + esc(nameOf(o)) + ' non trova la tua installazione.</b> Controlla di aver installato l\'app dal link e allega un nuovo screenshot.</p><p class="small"><b>I 14 giorni ripartono da zero</b> quando invii il nuovo screenshot: finché non lo invii questi giorni non contano.</p>'
      + (draft ? '<img class="proof" src="' + draft + '" alt="Anteprima dello screenshot"><div><button class="btn primary" data-act="sendProof" data-id="' + esc(id) + '">Invia il nuovo screenshot</button></div>' : '')
      + '<button type="button" class="btn' + (draft ? '' : ' primary') + '" style="text-align:center" data-act="pickFile" data-k="proofin">' + (draft ? '📷 Cambia screenshot' : '📷 Allega nuovo screenshot') + '</button></div>';
    else if (S.myProof && proofLive(S.myProof)) step2 += '<div class="nt wait" role="status"><p class="small">Screenshot inviato: aspetta che ' + esc(nameOf(o)) + ' confermi l\'installazione.</p></div>';
    if (!ms(s.start && s.start[o]) && !(S.theirProof && proofLive(S.theirProof))) {
      /* l'altro non ha ancora avviato e non ha caricato nulla: lo dico, invece di restare in silenzio */
      if (s.status === 'active' && (s.prev || (s.ready && s.ready[me]) || isLite(appOf(me, aidOf(s, me))))) step2 += '<div class="nt wait" role="status"><p class="small"><b>' + esc(nameOf(o)) + ' non ha ancora avviato il test.</b> Per avviarlo deve allegare lo screenshot dell\'installazione e premere «Ho installato l\'app, avvia i 14 giorni». Lo screenshot comparirà qui, da confermare.</p><button type="button" class="btn" data-act="goChat">💬 Scrivigli in chat</button></div>';
    }
    else if (!ms(s.start && s.start[o])) step2 += '<div class="nt act" role="alert"><p class="small"><b>Screenshot di ' + esc(nameOf(o)) + '</b>: controlla che l\'app sia installata. (Il suo test non risulta ancora avviato: parte quando confermi.)</p><img class="proof" src="' + S.theirProof.img + '" alt="Screenshot dell\'installazione">'
      + (S.theirProof.st === 'no' ? '<p class="small muted">Hai segnalato che non risulta: aspetta un nuovo screenshot.</p>' : '<div class="row"><button class="btn primary" data-act="proofOk" data-id="' + esc(id) + '">Confermo che ha installato</button><button class="btn ghost" data-act="proofNo" data-id="' + esc(id) + '">Non risulta</button></div>') + '</div>';
    else if (s.conf && s.conf[o]) step2 += '<div class="nt done" role="status"><p class="small">✓ Hai confermato che ' + esc(nameOf(o)) + ' ha installato l\'app</p></div>';
    else if (S.theirProof && proofLive(S.theirProof)) step2 += '<div class="nt act" role="alert"><p class="small"><b>Screenshot di ' + esc(nameOf(o)) + '</b>: controlla che l\'app sia installata.</p><img class="proof" src="' + S.theirProof.img + '" alt="Screenshot dell\'installazione">'
      + (S.theirProof.st === 'no' ? '<p class="small muted">Hai segnalato che non risulta: aspetta un nuovo screenshot.</p>' : '<div class="row"><button class="btn primary" data-act="proofOk" data-id="' + esc(id) + '">Confermo che ha installato</button><button class="btn ghost" data-act="proofNo" data-id="' + esc(id) + '">Non risulta</button></div>') + '</div>';
  }
  /* Prova di utilizzo su richiesta */
  if (S.myCheck !== undefined && S.theirCheck !== undefined && s.status === 'active') {
    const dU = S.draftU && S.draftU.id === id ? S.draftU.img : null, mc = S.myCheck, tc = S.theirCheck;
    if (mc && (mc.st === 'asked' || mc.st === 'no')) {
      step2 += '<div class="nt act" role="alert"><p class="small"><b>' + esc(nameOf(o)) + (mc.st === 'no' ? ' non è convinto della prova.' : ' ti ha chiesto una prova di utilizzo.') + '</b></p><p class="small">Allega uno screenshot dell\'app aperta, con data e ora del telefono ben visibili' + (mc.st === 'asked' ? ' (entro il ' + fmtDT(mc.req + CHECK_HOURS * 36e5) + ').' : '.') + '</p>'
        + (dU ? '<img class="proof" src="' + dU + '" alt="Anteprima dello screenshot"><div><button class="btn primary" data-act="sendUse" data-id="' + esc(id) + '">Invia la prova</button></div>' : '')
        + '<button type="button" class="btn' + (dU ? '' : ' primary') + '" style="text-align:center" data-act="pickFile" data-k="usein">' + (dU ? '📷 Cambia screenshot' : '📷 Allega screenshot') + '</button></div>';
    } else if (mc && mc.st === 'sent') step2 += '<div class="nt wait" role="status"><p class="small">Prova di utilizzo inviata: aspetta che ' + esc(nameOf(o)) + ' la confermi.</p></div>';
    if (ms(s.start && s.start[o]) && !isDone(s)) {
      if (!tc) step2 += '<div class="box mini"><p class="small">Hai un dubbio che ' + esc(nameOf(o)) + ' stia usando la tua app? Puoi chiedere una prova di utilizzo: avrà 24 ore per inviare uno screenshot.</p><div><button class="btn ghost" data-act="askUse" data-id="' + esc(id) + '">Chiedi una prova di utilizzo</button></div></div>';
      else if (tc.st === 'asked') step2 += Date.now() > tc.req + CHECK_HOURS * 36e5
        ? '<div class="nt act" role="alert"><p class="small"><b>Prova non inviata.</b> Il tempo a disposizione è scaduto.</p><div class="row"><button class="btn ghost" data-act="askUse" data-id="' + esc(id) + '">Chiedi di nuovo</button></div></div>'
        : '<div class="nt wait" role="status"><p class="small">Richiesta inviata: ' + esc(nameOf(o)) + ' ha tempo fino al ' + fmtDT(tc.req + CHECK_HOURS * 36e5) + '.</p></div>';
      else if (tc.st === 'sent' && proofLive(tc)) step2 += '<div class="nt act" role="alert"><p class="small"><b>Prova di utilizzo di ' + esc(nameOf(o)) + '</b>: controlla che l\'app sia aperta e che data e ora siano di oggi.</p><img class="proof" src="' + tc.img + '" alt="Screenshot di utilizzo">'
        + '<div class="row"><button class="btn primary" data-act="useOk" data-id="' + esc(id) + '">Confermo che la usa</button><button class="btn ghost" data-act="useNo" data-id="' + esc(id) + '">Non mi convince</button></div></div>';
      else if (tc.st === 'no') step2 += '<p class="small muted">Hai segnalato che la prova non convince: aspetta un nuovo screenshot.</p><div><button class="btn ghost" data-act="askUse" data-id="' + esc(id) + '">Chiedi di nuovo</button></div>';
    }
  }
  step2 += '</div>';
  let step3 = '<div class="step"><h3><span class="k">3</span>Feedback reciproco</h3>';
  if (s.fb && s.fb[me]) step3 += done ? '<p class="small">Hai inviato il tuo feedback. Scambio completato: conta come un tester per entrambi.</p>'
    : '<div class="fbw"><div class="fbt">⏳ Manca il feedback di ' + esc(nameOf(o)) + '</div><p>Hai inviato il tuo. Lo scambio si completa, e le Lune bloccate si sbloccano, solo quando lascia il suo.</p><p>🔒 Il tuo feedback si pubblica insieme al suo' + (S.fb.get(id + '_' + me) ? ', o comunque tra ' + Math.max(1, Math.ceil((S.fb.get(id + '_' + me).at + FB_HOLD - Date.now()) / DAY)) + ' giorni' : '') + '.</p>' + fbProg(true, false) + '<button type="button" class="btn" data-act="goChat">💬 Ricordaglielo in chat</button></div>'
      + (renewOk(s) ? '<p class="small muted">Non vuoi aspettare? Puoi già rinnovare il test o chiudere lo scambio.</p>' : '');
  else if (el !== null && el >= TEST_DAYS) {
    const n = S.star[id] || 0;
    step3 += '<div class="fbw"><div class="fbt">⭐ Tocca a te: lascia il feedback</div>' + (s.fb && s.fb[o] ? '<p>' + esc(nameOf(o)) + ' ha già lasciato il suo. Il tuo serve per completare lo scambio e sbloccare le Lune.</p>' : '<p>I 14 giorni sono completati: il tuo feedback serve per completare lo scambio.</p>') + fbProg(false, !!(s.fb && s.fb[o])) + '</div>';
    step3 += '<p class="small muted">Come ha lavorato ' + esc(nameOf(o)) + ' durante lo scambio?</p><div class="stars ' + (n ? rcls(n) : '') + '" role="group" aria-label="Valutazione">' + [1, 2, 3, 4, 5].map(i => '<button type="button" class="star' + (i <= n ? ' on' : '') + '" data-act="star" data-id="' + esc(id) + '" data-n="' + i + '" aria-label="' + i + ' stelle">★</button>').join('') + '</div>'
      + '<label for="fbtext">Commento<textarea id="fbtext" maxlength="600" placeholder="Puntualità, qualità delle segnalazioni, comunicazione"></textarea></label><div><button class="btn primary" data-act="fb" data-id="' + esc(id) + '">Invia feedback</button></div>';
  } else step3 += '<p class="small muted">Si sblocca dopo 14 giorni di test' + (el === null ? '. Avvia il tuo test per far partire il conteggio.' : ': mancano ' + Math.max(1, Math.ceil(14 - el)) + ' giorni.') + '</p>';
  const rf = S.fb.get(id + '_' + o);
  if (rf && !fbPub(rf)) step3 += '<div class="fbw"><div class="fbt">🔒 ' + esc(nameOf(o)) + ' ha già lasciato il suo feedback</div><p>Lo vedrai dopo aver lasciato il tuo (o comunque tra ' + Math.max(1, Math.ceil((rf.at + FB_HOLD - Date.now()) / DAY)) + ' giorni). I feedback si pubblicano insieme, così nessuno è influenzato dall\'altro.</p></div>';
  else if (rf) step3 += '<div class="fbitem"><b class="small">Feedback di ' + esc(nameOf(o)) + '</b><span class="st ' + rcls(rf.stars) + '">' + stars(rf.stars) + '</span>' + (rf.text ? '<p class="desc">' + esc(rf.text) + '</p>' : '') + '</div>';
  step3 += '</div>';
  const chat = '<div class="step"><h3>Chat</h3><div class="chat"><div id="msgs"></div><form id="cf" class="send" autocomplete="off"><input id="msg" maxlength="200" placeholder="Scrivi a ' + esc(nameOf(o)) + ' (max 200 caratteri)" aria-label="Messaggio, massimo 200 caratteri"><button class="btn primary" type="submit">Invia</button></form></div></div>';
  const closeBox = done ? '' : '<div class="card"><p class="small muted">Se l\'altro non risponde più puoi chiudere lo scambio. La tua app si libera e potrai cambiarla.</p>'
    + (S.confirm === id
      ? '<div class="row"><button class="btn primary" data-act="decline" data-id="' + esc(id) + '">Conferma: chiudi scambio</button><button class="btn ghost" data-act="noClose">Non chiudere</button></div>'
      : '<div><button class="btn ghost" data-act="askClose" data-id="' + esc(id) + '">Chiudi scambio</button></div>') + '</div>';
  const renewCard = renewOk(s) ? '<div class="card"><p class="small">Google chiede altri 14 giorni di test? Rinnova con ' + esc(nameOf(o)) + ': stesse app, senza rifare email e tester.</p><div>' + renewBtn(s, 'primary') + '</div></div>' : '';
  return h + renewCard +(s.status === 'active' && (waitMail || waitMe) ? '<div class="rdyban" role="status">⏳ ' + esc(nameOf(o)) + (waitMail ? ' aspetta la tua email' : ' aspetta la tua conferma') + '</div>' : '') + '<div class="card">' + step1 + step2 + pfBox(s, o) + step3 + chat + '</div>' + closeBox;
}

function authErr(x) {
  const m = {
    'auth/invalid-email': 'L\'email non è valida.',
    'auth/missing-password': 'Scrivi la password.',
    'auth/weak-password': 'La password deve avere almeno 6 caratteri.',
    'auth/email-already-in-use': 'Esiste già un account con questa email. Usa Accedi.',
    'auth/invalid-credential': 'Email o password sbagliate.',
    'auth/wrong-password': 'Email o password sbagliate.',
    'auth/user-not-found': 'Email o password sbagliate.',
    'auth/too-many-requests': 'Troppi tentativi. Aspetta qualche minuto e riprova.',
    'auth/operation-not-allowed': 'Accesso con email non attivo: abilitalo in Firebase > Authentication.',
    'auth/network-request-failed': 'Connessione assente. Riprova.'
  };
  toast(m[x && x.code] || 'Accesso non riuscito. Riprova.');
  console.error(x);
}
const loginForm = '<div class="stack" style="width:100%"><img class="logo-big" src="logo.png" width="112" height="112" alt="IronBlind Test App"><div><button class="btn primary" data-act="login">Accedi con Google</button></div>'
  + '<p class="small muted">oppure con email e password</p>'
  + '<form id="af" class="stack" autocomplete="on" novalidate>'
  + '<label for="a-email">Email<input id="a-email" name="email" type="email" inputmode="email" autocomplete="email" placeholder="nome@esempio.it"></label>'
  + '<label for="a-pass">Password<input id="a-pass" name="password" type="password" autocomplete="current-password" minlength="6" placeholder="Almeno 6 caratteri"></label>'
  + '<div class="row"><button class="btn primary" type="submit" data-mode="signin">Accedi</button><button class="btn" type="submit" data-mode="signup">Registrati</button></div>'
  + '<div><button class="btn ghost sm" type="button" data-act="reset">Password dimenticata</button></div></form></div>';
function gate(t, p, extra) { view.innerHTML = '<div class="empty login"><h3>' + t + '</h3><p class="muted">' + p + '</p>' + (extra || '') + '</div>'; $('#nav').hidden = true; $('#out').hidden = !me; const gr = $('#gear'); if (gr) gr.hidden = true; }

/* ---------- Render ---------- */
function render(force) {
  if (!force && S.sheet && view.querySelector('.asbg:not([hidden])')) { dirty = true; return; }
  if (!force) { const a = document.activeElement; if (a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { dirty = true; return; } }
  dirty = false;
  if (!me) return gate('Accedi per iniziare', (pendingInvite ? 'Sei stato invitato da un amico: registrati e pubblica la tua prima app e il tuo amico riceve 100 🌙. ' : '') + 'Crei il profilo, proponi scambi e chatti con gli altri sviluppatori. Se è la prima volta con email e password, tocca Registrati.', loginForm);
  if (S.blockedMe) return gate('Account sospeso', 'Questo account è stato bloccato da un amministratore e non può più usare IronBlind.', '<button class="btn" data-act="logout">Esci</button>');
  if (!(loaded.users && loaded.swaps && loaded.fb && loaded.priv)) return;
  if (!firstRoute) { firstRoute = true; if (!S.users.get(me)) S.tab = 'profile'; }
  if (S.route && S.route.t === 'swap') markSeen(S.route.id);
  syncWatch(); syncMoons(); setTimeout(checkIntro, 200); setTimeout(checkMilestones, 400); setTimeout(checkNews, 1200); setTimeout(checkDigest, 2200); setTimeout(checkDaily, 3500);
  if (!pingOn) { pingOn = true; setInterval(() => { if (me && !document.hidden) syncMoons(); }, 10 * 60 * 1000); document.addEventListener('visibilitychange', () => { if (me && !document.hidden) syncMoons(); }); }
  const rec = mine().filter(s => (s.status === 'proposed' && s.b === me) || (s.status !== 'declined' && unreadOf(s).length)).length;
  document.title = (rec ? '(' + rec + ') ' : '') + 'IronBlind Test App'; updateBell();
  $('#navin').innerHTML = [['explore', 'Esplora'], ['swaps', 'Scambi'], ['reviews', 'Recensioni'], ['qa', 'Tester QA'], ['profile', 'Profilo']].map(t => '<button class="navb' + (S.tab === t[0] && !S.route ? ' on' : '') + '" data-act="tab" data-tab="' + t[0] + '"><span class="ni" aria-hidden="true">' + NAV_ICO[t[0]] + (t[0] === 'swaps' && rec ? '<span class="dot">' + rec + '</span>' : '') + (t[0] === 'qa' && qaUnread() ? '<span class="dot">' + qaUnread() + '</span>' : '') + '</span><span class="nl">' + t[1] + '</span></button>').join('');
  $('#nav').hidden = false; $('#out').hidden = true;
  const gr = $('#gear'); if (gr) { gr.hidden = false; gr.classList.toggle('on', S.tab === 'settings' && !S.route); }
  let h = '';
  if (S.route && S.route.t === 'vbudget') h += vbudgetView(S.route.aid);
  else if (S.route && S.route.t === 'budget') h += budgetView(S.route.aid);
  else if (S.route && S.route.t === 'user') h += S.route.id === me ? profileView(me, true) : profileView(S.route.id, false);
  else if (S.route && S.route.t === 'swap') h += swapView(S.route.id);
  else if (S.tab === 'explore') h += exploreView();
  else if (S.tab === 'swaps') h += voteInbox() + swapsView();
  else if (S.tab === 'reviews') h += voteInbox() + reviewsView();
  else if (S.tab === 'settings') h += settingsView();
  else if (S.tab === 'qa') h += qaView();
  else h += profileView(me, true);
  view.innerHTML = h + voteSheet();
  syncSubs(); drawMsgs();
}

/* ---------- Sottoscrizioni dello scambio aperto (chat, email) ---------- */
function stopSubs() { subUnsubs.forEach(u => u()); subUnsubs = []; subKey = ''; msgs = []; S.myEmail = undefined; S.theirEmail = undefined; S.theirLink = undefined; S.theirGroup = undefined; S.myGroup = undefined; S.myProof = undefined; S.theirProof = undefined; S.myCheck = undefined; S.theirCheck = undefined; }
/* ---------- Prova di installazione: screenshot piccolo salvato nello scambio, cancellato dopo la conferma del proprietario ---------- */
const PROOF_DAYS = 10, PROOF_MAX = 400000; /* circa 300 KB di immagine (base64) */
const proofLive = p => !!(p && p.img && Date.now() - (p.at || 0) < PROOF_DAYS * DAY);
function compressImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      try {
        for (const max of [1080, 900, 720, 560, 440, 340]) {
          let w = im.naturalWidth, h = im.naturalHeight; if (w > max) { h = Math.round(h * max / w); w = max; }
          const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, 0, 0, w, h);
          for (const q of [0.7, 0.55, 0.4]) { const out = c.toDataURL('image/jpeg', q); if (out.length <= PROOF_MAX) { URL.revokeObjectURL(url); return res(out); } }
        }
        URL.revokeObjectURL(url); rej(new Error('big'));
      } catch (e) { rej(e); }
    };
    im.onerror = () => rej(new Error('img')); im.src = url;
  });
}
const dropProofs = (id, a, b) => Promise.all([a, b].flatMap(u => [deleteDoc(doc(db, 'swaps', id, 'proofs', u)).catch(() => {}), deleteDoc(doc(db, 'swaps', id, 'checks', u)).catch(() => {}), deleteDoc(doc(db, 'swaps', id, 'pfb', u)).catch(() => {})]));
/* Prova di utilizzo su richiesta: il proprietario la chiede, chi testa ha 24 ore per inviare uno screenshot. */
const CHECK_HOURS = 24;
const fmtDT = t => new Date(t).toLocaleString(lang() === 'en' ? 'en-GB' : 'it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
function syncSubs() {
  let id = null, o = null;
  if (me && S.route && S.route.t === 'swap') {
    const s = S.swaps.get(S.route.id);
    if (s && s.status === 'active') { id = S.route.id; o = s.a === me ? s.b : s.a; }
  }
  if (!id) { if (subKey) stopSubs(); return; }
  if (subKey === id) return;
  stopSubs(); subKey = id;
  subUnsubs.push(onSnapshot(query(collection(db, 'swaps', id, 'messages'), orderBy('at', 'asc'), limit(200)), sn => { msgs = sn.docs.map(read); drawMsgs(); }, toastErr));
  // Il link di test dell'altro è leggibile solo a scambio accettato (regola di Firestore).
  subUnsubs.push(onSnapshot(doc(db, 'swaps', id, 'links', o), sn => { S.theirLink = sn.exists() ? sn.data().link : null; S.theirGroup = sn.exists() ? (sn.data().group || '') : ''; render(); }, () => { S.theirLink = null; S.theirGroup = ''; }));
  subUnsubs.push(onSnapshot(doc(db, 'swaps', id, 'links', me), sn => { S.myGroup = sn.exists() ? (sn.data().group || '') : ''; render(); }, () => { S.myGroup = ''; }));
  const pOld = r => { if (r.exists() && Date.now() - (r.data().at || 0) >= PROOF_DAYS * DAY) deleteDoc(r.ref).catch(() => {}); };
  subUnsubs.push(onSnapshot(doc(db, 'swaps', id, 'proofs', o), sn => { pOld(sn); S.theirProof = sn.exists() ? sn.data() : null; render(); }, () => { S.theirProof = null; }));
  let pFirst = true;
  subUnsubs.push(onSnapshot(doc(db, 'swaps', id, 'proofs', me), sn => {
    pOld(sn); const n = sn.exists() ? sn.data() : null;
    if (!pFirst && n && n.st === 'no' && !(S.myProof && S.myProof.st === 'no')) notify(nameOf(o) + ' non trova la tua installazione: allega un nuovo screenshot', id);
    pFirst = false; S.myProof = n; render();
  }, () => { S.myProof = null; }));
  const cOld = r => { if (r.exists() && Date.now() - (r.data().at || r.data().req || 0) >= PROOF_DAYS * DAY) deleteDoc(r.ref).catch(() => {}); };
  let cFirst = true;
  subUnsubs.push(onSnapshot(doc(db, 'swaps', id, 'checks', me), sn => {
    cOld(sn); const n = sn.exists() ? sn.data() : null, was = S.myCheck;
    if (!cFirst && n && n.st === 'asked' && !(was && was.req === n.req)) notify(nameOf(o) + ' ti ha chiesto una prova di utilizzo: hai 24 ore per inviare uno screenshot', id);
    if (!cFirst && n && n.st === 'no' && was && was.st !== 'no') notify(nameOf(o) + ' non è convinto della prova di utilizzo: invia un nuovo screenshot', id);
    cFirst = false; S.myCheck = n; render();
  }, () => { S.myCheck = null; }));
  let tFirst = true;
  subUnsubs.push(onSnapshot(doc(db, 'swaps', id, 'checks', o), sn => {
    cOld(sn); const n = sn.exists() ? sn.data() : null, was = S.theirCheck;
    if (!tFirst && n && n.st === 'sent' && !(was && was.st === 'sent' && was.at === n.at)) notify(nameOf(o) + ' ha inviato la prova di utilizzo', id);
    tFirst = false; S.theirCheck = n; render();
  }, () => { S.theirCheck = null; }));
  let theirUnsub = null;
  subUnsubs.push(onSnapshot(doc(db, 'swaps', id, 'emails', me), sn => {
    S.myEmail = sn.exists() ? sn.data().email : null;
    if (S.myEmail && !theirUnsub) {
      // La sua email si può leggere solo dopo aver condiviso la tua (regola di Firestore).
      theirUnsub = onSnapshot(doc(db, 'swaps', id, 'emails', o), s2 => { S.theirEmail = s2.exists() ? s2.data().email : null; render(); }, () => { S.theirEmail = null; });
      subUnsubs.push(() => theirUnsub());
    }
    render();
  }, () => { S.myEmail = null; }));
}
function drawMsgs() {
  const el = $('#msgs'); if (!el) return;
  el.innerHTML = msgs.length ? msgs.map(m => '<div class="msg' + (m.from === me ? ' me' : '') + '"><p>' + esc(m.text) + '</p><time>' + fmtT(m.at || Date.now()) + '</time></div>').join('') : '<p class="muted small">Nessun messaggio. Presentati e concorda come procedere.</p>';
  el.scrollTop = el.scrollHeight;
}

/* ---------- Azioni ---------- */
document.addEventListener('click', e => { if ($('#bellpn') && !e.target.closest('#bellpn') && !e.target.closest('#bell')) closeBell(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBell(); });
/* Menù «Filtra per app»: si chiude con un tocco fuori o con Esc. */
document.addEventListener('click', e => { if ((S.swapMenu || S.secMenu) && !e.target.closest('.dd')) { S.swapMenu = false; S.secMenu = false; if (me) render(true); } }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && (S.swapMenu || S.secMenu)) { S.swapMenu = false; S.secMenu = false; if (me) render(true); } });
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || busy) return;
  const act = b.dataset.act, id = b.dataset.id;
  try {
    if (act === 'login') { try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (x) { if (x.code !== 'auth/popup-closed-by-user' && x.code !== 'auth/cancelled-popup-request') toast(x.code === 'auth/unauthorized-domain' ? 'Dominio non autorizzato: aggiungilo in Firebase > Authentication > Impostazioni.' : 'Accesso non riuscito. Riprova.'); } return; }
    if (act === 'pickFile') { const f = document.getElementById(b.dataset.k); if (f) f.click(); return; }
    if (act === 'slotOpen') { openSlot(); return; }
    if (act === 'voteOpen') {
      if (!S.users.get(me)) { toast('Completa prima il tuo profilo per votare.'); return; }
      const a = pubAppsOf(id).find(x => x.id === b.dataset.a); if (!a || id === me) return;
      const key = appKey(a), pr = S.vpriv.get(vidOf(id, key, me));
      S.vote = { uid: id, aid: a.id, key, step: pr ? 2 : 1, stars: pr ? pr.stars : 0, c: pr ? (pr.c || '') : '', img: '' };
      S.sheet = { k: 'vote' }; render(true); const bg0 = view.querySelector('.asbg:not([hidden])'); if (bg0) bg0.scrollTop = 0; return;
    }
    if (act === 'voteStar') { S.noRender = true; if (!S.vote) return; S.vote.stars = +b.dataset.n; view.querySelectorAll('.vchip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); return; }
    if (act === 'voteStep') {
      S.noRender = true; const v = S.vote, bg = b.closest('.asbg'); if (!v || !bg) return;
      const c = $('#v-c'); if (c) v.c = c.value.slice(0, 140);
      const n = +b.dataset.s; if (n === 2 && !v.stars) { toast('Scegli un voto da 1 a 10.'); return; }
      v.step = n; bg.querySelectorAll('[data-vs]').forEach(x => { x.hidden = +x.dataset.vs !== n; });
      bg.querySelectorAll('.steps i').forEach((x, i) => x.classList.toggle('on', i + 1 <= n));
      const sub = bg.querySelector('.sub'); if (sub) { sub.textContent = n === 1 ? 'Passo 1 di 2 · Il tuo voto' : 'Passo 2 di 2 · Prova di installazione'; applyDom(sub); }
      bg.scrollTop = 0; return;
    }
    if (act === 'stToggle') { S.stOpen = S.stOpen || {}; const k = b.dataset.k; S.stOpen[k] = !S.stOpen[k]; const w = b.closest('.stacc'), l = w && w.querySelector('.stb'); if (l) { l.hidden = !S.stOpen[k]; w.classList.toggle('open', S.stOpen[k]); b.setAttribute('aria-expanded', S.stOpen[k]); } S.noRender = true; return; }
    if (act === 'fbToggle') { S.fbOpen = !S.fbOpen; const l = $('#fbls'); if (l) { l.hidden = !S.fbOpen; b.setAttribute('aria-expanded', S.fbOpen); } S.noRender = true; return; }
    if (act === 'sheetOpen') { S.sheet = { k: b.dataset.k, step: 1 }; S.confirmC = S.confirmK = null; render(true); const bg = view.querySelector('.asbg:not([hidden])'); if (bg) bg.scrollTop = 0; return; }
    if (act === 'sheetClose') { S.sheet = null; S.vote = null; S.confirmC = S.confirmK = null; if (S.ico) S.ico = {}; render(true); return; }
    if (act === 'platSet') {
      S.noRender = true;
      const k = b.dataset.k, p = b.dataset.p, bg = b.closest('.asbg'); if (!bg || b.disabled) return;
      const hid = $('#f-plat-' + k); if (hid) hid.value = p === 'and' ? '' : p;
      bg.querySelectorAll('.plb').forEach(x => x.setAttribute('aria-pressed', x === b));
      bg.querySelectorAll('[data-pl]').forEach(x => { x.hidden = !x.dataset.pl.split(' ').includes(p); });
      const lkEl = $('#f-link-' + k); if (lkEl) lkEl.placeholder = p === 'ios' ? 'https://testflight.apple.com/join/...' : p === 'web' ? 'https://www.tuosito.it' : 'https://play.google.com/apps/testing/...';
      const stEl = $('#f-store-' + k); if (stEl) stEl.placeholder = p === 'ios' ? 'https://apps.apple.com/app/...' : p === 'web' ? 'https://www.tuosito.it' : 'https://play.google.com/store/apps/details?id=...';
      return;
    }
    if (act === 'sheetGo') {
      S.noRender = true; /* cambiare passo non deve ridisegnare la pagina: si perderebbero i campi scritti */
      fixUrls();
      const k = b.dataset.k, n = +b.dataset.s, bg = b.closest('.asbg'); if (!bg) return;
      if (n > 1 && !($('#f-app-' + k).value || '').trim()) { toast('Scrivi il nome dell\'app.'); return; }
      if (n === 3) {
        const ac = $('#f-acc-' + k), lkEl = $('#f-link-' + k), pl = $('#f-plat-' + k);
        if (pl && pl.value === 'ios' && lkEl && !lkEl.disabled) {
          const v = (lkEl.value || '').trim();
          if (!TF_LINK.test(v)) { toast(v ? 'Il link TestFlight deve essere come https://testflight.apple.com/join/XXXX' : 'Inserisci il link pubblico TestFlight.'); return; }
        } else if (pl && pl.value === 'web' && lkEl && !lkEl.disabled) {
          const v = (lkEl.value || '').trim();
          if (!WEB_LINK.test(v)) { toast(v ? 'Il link del sito deve essere come https://www.tuosito.it' : 'Inserisci il link pubblico del sito.'); return; }
        } else if (ac && !ac.disabled) {
          if (!(lkEl.value || '').trim()) { toast(ac.value === 'group' ? 'Con il Gruppo Google servono entrambi i link: adesione al test e gruppo.' : 'Inserisci il link di adesione al test.'); return; }
          if (ac.value === 'group' && !($('#f-grp-' + k).value || '').trim()) { toast('Con il Gruppo Google servono entrambi i link: adesione al test e gruppo.'); return; }
        }
      }
      S.sheet = { k, step: n };
      bg.querySelectorAll('[data-st]').forEach(x => { x.hidden = +x.dataset.st !== n; });
      bg.querySelectorAll('.steps i').forEach((x, i) => x.classList.toggle('on', i + 1 <= n));
      const sub = bg.querySelector('.sub'); if (sub) { sub.textContent = ['Passo 1 di 3 · App', 'Passo 2 di 3 · Test e tester', 'Passo 3 di 3 · Pubblicazione'][n - 1]; applyDom(sub); }
      bg.scrollTop = 0; return;
    }
    if (act === 'appDel') {
      const k = b.dataset.k;
      if (openCount(k) > 0) { toast('Questa app ha ancora scambi aperti. Puoi toglierla quando sono tutti conclusi.'); return; }
      S.sheet = { k, step: 3 }; if (k === 'main') { S.confirmC = k; S.confirmK = null; } else { S.confirmK = k; S.confirmC = null; }
      render(true); return;
    }
    if (act === 'slotClose') { closeSlot(); return; }
    if (act === 'pdescEdit') { openPdesc(b.dataset.a); return; }
    if (act === 'pdescClose') { closePdesc(); return; }
    if (act === 'pdescSave') { await pdescSave(); return; }
    if (act === 'xmenu') { const m = b.closest('.card') && b.closest('.card').querySelector('.xmenu'); if (m) { m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); } return; }
    if (act === 'proposePick') { openPropPick(b.dataset.id, b.dataset.oa); return; }
    if (act === 'proppick') { const md = b.closest('.modal'); if (md) { md.querySelectorAll('.popt').forEach(o => { o.classList.toggle('on', o === b); o.setAttribute('aria-checked', String(o === b)); }); const go = md.querySelector('[data-act="propose"]'); if (go) { go.dataset.ma = b.dataset.ma; go.disabled = false; } } return; }
    if (act === 'invgo') { S.rf = b.dataset.f === 'rw' ? 'rw' : 'rec'; S.tab = 'reviews'; S.route = null; render(true); window.scrollTo(0, 0); return; }
    if (act === 'invhide') { try { localStorage.setItem('ib_inv', '1'); } catch (e) {} render(true); return; }
    if (act === 'rulesOpen') { openRules(); return; }
    if (act === 'rfilt') { S.rf = b.dataset.f; rfDraw(); return; }
    if (act === 'vtoggle') { const k = b.dataset.k; S.vx = S.vx || {}; S.vx[k] = !S.vx[k]; b.setAttribute('aria-expanded', String(!!S.vx[k])); const l = b.closest('.vbox'); const ls = l && l.querySelector('.vlist'); if (ls) ls.classList.toggle('open', !!S.vx[k]); return; }
    if (act === 'vmng') { openMng(b.dataset.a); return; }
    if (act === 'vmgo') {
      const to = b.dataset.to, aid = b.dataset.a; closeAbout();
      if (to === 'pdesc') openPdesc(aid);
      else if (to === 'boost') openBoost(aid);
      else { const ap = pubAppsOf(me).find(x => x.id === aid); S.route = { t: ap && ap.kept ? 'vbudget' : 'budget', aid }; S.rwv = undefined; render(true); window.scrollTo(0, 0); }
      return;
    }
    if (act === 'bstFree') { const l = pubAppsOf(me).filter(x => isPubApp(me, x) && !boostOf(me, x.id)); if (l.length) openBoost(l[0].id); else toast('Non hai app in vetrina da mettere in evidenza.'); return; }
    if (act === 'bstPick') { let e = document.getElementById('rc-' + b.dataset.k); if (!e && S.rq) { S.rq = ''; render(); e = document.getElementById('rc-' + b.dataset.k); } if (e) e.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (act === 'boostOpen') { openBoost(b.dataset.a); return; }
    if (act === 'boostClose') { closeBoost(); return; }
    if (act === 'boostGo') { await boostGo(); return; }
    if (act === 'askClear') { S.confirmC = b.dataset.k; S.sheet = { k: b.dataset.k, step: 3 }; render(true); return; }
    if (act === 'noClear') { S.confirmC = null; render(true); return; }
    if (act === 'askConclude') { S.confirmK = b.dataset.k; S.sheet = { k: b.dataset.k, step: 3 }; render(true); return; }
    if (act === 'noConclude') { S.confirmK = null; render(true); return; }
    if (act === 'introNext') { introShow(introI + 1); return; }
    if (act === 'introClose') { closeIntro(); return; }
    if (act === 'introOpen') { openIntro(); return; }
    if (act === 'msClose') { closeMs(); return; }
    if (act === 'setLang') { try { localStorage.setItem(langKey, b.dataset.l); } catch (x) { /* nessuna memoria locale */ } startI18n(); render(true); return; }
    if (act === 'msPreview') { const ks = Object.keys(MS); showMilestone(ks[msPrevI++ % ks.length]); return; }
    if (act === 'notifOn') { enableNotif(); return; }
    if (act === 'notifOff') { disableNotif(); return; }
    if (act === 'remOn') { enableRem(); return; }
    if (act === 'remOff') { disableRem(); return; }
    if (act === 'aboutOpen') { openAbout(); return; }
    if (act === 'installOpen') { openInstall(); return; }
    if (act === 'aboutClose') { closeAbout(); return; }
    if (act === 'themeOpen') { themeOpen(); return; }
    if (act === 'themeSet') { const v = b.dataset.v; try { localStorage.setItem(themeKey, v === 'dark' || v === 'auto' ? v : 'light'); } catch (x) { /* il tema resta solo per questa visita */ } applyTheme(); closeAbout(); render(true); return; }
    if (act === 'dailyGo') { closeAbout(); S.tab = 'swaps'; S.route = null; S.swapSec = 'run'; S.swapTf = 'todo'; try { localStorage.setItem(TF_KEY, 'todo'); } catch (x) { /* il filtro resta solo per questa visita */ } render(true); window.scrollTo(0, 0); return; }
    if (act === 'logout') { await signOut(auth); return; }
    if (act === 'delOpen') { S.delOpen = true; render(true); return; }
    if (act === 'delClose') { S.delOpen = false; render(true); return; }
    if (act === 'delGo') { await deleteAccount(); return; }
    if (act === 'reset') {
      const em = (($('#a-email') || {}).value || '').trim();
      if (!em) { toast('Scrivi prima la tua email.'); return; }
      try { await sendPasswordResetEmail(auth, em); toast('Ti ho inviato un\'email per scegliere una nuova password.'); } catch (x) { authErr(x); }
      return;
    }
    if (act === 'tab') { S.tab = b.dataset.tab; S.route = null; render(true); window.scrollTo(0, 0); return; }
    if (act === 'user') { S.route = { t: 'user', id }; render(true); window.scrollTo(0, 0); return; }
    if (act === 'qaTab') { const f = qaf(); f.v = b.dataset.v === 'add' ? 'add' : b.dataset.v === 'msg' ? 'msg' : 'find'; if (f.v === 'msg') { f.cid = ''; qaClose(); } render(true); window.scrollTo(0, 0); return; }
    if (act === 'qaChat') {
      if (!S.users.get(me)) { toast('Completa prima il tuo profilo nella sezione Profilo.'); return; }
      if (!id || id === me) return; const f = qaf(); f.v = 'msg'; f.cid = qaCid(id, me); qaOpenThread(f.cid); render(true); window.scrollTo(0, 0); return;
    }
    if (act === 'qaOpen') { const f = qaf(); f.v = 'msg'; f.cid = id; qaOpenThread(id); render(true); window.scrollTo(0, 0); return; }
    if (act === 'qaBack') { const f = qaf(); f.cid = ''; qaClose(); render(true); return; }
    if (act === 'qaPick') { const i = $('#qa-photo'); if (i) i.click(); return; }
    if (act === 'qaPhotoRm') { S.qaPhoto = null; render(true); return; }
    if (act === 'qaRepChat') { if (!id || id === me) return; try { await setDoc(doc(db, 'reports', me + '_' + id + '_chat'), { uid: id, aid: 'chat', by: me, at: Date.now() }); toast('Segnalazione inviata. Grazie!'); } catch (er) { toastErr(er); } return; }
    if (act === 'qaChip') { const f = qaf(); f.f = b.dataset.v || 'all'; f.cty = ''; render(true); return; }
    if (act === 'qaCty') {
      const f = qaf(), cs = ['']; (S.qa || new Map()).forEach((q, uid) => { const c = (S.users.get(uid) || {}).country; if (qaShown(uid) && c && cs.indexOf(c) < 0) cs.push(c); });
      f.cty = cs[(Math.max(0, cs.indexOf(f.cty)) + 1) % cs.length]; f.f = f.cty ? 'cty' : 'all'; render(true); return;
    }
    if (act === 'qaIcoRm') { (S.qaDraft || (S.qaDraft = {})).icon = ''; const pv = $('#qa-pv'); if (pv) pv.innerHTML = qaAv(me, { icon: '' }); b.hidden = true; return; }
    if (act === 'qaRep') { const tid = b.dataset.id; if (!tid || tid === me) return; try { await setDoc(doc(db, 'reports', me + '_' + tid + '_qa'), { uid: tid, aid: 'qa', by: me, at: Date.now() }); toast('Segnalazione inviata. Grazie!'); } catch (er) { toastErr(er); } return; }
    if (act === 'qaDel') { try { await deleteDoc(doc(db, 'qa', me)); S.qaDraft = null; toast('Profilo QA eliminato'); render(true); } catch (er) { toastErr(er); } return; }
    if (act === 'icoRm') { const k = b.dataset.k; S.ico = S.ico || {}; S.ico[k] = ''; const nm = $('#f-app-' + k), pv = $('#ico-pv-' + k); if (pv) pv.innerHTML = appIc({ name: nm ? nm.value : '', icon: '' }, 'lg'); b.hidden = true; const n = $('#ico-n-' + k); if (n) n.textContent = 'Icona tolta. Premi «Salva profilo» per applicare.'; return; }
    if (act === 'bellToggle') { if ($('#bellpn')) closeBell(); else openBell(); return; }
    if (act === 'bellAll') { mine().forEach(s => { if (s.status !== 'declined' && s.status !== 'proposed' && unreadOf(s).length) markSeen(s.id); }); bellDismiss(mine().filter(s => s.status === 'proposed' && s.b === me).map(s => s.id)); updateBell(); render(true); return; }
    if (act === 'bellGo') { closeBell(); const s = S.swaps.get(id); if (s && s.status === 'proposed') bellDismiss([id]); S.tab = 'swaps'; S.route = { t: 'swap', id }; render(true); window.scrollTo(0, 0); return; }
    if (act === 'dgClose') { closeDigest(); return; }
    if (act === 'renewOpen') { openRenew(id); return; }
    if (act === 'renewGo') { await renewGo(id); return; }
    if (act === 'prepGo') { closeAbout(); prepGo(); render(true); window.scrollTo(0, 0); return; }
    if (act === 'fbGo') { closeAbout(); fbGo(); render(true); window.scrollTo(0, 0); return; }
    if (act === 'goChat') { const m = $('#msg'); if (m) { m.scrollIntoView({ behavior: 'smooth', block: 'center' }); try { m.focus({ preventScroll: true }); } catch (x) { /* nessun focus */ } } return; }
    if (act === 'dgGo') { closeDigest(); if (id === 'fb') { fbGo(); render(true); window.scrollTo(0, 0); return; } if (id === 'prep') { prepGo(); render(true); window.scrollTo(0, 0); return; } if (id === 'votes') { S.tab = 'reviews'; S.route = null; render(true); window.scrollTo(0, 0); return; } if (id) { S.tab = 'swaps'; S.route = { t: 'swap', id }; } else { S.tab = 'swaps'; S.route = null; } render(true); window.scrollTo(0, 0); return; }
    if (act === 'swap') { S.route = { t: 'swap', id }; render(true); window.scrollTo(0, 0); return; }
    if (act === 'back') { S.route = null; S.confirm = null; render(true); return; }
    if (act === 'askClose') { S.confirm = id; render(true); return; }
    if (act === 'noClose') { S.confirm = null; render(true); return; }
    if (act === 'star') { S.star[id] = +b.dataset.n; view.querySelectorAll('.star').forEach((x, i) => x.classList.toggle('on', i < S.star[id])); const bx = view.querySelector('.stars'); if (bx) bx.className = 'stars ' + rcls(S.star[id]); return; }
    if (act === 'invite') {
      const url = inviteLink(), text = tr('Ti invito su IronBlind Test App: ci scambiamo i test di 14 giorni per le nostre app Android.');
      if (navigator.share) { try { await navigator.share({ title: 'IronBlind Test App', text, url }); } catch (x) { /* condivisione annullata */ } return; }
      try { await navigator.clipboard.writeText(text + ' ' + url); toast('Link copiato!'); } catch (x) { toast('Copia non disponibile: ' + url); }
      return;
    }
    if (act === 'copy') { try { await navigator.clipboard.writeText(b.dataset.text); toast(b.dataset.msg || 'Email copiata'); } catch (x) { toast('Copia non disponibile: seleziona il testo a mano'); } return; }
    busy = true; b.disabled = true;
    const s = S.swaps.get(id);
    if (act === 'openApp') {
      const sw = S.swaps.get(id); if (!sw) return; const s0 = Object.assign({ id }, sw), pkg = pkgOf(S.theirLink);
      if (!pkg) { if (/^https?:\/\//i.test(S.theirLink || '')) { toast('Non riconosco il link di questa app: ti porto al link di test.'); location.href = S.theirLink; } else toast('Link di test non disponibile.'); return; }
      const st = openState(s0), u = S.users.get(me) || {}; let wr = null;
      if (st === 'todo') {
        const opens = {}; Object.keys(u.opens || {}).forEach(k => { if (S.swaps.has(k)) opens[k] = u.opens[k]; });
        opens[id] = opensOf(u, id).concat(dkey(Date.now())).slice(-14);
        const uref = doc(db, 'users', me);
        wr = (async () => {
          /* Si parte dal valore salvato sul server, non da quello locale: se fosse rimasto indietro, il salvataggio verrebbe rifiutato perché le Lune non possono diminuire. */
          let base = openMoons(u), mo = 0;
          try { const sv = await getDocFromServer(uref); if (sv.exists()) base = Math.max(base, Math.floor(+sv.data().moonsOpen || 0)); } catch (e) { /* senza rete resta il valore locale */ }
          mo = base + OPEN_MOONS;
          try { await updateDoc(uref, { moonsOpen: mo }); } catch (e) { e.step = 'moonsOpen ' + openMoons(u) + '>' + base + '>' + mo; throw e; }
          try { await updateDoc(uref, { opens }); } catch (e) { e.step = 'opens'; throw e; }
        })();
        toast('+' + OPEN_MOONS + ' Lune: test di oggi registrato');
      } else if (st === 'done') toast('Test di oggi fatto: attendi la prossima giornata per la ricompensa.');
      else if (st === 'full') toast('Hai già raccolto le Lune di tutti i giorni di questo test.');
      location.href = openUrl(pkg, S.theirLink);
      if (wr) await wr;
      return;
    }
    if (act === 'vbudget') { S.route = { t: 'vbudget', aid: b.dataset.a }; render(true); window.scrollTo(0, 0); return; }
    if (act === 'budget') { S.route = { t: 'budget', aid: b.dataset.a || 'main' }; S.rwv = undefined; render(true); window.scrollTo(0, 0); return; }
    if (act === 'rwSet' || act === 'rwOff') {
      const aid = b.dataset.a || 'main', ap = appOf(me, aid); if (!ap) return;
      const inp = $('#rw-in'), c = rwCalc(aid, act === 'rwOff' ? '0' : (inp ? inp.value : '0'));
      if (c.bad) { toast(c.msg || 'Valore non valido.'); return; }
      const path = (aid === 'main' ? 'app' : 'extra.' + aid) + '.reward';
      await updateDoc(doc(db, 'users', me), { [path]: c.r });
      S.rwv = undefined; toast(c.r ? 'Ricompensa impostata: ' + c.r + ' Lune per tester' : 'Ricompensa tolta'); render(true); return;
    }
    if (act === 'voteSend') {
      const v = S.vote; if (!v) return;
      if (!v.stars) { toast('Scegli un voto da 1 a 10.'); return; }
      if (!v.img) { toast('Carica prima lo screenshot dell\'installazione.'); return; }
      const a = pubAppsOf(v.uid).find(x => x.id === v.aid); if (!a || v.uid === me) return;
      const c = (($('#v-c') || {}).value !== undefined ? $('#v-c').value : v.c || '').trim().slice(0, 140), vid = vidOf(v.uid, v.key, me);
      const batch = writeBatch(db);
      batch.set(doc(db, 'votePriv', vid), { owner: v.uid, key: v.key, voter: me, stars: v.stars, c });
      batch.set(doc(db, 'voteProofs', vid), { owner: v.uid, key: v.key, voter: me, img: v.img, at: Date.now(), st: 'wait', rw: vrwOf(v.uid, a) });
      await batch.commit();
      S.vote = null; S.sheet = null; toast('Inviato: ora il proprietario conferma l\'installazione.'); return;
    }
    if (act === 'voteOk' || act === 'voteNo') {
      const p = S.vpo.get(id); if (!p || p.owner !== me || !vpLive(p)) { toast('Questa richiesta non è più valida.'); return; }
      if (act === 'voteOk') {
        const r = vpRw(p); if (r && moonHeld(S.users.get(me) || {}) < r) { toast('Non hai abbastanza Lune per pagare questo voto: ne servono ' + r + '.'); return; }
        await updateDoc(doc(db, 'voteProofs', id), { st: 'ok', img: '' });
        toast(r ? 'Confermato: ' + r + ' Lune a ' + nameOf(p.voter) : 'Confermato: il voto va in vetrina');
      } else { await updateDoc(doc(db, 'voteProofs', id), { st: 'no' }); toast('Segnalato: ' + nameOf(p.voter) + ' può inviare un altro screenshot'); }
      return;
    }
    if (act === 'vrwSet' || act === 'vrwOff') {
      const aid = b.dataset.a || 'main', ap = pubAppsOf(me).find(x => x.id === aid); if (!ap || !isPubApp(me, ap)) { toast('L\'app deve essere in vetrina.'); return; }
      const inp = $('#vrw-in'), n = act === 'vrwOff' ? 0 : Math.floor(+(inp ? inp.value : 0));
      if (!Number.isFinite(n) || n < 0) { toast('Inserisci un numero da 0 in su.'); return; }
      const bal = moonBalance(S.users.get(me) || {}); if (n > bal) { toast('Non hai abbastanza Lune: al massimo ' + bal + ' per voto.'); return; }
      const key = appKey(ap), ref = doc(db, 'vrw', me + '_' + key);
      if (n) await setDoc(ref, { uid: me, key, n, at: Date.now() }); else await deleteDoc(ref);
      toast(n ? 'Ricompensa impostata: ' + n + ' Lune per voto' : 'Ricompensa tolta'); return;
    }
    if (act === 'moonRedeem') {
      const u = S.users.get(me);
      if (!u || moonBalance(u) < MOON_COST) { toast('Non hai abbastanza Lune.'); return; }
      if (creditsTotal(u) >= MAX_EXTRA) { toast('Hai già il massimo di slot extra.'); return; }
      await updateDoc(doc(db, 'users', me), { moonsSpent: (u.moonsSpent || 0) + MOON_COST, moons: moonBase(u) });
      closeSlot(); toast('Slot extra sbloccato con ' + MOON_COST + ' Lune! Aggiungi la nuova app dal Profilo.');
    } else if (act === 'slotPaid') {
      const payer = (($('#slot-payer') || {}).value || '').trim().slice(0, 100);
      await setDoc(doc(db, 'slotRequests', me), { at: Date.now(), payer });
      toast('Richiesta inviata. Sblocchiamo lo slot dopo aver verificato il pagamento.'); closeSlot();
    } else if (act === 'admAdd') {
      if (!isOwner()) return;
      const em = (($('#adm-mail') || {}).value || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) || em.length > 120) { toast('Scrivi un\'email valida.'); return; }
      if (em === ADMIN_EMAIL) { toast('Questa è già la tua email.'); return; }
      await setDoc(doc(db, 'admins', em), { at: Date.now() }); const f = $('#adm-mail'); if (f) f.value = ''; toast('Amministratore nominato: ' + em);
    } else if (act === 'blkAsk') {
      if (!isOwner() || !id || id === me) return;
      openModal('Bloccare questo utente?', '<p>Stai per bloccare ' + esc(nameOf(id)) + '. Il suo profilo, le sue app in vetrina e i suoi scambi attivi vengono eliminati e non potrà più iscriversi con questo account.</p>'
        + '<label for="blk-why">Motivo (solo per te, facoltativo)<input id="blk-why" maxlength="200" autocomplete="off" placeholder="Es. porta gli utenti fuori dall\'app"></label>'
        + '<div class="row"><button type="button" class="btn primary" data-act="blkGo" data-id="' + esc(id) + '">Blocca ed elimina</button><button type="button" class="btn ghost" data-act="aboutClose">Annulla</button></div>');
    } else if (act === 'blkGo') {
      if (!isOwner() || !id || id === me) return;
      const why = (($('#blk-why') || {}).value || '').trim(); closeAbout();
      await blockUser(id, why); toast('Utente bloccato ed eliminato'); S.route = null; S.tab = 'explore';
    } else if (act === 'blkDel') {
      if (!isOwner()) return;
      await deleteDoc(doc(db, 'blocked', id)); toast('Utente sbloccato');
    } else if (act === 'admDel') {
      if (!isOwner()) return;
      await deleteDoc(doc(db, 'admins', id)); toast('Amministratore revocato');
    } else if (act === 'adminGrant') {
      if (!isOwner()) return;
      await grantSlot(id); toast('Slot sbloccato per ' + nameOf(id));
    } else if (act === 'adminStale' || act === 'adminStaleOne' || act === 'adminProofOnly' || act === 'adminStaleAll') {
      if (!isAdminUser()) return;
      if (act === 'adminStale') {
        const days = Math.max(1, Math.min(365, Math.floor(+(($('#st-days') || {}).value) || 30))); S.staleDays = days;
        const sn = await getDocs(collection(db, 'swaps')); const list = [];
        sn.docs.forEach(d => { const x = read(d); if (x.status === 'active' && !isDone(x) && Date.now() - lastAct(x) >= days * DAY) list.push({ id: d.id, s: x }); });
        list.sort((p, q) => lastAct(p.s) - lastAct(q.s)); S.stale = list;
      } else if (act === 'adminProofOnly') {
        const x = (S.stale || []).find(v => v.id === id); if (x) { await dropProofs(id, x.s.a, x.s.b); toast('Foto cancellate'); }
      } else {
        const todo = act === 'adminStaleAll' ? (S.stale || []).slice() : (S.stale || []).filter(v => v.id === id);
        for (let i = 0; i < todo.length; i += 100) {
          const bt = writeBatch(db);
          todo.slice(i, i + 100).forEach(x => { bt.update(doc(db, 'swaps', x.id), { status: 'declined' }); bt.delete(doc(db, 'swaps', x.id, 'proofs', x.s.a)); bt.delete(doc(db, 'swaps', x.id, 'proofs', x.s.b)); });
          await bt.commit();
        }
        const gone = new Set(todo.map(x => x.id)); S.stale = (S.stale || []).filter(x => !gone.has(x.id)); toast(todo.length === 1 ? 'Scambio annullato, foto cancellate' : todo.length + ' scambi annullati, foto cancellate');
      }
    } else if (act === 'adminGrantCode') {
      if (!isOwner()) return;
      const code = (($('#adm-code') || {}).value || '').trim();
      if (!code || !S.users.has(code)) { toast('Codice non trovato. Controlla di averlo copiato per intero.'); return; }
      const n = await grantSlot(code); toast('Slot sbloccato per ' + nameOf(code) + ' (totale pagati: ' + n + ')');
    } else if (act === 'swapmenu') {
      S.swapMenu = !S.swapMenu; S.secMenu = false;
    } else if (act === 'swapapp') {
      S.swapApp = b.dataset.n || ''; S.swapMenu = false;
    } else if (act === 'swapsec') {
      S.swapSec = b.dataset.v || 'run'; S.secMenu = false;
    } else if (act === 'secmenu') {
      S.secMenu = !S.secMenu; S.swapMenu = false;
    } else if (act === 'swaptf') {
      S.swapTf = b.dataset.v || ''; try { localStorage.setItem(TF_KEY, S.swapTf); } catch (x) { /* il filtro resta solo per questa visita */ }
    } else if (act === 'toggleArch') {
      S.showArch = !S.showArch;
    } else if (act === 'archive' || act === 'unarchive') {
      const cur = ((S.users.get(me) || {}).arch) || [];
      const nx = act === 'archive' ? cur.filter(v => v !== id).concat(id).slice(-200) : cur.filter(v => v !== id);
      await updateDoc(doc(db, 'users', me), { arch: nx }); toast(act === 'archive' ? 'Scambio archiviato' : 'Scambio ripristinato');
    } else if (act === 'xtab') {
      S.xt = b.dataset.t || 'all'; render(true); return;
    } else if (act === 'report') {
      const tid = b.dataset.id, ta = b.dataset.a || 'main';
      await setDoc(doc(db, 'reports', me + '_' + tid + '_' + ta), { uid: tid, aid: ta, by: me, at: Date.now() });
      toast('Segnalazione inviata. Grazie!');
    } else if (act === 'hideApp') {
      if (!isAdminUser()) return;
      await setDoc(doc(db, 'hidden', b.dataset.k), { at: Date.now() });
      const dels = []; S.reports.forEach((r, rid) => { if (r.uid + '_' + r.aid === b.dataset.k) dels.push(deleteDoc(doc(db, 'reports', rid))); }); await Promise.all(dels);
      toast('Tolta dalla vetrina');
    } else if (act === 'unhideApp') {
      if (!isAdminUser()) return;
      await deleteDoc(doc(db, 'hidden', b.dataset.k)); toast('Rimessa in vetrina');
    } else if (act === 'dropReports') {
      if (!isAdminUser()) return;
      const dels = []; S.reports.forEach((r, rid) => { if (r.uid + '_' + r.aid === b.dataset.k) dels.push(deleteDoc(doc(db, 'reports', rid))); }); await Promise.all(dels);
      toast('Segnalazioni ignorate');
    } else if (act === 'adminDrop') {
      if (!isOwner()) return;
      await deleteDoc(doc(db, 'slotRequests', id)); toast('Richiesta eliminata');
    } else if (act === 'unkeep') {
      const kk = b.dataset.k || '';
      if (kk.indexOf(me + '_') !== 0) return;
      await deleteDoc(doc(db, 'showcase', kk)); toast('App tolta dalla vetrina.');
    } else if (act === 'clearApp') {
      const k = b.dataset.k, u = S.users.get(me);
      if (!u || (k === 'main' ? !(u.app && u.app.name) : !hasExtra(u, k))) { S.confirmC = null; return; }
      if (openCount(k) > 0) { toast('Questa app ha ancora scambi aperti.'); S.confirmC = null; return; }
      await keepApp(appOf(me, k));
      const nu = Object.assign({}, u); nu.updatedAt = Date.now();
      if (k === 'main') nu.app = { name: '', want: '', cat: 'Altro', desc: '' };
      else { nu.extra = Object.assign({}, u.extra); delete nu.extra[k]; if (!Object.keys(nu.extra).length) delete nu.extra; }
      await setDoc(doc(db, 'users', me), nu);
      const pv = { email: S.priv.email || '', link: k === 'main' ? '' : (S.priv.link || '') }; const el = Object.assign({}, S.priv.extraLinks || {}); delete el[k];
      if (Object.keys(el).length) pv.extraLinks = el;
      if (k !== 'main' && S.priv.group) pv.group = S.priv.group; const eg = Object.assign({}, S.priv.extraGroups || {}); delete eg[k]; if (Object.keys(eg).length) pv.extraGroups = eg;
      await setDoc(doc(db, 'userPrivate', me), pv);
      S.confirmC = null; S.sheet = null; if (S.ico) delete S.ico[k]; toast('Slot svuotato: puoi inserire una nuova app.');
    } else if (act === 'concludeApp') {
      const k = b.dataset.k, u = S.users.get(me);
      if (!u || !hasExtra(u, k)) { S.confirmK = null; return; }
      if (openCount(k) > 0) { toast('Questa app ha ancora scambi aperti.'); return; }
      await keepApp(appOf(me, k));
      const nu = Object.assign({}, u); nu.extra = Object.assign({}, u.extra); delete nu.extra[k];
      if (!Object.keys(nu.extra).length) delete nu.extra;
      if (otherCredits(u) > 0) nu.spent = (u.spent || []).concat('#');
      nu.updatedAt = Date.now();
      await setDoc(doc(db, 'users', me), nu);
      const pv = { email: S.priv.email || '', link: S.priv.link || '' }; const el = Object.assign({}, S.priv.extraLinks || {}); delete el[k];
      if (Object.keys(el).length) pv.extraLinks = el;
      if (S.priv.group) pv.group = S.priv.group; const eg = Object.assign({}, S.priv.extraGroups || {}); delete eg[k]; if (Object.keys(eg).length) pv.extraGroups = eg;
      await setDoc(doc(db, 'userPrivate', me), pv);
      S.confirmK = null; S.sheet = null; toast('App conclusa. Lo slot si è azzerato: per riaverlo servono altre Lune.');
    } else if (act === 'propose') {
      closeAbout();
      const oA = b.dataset.oa || 'main'; const them = appOf(id, oA);
      const sel = document.getElementById('pick-' + id + '-' + oA);
      const mA = (sel && sel.value) || b.dataset.ma || 'main'; const mineA = appOf(me, mA);
      if (!mineA) { toast('Pubblica prima la tua app nel profilo.'); return; }
      if (!them) return;
      if (pairOpen(id, mA, oA)) { toast('Avete già uno scambio aperto con queste app.'); return; }
      if (!countryOf(me)) { toast('Scegli prima il tuo paese nel profilo.'); return; }
      if (!compat(me, mA, id, oA)) { toast('Scambio non compatibile con i paesi richiesti.'); return; }
      const ac = accessDoc(mA);
      if (ac.err) { toast(ac.err); return; }
      const apps = {}; apps[me] = { name: mineA.name }; apps[id] = { name: them.name };
      const appIds = {}; appIds[me] = mA; appIds[id] = oA;
      if (!rwCanPromise(mA)) { toast('Non hai abbastanza Lune libere per la ricompensa della tua app. Abbassala da Gestione Budget.'); return; }
      const rw = {}; if (rwReward(mineA)) rw[me] = rwReward(mineA); if (rwReward(them)) rw[id] = rwReward(them);
      const sdoc = { a: me, b: id, members: [me, id], apps, appIds, status: 'proposed', createdAt: Date.now(), start: {}, fb: {} };
      if (Object.keys(rw).length) sdoc.rw = rw;
      const ref = await addDoc(collection(db, 'swaps'), sdoc);
      await setDoc(doc(db, 'swaps', ref.id, 'links', me), ac.doc);
      toast('Richiesta inviata'); S.tab = 'swaps'; S.route = { t: 'swap', id: ref.id };
    } else if (act === 'accept') {
      const oo = s.a === me ? s.b : s.a; const mA = aidOf(s, me), oA = aidOf(s, oo);
      if (!appOf(me, mA)) { toast('L\'app di questo scambio non è più nel tuo profilo.'); return; }
      if (!compat(me, mA, oo, oA)) { toast('Scambio non compatibile con i paesi richiesti.'); return; }
      if (rwOf(s, me) && rwOver()) { toast('Non hai abbastanza Lune libere per la ricompensa promessa in questo scambio.'); return; }
      const ac = accessDoc(mA);
      if (ac.err) { toast(ac.err); return; }
      const ab = writeBatch(db);
      ab.set(doc(db, 'swaps', id, 'links', me), ac.doc);
      ab.update(doc(db, 'swaps', id), { status: 'active', acceptedAt: Date.now() });
      await ab.commit(); toast('Scambio accettato');
    } else if (act === 'decline') { await updateDoc(doc(db, 'swaps', id), { status: 'declined' }); await dropProofs(id, s.a, s.b); S.route = null; S.confirm = null; toast(s.status === 'active' ? 'Scambio chiuso' : (s.a === me ? 'Richiesta annullata' : 'Richiesta rifiutata')); }
    else if (act === 'shareEmail') {
      if (!S.priv.email) { toast('Aggiungi la tua email nel profilo.'); return; }
      await setDoc(doc(db, 'swaps', id, 'emails', me), { email: S.priv.email, at: Date.now() }); toast('Email condivisa');
      /* segnale sullo scambio: l'altro riceve la notifica «ha condiviso la sua email» (se le regole non sono ancora aggiornate, la condivisione funziona lo stesso) */
      try { await updateDoc(doc(db, 'swaps', id), { ['mail.' + me]: true }); } catch (x) { /* nessuna notifica, l'email è comunque condivisa */ }
    } else if (act === 'pfAsk') {
      const o = s.a === me ? s.b : s.a;
      if (s.status !== 'active' || !ms(s.start && s.start[o])) { toast('Puoi chiederlo quando ' + nameOf(o) + ' ha avviato il test.'); return; }
      const rw = Math.floor(+(($('#pf-rw') || {}).value));
      if (!(rw >= 1 && rw <= PF_MAX)) { toast('Scrivi un numero di Lune da 1 a ' + PF_MAX + '.'); return; }
      if (moonBalance(S.users.get(me)) < rw) { toast('Non hai abbastanza Lune libere per questa ricompensa.'); return; }
      await deleteDoc(doc(db, 'swaps', id, 'pfb', me)).catch(() => {});
      await setDoc(doc(db, 'swaps', id, 'pfb', me), { by: me, to: o, rw, at: Date.now(), st: 'ask', img: '' });
      toast('Richiesta inviata: ' + rw + ' Lune bloccate fino alla tua conferma');
    } else if (act === 'pfDel') {
      await deleteDoc(doc(db, 'swaps', id, 'pfb', me)); if (S.pf) S.pf.delete(id + ':' + me); toast('Richiesta annullata: Lune di nuovo libere');
    } else if (act === 'sendPf') {
      const o = s.a === me ? s.b : s.a, p = S.pf && S.pf.get(id + ':' + o);
      if (!p || p.to !== me || (p.st !== 'ask' && p.st !== 'no')) return;
      if (!(S.draftP && S.draftP.id === id)) { toast('Allega lo screenshot.'); return; }
      await updateDoc(doc(db, 'swaps', id, 'pfb', o), { st: 'wait', img: S.draftP.img, at: Date.now() }); S.draftP = null; toast('Screenshot inviato: aspetta la conferma');
    } else if (act === 'pfOk') {
      const o = s.a === me ? s.b : s.a, p = S.pf && S.pf.get(id + ':' + me);
      await updateDoc(doc(db, 'swaps', id, 'pfb', me), { st: 'ok', img: '' }); toast('Confermato: ' + ((p && p.rw) || '') + ' Lune inviate a ' + nameOf(o));
    } else if (act === 'pfNo') {
      await updateDoc(doc(db, 'swaps', id, 'pfb', me), { st: 'no' }); toast('Segnalato: aspetta un nuovo screenshot');
    } else if (act === 'askUse') {
      const o = s.a === me ? s.b : s.a;
      await deleteDoc(doc(db, 'swaps', id, 'checks', o)).catch(() => {});
      await setDoc(doc(db, 'swaps', id, 'checks', o), { req: Date.now(), by: me, st: 'asked' }); toast('Richiesta inviata: ha 24 ore per rispondere');
    } else if (act === 'sendUse') {
      if (!(S.draftU && S.draftU.id === id)) { toast('Allega lo screenshot.'); return; }
      await updateDoc(doc(db, 'swaps', id, 'checks', me), { img: S.draftU.img, at: Date.now(), exp: new Date(Date.now() + PROOF_DAYS * DAY), st: 'sent' }); S.draftU = null; toast('Prova inviata');
    } else if (act === 'useOk') {
      const o = s.a === me ? s.b : s.a; await deleteDoc(doc(db, 'swaps', id, 'checks', o)); toast('Prova confermata, screenshot cancellato');
    } else if (act === 'useNo') {
      const o = s.a === me ? s.b : s.a; await updateDoc(doc(db, 'swaps', id, 'checks', o), { st: 'no' }); toast('Segnalato: aspetta un nuovo screenshot');
    } else if (act === 'proofOk') {
      const o = s.a === me ? s.b : s.a; const bt = writeBatch(db);
      bt.update(doc(db, 'swaps', id), { ['conf.' + o]: true }); bt.delete(doc(db, 'swaps', id, 'proofs', o));
      await bt.commit(); toast('Installazione confermata, screenshot cancellato');
    } else if (act === 'proofNo') {
      const o = s.a === me ? s.b : s.a; await updateDoc(doc(db, 'swaps', id, 'proofs', o), { st: 'no' }); toast('Segnalato: aspetta un nuovo screenshot');
    } else if (act === 'sendProof') {
      if (!(S.draft && S.draft.id === id)) { toast('Allega lo screenshot.'); return; }
      const pr = { img: S.draft.img, at: Date.now(), exp: new Date(Date.now() + PROOF_DAYS * DAY), st: 'pending' };
      if (S.myProof && S.myProof.st === 'no' && ms(s.start && s.start[me]) && !(s.conf && s.conf[me])) { /* screenshot contestato: il conteggio dei 14 giorni riparte da zero */
        const bt = writeBatch(db); bt.set(doc(db, 'swaps', id, 'proofs', me), pr); bt.update(doc(db, 'swaps', id), { ['start.' + me]: serverTimestamp() }); await bt.commit();
        S.draft = null; toast('Screenshot inviato: i 14 giorni ripartono da zero'); }
      else { await setDoc(doc(db, 'swaps', id, 'proofs', me), pr); S.draft = null; toast('Screenshot inviato'); }
    } else if (act === 'ready') {
      await updateDoc(doc(db, 'swaps', id), { ['ready.' + me]: true }); toast('Confermato: ora può installare e avviare il test');
    } else if (act === 'joinGroup') {
      await updateDoc(doc(db, 'swaps', id), { ['joined.' + me]: true }); toast('Confermato: ora puoi installare l\'app e avviare il test');
    } else if (act === 'startTest') {
      if (!S.theirLink) { toast('Prima ti serve il link dell\'app da installare.'); return; }
      if (s.prev) { /* rinnovo: tester già aggiunti nel primo test */ }
      else if (S.theirGroup) { if (!(s.joined && s.joined[me])) { toast('Prima entra nel gruppo Google e confermalo.'); return; } }
      else if (!(s.ready && s.ready[s.a === me ? s.b : s.a]) && !isLite(appOf(s.a === me ? s.b : s.a, aidOf(s, s.a === me ? s.b : s.a)))) { toast('Aspetta che ti aggiunga ai tester.'); return; }
      const dr = S.draft && S.draft.id === id ? S.draft.img : null;
      if (!dr && !(S.myProof && proofLive(S.myProof))) { toast('Allega lo screenshot dell\'installazione.'); return; }
      if (dr) { await setDoc(doc(db, 'swaps', id, 'proofs', me), { img: dr, at: Date.now(), exp: new Date(Date.now() + PROOF_DAYS * DAY), st: 'pending' }); S.draft = null; }
      await updateDoc(doc(db, 'swaps', id), { ['start.' + me]: serverTimestamp() }); toast('Test avviato'); }
    else if (act === 'fb') {
      const n = S.star[id] || 0; if (!n) { toast('Scegli da 1 a 5 stelle.'); return; }
      const o = s.a === me ? s.b : s.a; const tx = (($('#fbtext') || {}).value || '').trim().slice(0, 600);
      const batch = writeBatch(db);
      batch.set(doc(db, 'feedback', id + '_' + me), { swapId: id, from: me, to: o, stars: n, text: tx, app: (s.apps && s.apps[o] && s.apps[o].name) || '', at: Date.now() });
      batch.update(doc(db, 'swaps', id), { ['fb.' + me]: true });
      await batch.commit(); toast('Feedback inviato');
      if (s.fb && s.fb[o]) await dropProofs(id, s.a, s.b);
    }
  } catch (err) { toastErr(err); }
  finally { busy = false; const nr = S.noRender; S.noRender = false; if (me && !nr) render(true); }
});
document.addEventListener('change', async e => {
  const t = e.target; if (!t || !t.id || t.id.indexOf('f-ico-') !== 0) return;
  const k = t.id.slice(6), n = $('#ico-n-' + k), f = t.files && t.files[0]; if (!f) return;
  try {
    const d = await icoPrepare(f); S.ico = S.ico || {}; S.ico[k] = d;
    const u = S.users.get(me) || {}, ap = k === 'main' ? (u.app || {}) : ((u.extra || {})[k] || {});
    const pv = $('#ico-pv-' + k), nm = $('#f-app-' + k); if (pv) pv.innerHTML = appIc({ name: (nm && nm.value) || ap.name, icon: d }, 'lg');
    const rm = $('#ico-rm-' + k); if (rm) rm.hidden = false;
    if (n) n.textContent = 'Icona pronta (' + (Math.round(d.length / 100) / 10) + ' KB). Premi «Salva profilo» per applicarla.';
  } catch (er) { toast(er && er.message === 'type' ? 'Usa un\'immagine PNG, JPG o WebP.' : 'Non riesco a usare questa immagine: provane un\'altra.'); }
  t.value = '';
});
document.addEventListener('input', e => {
  if (e.target.id === 'v-c' && S.vote) S.vote.c = e.target.value.slice(0, 140);
  if (e.target.id === 'rw-in' && S.route && S.route.t === 'budget') {
    const aid = S.route.aid, c = rwCalc(aid, e.target.value); S.rwv = { aid, v: e.target.value };
    const g = id => document.getElementById(id);
    if (g('rw-lock')) g('rw-lock').textContent = c.lock; if (g('rw-left')) g('rw-left').textContent = c.left;
    if (g('rw-bar')) g('rw-bar').style.width = (c.L.freeX ? Math.min(100, c.lock / c.L.freeX * 100) : 0) + '%';
    if (g('rw-msg')) g('rw-msg').textContent = c.msg; if (g('rw-go')) g('rw-go').disabled = c.bad; return;
  }
  if (e.target.id === 'rq') { S.rq = e.target.value; const l = $('#rlist'); if (l) l.innerHTML = reviewItems(); return; }
  if (e.target.id === 'q') { S.q = e.target.value; const l = $('#list'); if (l) l.innerHTML = exploreItems(); }
  const c = e.target.id && $('#c-' + e.target.id); if (c) c.textContent = e.target.value.length + '/' + e.target.maxLength;
});
document.addEventListener('change', e => { const t = e.target; if (t && t.classList && t.classList.contains('pubck')) { const w = $('#f-pubf-' + t.id.slice(6)); if (w) w.hidden = !t.checked; } });
document.addEventListener('change', e => { const t = e.target; if (t && t.id && t.id.indexOf('f-acc-') === 0) { const w = $('#f-grpw-' + t.id.slice(6)); if (w) w.hidden = t.value !== 'group'; } });
document.addEventListener('change', e => { const t = e.target; if (t && t.id === 'fc') { S.fc = t.value; const l = $('#list'); if (l) l.innerHTML = exploreItems(); } if (t && t.id === 'rwsel') { S.rwSel = t.value; const ap = appsOf(me).find(x => x.id === t.value), st = $('#rwst'), bt = t.parentElement && t.parentElement.querySelector('[data-act="budget"]'); if (st) st.innerHTML = rwStatus(ap); if (bt) bt.dataset.a = t.value; } if (t && t.id === 'swapapp') changeSwapApp(t.dataset.sid, t.value); if (t && t.classList && t.classList.contains('pick')) S.pick[t.dataset.key] = t.value; });
const toastRaw = m => toast(m);
/* Un link rimasto solo «https://» conta come vuoto (il browser lo considera un URL non valido e bloccava il salvataggio in silenzio). */
function fixUrls() { document.querySelectorAll('#pf input[type="url"]').forEach(i => { if (/^\s*https?:\/\/\s*$/i.test(i.value)) i.value = ''; }); }
/* Errore di compilazione: avviso in basso + riquadro rosso dentro la finestra aperta (con il rimando al profilo se serve). */
function ferr(msg, prof) {
  toast(msg);
  const bx = view.querySelector('.asbg:not([hidden]) .sheeterr'); if (!bx) return;
  bx.querySelector('b').textContent = msg; const h = bx.querySelector('.sherr-h'); if (h) h.hidden = !prof;
  bx.hidden = false; try { bx.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { bx.scrollIntoView(); }
}
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'af') {
    if (busy) return;
    const mode = (e.submitter && e.submitter.dataset.mode) || 'signin';
    const em = $('#a-email').value.trim(), pw = $('#a-pass').value;
    if (!em) { toast('Scrivi la tua email.'); return; }
    if (!pw) { toast('Scrivi la password.'); return; }
    busy = true;
    try {
      if (mode === 'signup') await createUserWithEmailAndPassword(auth, em, pw);
      else await signInWithEmailAndPassword(auth, em, pw);
    } catch (x) { authErr(x); } finally { busy = false; }
    return;
  }
  if (busy || !me) return;
  if (e.target.id === 'cf') {
    const inp = $('#msg'); const t = inp.value.trim(); if (!t || !subKey) return; inp.value = '';
    try { await addDoc(collection(db, 'swaps', subKey, 'messages'), { from: me, text: t.slice(0, 200), at: Date.now() }); } catch (err) { inp.value = t; toastErr(err); }
    return;
  }
  if (e.target.id === 'pf') {
    /* Finché controllo i campi, ogni errore compare anche dentro la finestra «Aggiungi un'app» (il solo avviso in basso si perdeva). */
    fixUrls();
    let vld = true; const toast = (m, prof) => vld ? ferr(m, prof) : toastRaw(m);
    const nick = $('#f-nick').value.trim(), email = $('#f-email').value.trim();
    if (!nick) { toast('Scrivi il nome visibile.', true); return; }
    const country = $('#f-country').value; if (!country) { toast('Scegli il tuo paese.', true); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Controlla l\'email.', true); return; }
    const dev = [$('#f-dev-and') && $('#f-dev-and').checked ? 'and' : '', $('#f-dev-ios') && $('#f-dev-ios').checked ? 'ios' : ''].filter(Boolean);
    if (!dev.length) { toast('Scegli almeno un dispositivo con cui puoi testare.', true); return; }
    const old = S.users.get(me) || {};
    const ks = ['main'].concat(slotsShown(old));
    if (S.sheet && ks.includes(S.sheet.k)) { const nm0 = $('#f-app-' + S.sheet.k); if (nm0 && !nm0.disabled && !nm0.value.trim()) { toast('Scrivi il nome dell\'app.'); return; } }
    if (S.sheet && ks.includes(S.sheet.k)) { const lk0 = $('#f-link-' + S.sheet.k); if (lk0 && !lk0.disabled && !lk0.value.trim()) { toast('Inserisci il link di adesione al test.'); return; } }
    const plOf = k => { const p = $('#f-plat-' + k); return p ? p.value : ''; };
    const isI = k => plOf(k) === 'ios' || plOf(k) === 'web';
    for (const k of ks) { const l = ($('#f-link-' + k).value || '').trim(); if (l && !/^https:\/\//i.test(l)) { toast('Il link deve iniziare con https://'); return; } }
    for (const k of ks) {
      const l = ($('#f-link-' + k).value || '').trim(), nm = ($('#f-app-' + k).value || '').trim(), lc = $('#f-link-' + k).disabled;
      if (plOf(k) === 'ios' && nm && !lc && !TF_LINK.test(l)) { toast('Il link TestFlight deve essere come https://testflight.apple.com/join/XXXX'); return; }
      if (plOf(k) === 'web' && nm && !lc && !WEB_LINK.test(l)) { toast('Il link del sito deve essere come https://www.tuosito.it'); return; }
    }
    for (const k of ks) {
      if (isI(k)) continue;
      const ac = $('#f-acc-' + k); if (!ac || ac.value !== 'group') continue; const g = ($('#f-grp-' + k).value || '').trim(), nm = ($('#f-app-' + k).value || '').trim();
      if (nm && !ac.disabled && !($('#f-link-' + k).value || '').trim()) { toast('Con il Gruppo Google servono entrambi i link: adesione al test e gruppo.'); return; }
      if (nm && !GROUP_RE.test(g)) { toast('Per il gruppo Google serve il link (https://groups.google.com/...).'); return; }
    }
    for (const k of ks) {
      const en = $('#f-extn-' + k); if (!en || isI(k)) continue; const n = en.value === '' ? 0 : Number(en.value), ds = $('#f-exts-' + k).value;
      if (!Number.isInteger(n) || n < 0 || n > 50) { toast('I tester esterni vanno da 0 a 50.'); return; }
      if (n > 0 && !ds) { toast('Indica la data di inizio del test esterno.'); return; }
      if (n > 0 && new Date(ds + 'T00:00:00').getTime() > Date.now()) { toast('La data di inizio non può essere nel futuro.'); return; }
    }
    for (const k of ks) {
      const pc = $('#f-pub-' + k), sl = $('#f-store-' + k), sv = (pc && pc.checked && sl && sl.value || '').trim();
      if (plOf(k) === 'web') {
        if (pc && pc.checked && !sv) { toast('Per la vetrina serve il link del sito (https://www.tuosito.it)'); return; }
        if (pc && pc.checked && !(($('#f-pdesc-' + k) || {}).value || '').trim()) { toast('Per la vetrina scrivi una breve descrizione del sito.'); return; }
        if (sv && !WEB_LINK.test(sv)) { toast('Questo non è un link valido. Usa il link pubblico del sito, ad esempio https://www.tuosito.it'); return; }
        continue;
      }
      if (isI(k)) {
        if (pc && pc.checked && !sv) { toast('Per la vetrina serve il link dell\'App Store (https://apps.apple.com/...)'); return; }
        if (pc && pc.checked && !(($('#f-pdesc-' + k) || {}).value || '').trim()) { toast('Per la vetrina scrivi una breve descrizione dell\'app.'); return; }
        if (sv && !APPSTORE_PAGE.test(sv)) { toast('Questo non è un link dell\'App Store. Usa quello della tua app, ad esempio https://apps.apple.com/it/app/nome/id123456789'); return; }
        continue;
      }
      if (pc && pc.checked && !sv) { toast('Per la vetrina serve il link di Google Play (https://play.google.com/...)'); return; }
      if (pc && pc.checked && !(($('#f-pdesc-' + k) || {}).value || '').trim()) { toast('Per la vetrina scrivi una breve descrizione dell\'app.'); return; }
      if (sv && !PLAY_PAGE.test(sv)) { toast('Questo non è un link del Play Store. Usa quello della tua app, ad esempio https://play.google.com/store/apps/details?id=it.tuonome.app'); return; }
    }
    vld = false; busy = true;
    try {
      const extra = {}, extraLinks = {}, extraGroups = {}; let mainApp = null, mainLink = '', mainGroup = '';
      for (const k of ks) {
        const prev = Object.assign({}, k === 'main' ? (old.app || {}) : ((old.extra || {})[k] || {})); delete prev.link;
        // Con scambi aperti su quell'app non si cambia: si riscrive quella già salvata.
        const locked = openCount(k) > 0 && !!prev.name;
        const app = locked ? prev : { name: $('#f-app-' + k).value.trim().slice(0, 50), want: $('#f-want-' + k).value, cat: $('#f-cat-' + k).value, desc: $('#f-desc-' + k).value.trim().slice(0, 500) };
        if (!locked && isI(k)) app.plat = plOf(k);
        /* I paesi richiesti si possono cambiare anche con scambi aperti (gli scambi già avviati restano). */
        { const wsel = $('#f-want-' + k); if (locked && wsel) app.want = wsel.value; }
        const pc = $('#f-pub-' + k), sl = $('#f-store-' + k);
        if (pc && app.name) { const st = (pc.checked && sl ? sl.value.trim() : '').slice(0, 300); if (pc.checked) { app.pub = true; app.store = st; const pd = $('#f-pdesc-' + k); if (pd) { const v = pd.value.trim().slice(0, 200); if (v) app.pdesc = v; else delete app.pdesc; } } else { delete app.pub; if (st) app.store = st; else delete app.store; const pd = $('#f-pdesc-' + k); if (pd && pd.value.trim()) app.pdesc = pd.value.trim().slice(0, 200); else delete app.pdesc; } }
        const en = $('#f-extn-' + k);
        if (en && app.name && !isLite(app)) { const n = en.value === '' ? 0 : Number(en.value), ds = $('#f-exts-' + k).value; if (n > 0 && ds) app.ext = { n, start: new Date(ds + 'T00:00:00').getTime() }; else delete app.ext; }
        if (prev.prog) app.prog = prev.prog;
        if (prev.reward) app.reward = prev.reward;
        { const ic = (S.ico && k in S.ico) ? S.ico[k] : prev.icon; if (ic && ICO_RE.test(ic) && ic.length <= ICO_MAX) app.icon = ic; else delete app.icon; }
        const lk = locked ? linkFor(k) : $('#f-link-' + k).value.trim();
        const ac = isLite(app) ? null : $('#f-acc-' + k); let gl = '';
        if (locked) { gl = groupFor(k); if (prev.acc === 'group') app.acc = 'group'; }
        else if (ac && ac.value === 'group') { gl = ($('#f-grp-' + k).value || '').trim(); if (gl) app.acc = 'group'; }
        if (k === 'main') { mainApp = app; mainLink = lk; mainGroup = gl; } else if (app.name) { extra[k] = app; extraLinks[k] = lk; if (gl) extraGroups[k] = gl; }
      }
      const data = { nick, country, bio: $('#f-bio').value.trim().slice(0, 200), app: mainApp, dev, createdAt: old.createdAt || Date.now(), updatedAt: Date.now() };
      if (Object.keys(extra).length) data.extra = extra;
      if (old.spent && old.spent.length) data.spent = old.spent;
      if (old.moons) data.moons = old.moons;
      if (old.bonus) data.bonus = old.bonus;
      if (old.moonsRw) data.moonsRw = old.moonsRw;
      if (old.moonsOpen) data.moonsOpen = old.moonsOpen;
      if (old.opens) data.opens = old.opens;
      if (old.moonsOut) data.moonsOut = old.moonsOut;
      if (old.moonsInv) data.moonsInv = old.moonsInv;
      if (old.seen) data.seen = old.seen;
      if (old.arch) data.arch = old.arch;
      if (old.testing) data.testing = old.testing;
      if (old.moonsSpent) data.moonsSpent = old.moonsSpent;
      if (old.moonsBoost) data.moonsBoost = old.moonsBoost;
      try { await setDoc(doc(db, 'users', me), data); } catch (e) {
        let w = ruleProbe(data, old);
        /* Se in locale tutto torna, confronto con il documento vero sul server (potrebbe essere più avanti di quello in memoria). */
        if (!w) { try { const sv = (await getDocFromServer(doc(db, 'users', me))).data() || {}; w = ruleProbe(data, sv); if (!w) w = 'dati ok, extra ' + Object.keys(data.extra || {}).join('+') + ', server ' + Object.keys(sv.extra || {}).join('+'); else w = 'server: ' + w; } catch (x) { w = 'server non letto'; } }
        e.step = 'profilo: ' + w; throw e;
      }
      const priv ={ email, link: mainLink }; if (mainGroup) priv.group = mainGroup; if (Object.keys(extraLinks).length) priv.extraLinks = extraLinks; if (Object.keys(extraGroups).length) priv.extraGroups = extraGroups;
      try { await setDoc(doc(db, 'userPrivate', me), priv); } catch (e) { e.step = 'link privati'; throw e; }
      const counted = await recordInvite(old, !!mainApp.name);
      S.ico = {}; S.sheet = null; S.confirmC = S.confirmK = null;
      toast(counted ? 'Profilo salvato. Il tuo invito è stato registrato: grazie!' : (mainApp.name ? 'Profilo salvato' : 'Profilo salvato. Aggiungi la tua app per comparire in Esplora.'));
    } catch (err) { toastErr(err); } finally { busy = false; render(true); }
  }
});
document.addEventListener('focusout', () => { setTimeout(() => { if (dirty && !(S.sheet && view.querySelector('.asbg:not([hidden])'))) { const a = document.activeElement; if (!(a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) render(); } }, 700); });

/* ---------- Avvio ---------- */
/* Dopo la conferma del proprietario, chi ha votato pubblica il voto (copia da privato a pubblico). */
const votePub = new Set();
function pubVotes() {
  if (!me || !loaded.votes || !loaded.vpv || !loaded.vpriv) return;
  S.vpv.forEach((p, id) => {
    if (p.st !== 'ok' || S.votes.has(id) || votePub.has(id)) return;
    const pr = S.vpriv.get(id); if (!pr) return;
    votePub.add(id);
    const d = { owner: p.owner, key: p.key, voter: me, stars: pr.stars, at: Date.now() }; if (pr.c) d.c = pr.c;
    setDoc(doc(db, 'votes', id), d).catch(() => { votePub.delete(id); });
  });
}
function startData() {
  const upd = (key, map) => sn => { S[map] = new Map(sn.docs.map(d => [d.id, read(d)])); loaded[key] = true; render(); };
  dataUnsubs.push(onSnapshot(collection(db, 'users'), upd('users', 'users'), toastErr));
  dataUnsubs.push(onSnapshot(query(collection(db, 'swaps'), where('members', 'array-contains', me)), sn => {
    const next = new Map(sn.docs.map(d => [d.id, read(d)]));
    if (loaded.swaps) {
      next.forEach((s, id) => {
        const old = S.swaps.get(id); const o = s.a === me ? s.b : s.a;
        if (!old) { if (s.b === me && s.status === 'proposed') notify(nameOf(s.a) + ' ti ha proposto uno scambio', id); return; }
        if (S.route && S.route.t === 'swap' && S.route.id === id) return;
        if (old.status === 'proposed' && s.status === 'active' && s.a === me) notify(nameOf(o) + ' ha accettato lo scambio', id);
        if (!ms(old.start && old.start[o]) && ms(s.start && s.start[o])) notify(nameOf(o) + ' ha avviato il test', id);
        if (!(old.ready && old.ready[o]) && s.ready && s.ready[o]) notify(nameOf(o) + ' ha fatto la sua parte: ti ha aggiunto ai tester, ora puoi installare e avviare il test', id);
        if (!(old.joined && old.joined[o]) && s.joined && s.joined[o]) notify(nameOf(o) + ' è entrato nel gruppo Google della tua app', id);
        if (!(old.mail && old.mail[o]) && s.mail && s.mail[o]) notify(nameOf(o) + ' ha fatto la sua parte: tocca a te aggiungerlo ai tester', id);
        if (!(old.fb && old.fb[o]) && s.fb && s.fb[o]) notify(nameOf(o) + ' ha lasciato il feedback', id);
      });
    }
    S.swaps = next; loaded.swaps = true; render(); openPendingSwap();
  }, toastErr));
  dataUnsubs.push(onSnapshot(collection(db, 'feedback'), upd('fb', 'fb'), toastErr));
  let paidFirst = true;
  dataUnsubs.push(onSnapshot(doc(db, 'paid', me), sn => {
    const n = sn.exists() ? Math.max(0, Math.floor(+sn.data().slots || 0)) : 0;
    if (!paidFirst && n > paidSlots()) toast('Pagamento confermato! Slot extra sbloccato: aggiungi la nuova app dal Profilo.');
    paidFirst = false; S.paid = n; render();
  }, () => { S.paid = 0; }));
  dataUnsubs.push(onSnapshot(doc(db, 'slotRequests', me), sn => { S.slotReq = sn.exists() ? sn.data() : null; render(); }, () => { S.slotReq = null; }));
  if (isOwner()) dataUnsubs.push(onSnapshot(collection(db, 'admins'), sn => { S.admins = new Map(sn.docs.map(d => [d.id, read(d)])); render(); }, () => { S.admins = new Map(); }));
  dataUnsubs.push(onSnapshot(doc(db, 'blocked', me), sn => { S.blockedMe = sn.exists(); render(true); }, () => { S.blockedMe = false; }));
  if (isOwner()) dataUnsubs.push(onSnapshot(collection(db, 'blocked'), sn => { S.blk = new Map(sn.docs.map(d => [d.id, read(d)])); render(); }, () => { S.blk = new Map(); }));
  if (isOwner()) dataUnsubs.push(onSnapshot(collection(db, 'slotRequests'), sn => { S.reqs = new Map(sn.docs.map(d => [d.id, read(d)])); render(); }, () => { S.reqs = new Map(); }));
  dataUnsubs.push(onSnapshot(collection(db, 'showcase'), sn => { S.showcase = new Map(sn.docs.map(d => [d.id, d.data()])); render(); }, () => { S.showcase = new Map(); }));
  dataUnsubs.push(onSnapshot(collection(db, 'boosts'), sn => { S.boosts = new Map(sn.docs.map(d => [d.id, d.data()])); render(); }, () => { S.boosts = new Map(); }));
  dataUnsubs.push(onSnapshot(collection(db, 'votes'), sn => { S.votes = new Map(sn.docs.map(d => [d.id, d.data()])); loaded.votes = true; render(); pubVotes(); }, () => { S.votes = new Map(); }));
  dataUnsubs.push(onSnapshot(collection(db, 'vrw'), sn => { S.vrw = new Map(sn.docs.map(d => [d.id, d.data()])); render(); }, () => { S.vrw = new Map(); }));
  const vpWatch = (field, map, flag) => onSnapshot(query(collection(db, 'voteProofs'), where(field, '==', me)), sn => {
    const old = S[map], first = !loaded[flag]; loaded[flag] = true;
    const next = new Map(sn.docs.map(d => [d.id, read(d)]));
    if (!first) next.forEach((p, id) => {
      const o = old.get(id);
      if (map === 'vpo' && !o && p.st === 'wait') notify(nameOf(p.voter) + ' ti ha inviato la prova di installazione di un voto: conferma', 'votes');
      if (map === 'vpv' && o && o.st === 'wait' && p.st === 'ok') notify(nameOf(p.owner) + ' ha confermato l\'installazione: il tuo voto va in vetrina' + (vpRw(p) ? ' e ricevi +' + vpRw(p) + ' 🌙' : ''), 'votes');
      if (map === 'vpv' && o && o.st === 'wait' && p.st === 'no') notify(nameOf(p.owner) + ' non trova la tua installazione: invia un nuovo screenshot', 'votes');
    });
    S[map] = next; S.vp = new Map([...S.vpv, ...S.vpo]); render(); pubVotes();
  }, () => { S[map] = new Map(); });
  dataUnsubs.push(vpWatch('voter', 'vpv', 'vpv'));
  dataUnsubs.push(vpWatch('owner', 'vpo', 'vpo'));
  dataUnsubs.push(onSnapshot(query(collection(db, 'votePriv'), where('voter', '==', me)), sn => { S.vpriv = new Map(sn.docs.map(d => [d.id, d.data()])); loaded.vpriv = true; pubVotes(); render(); }, () => { S.vpriv = new Map(); }));
  [['t', 'qct'], ['c', 'qcc']].forEach(x => dataUnsubs.push(onSnapshot(query(collection(db, 'qachats'), where(x[0], '==', me)), sn => {
    const prev = S[x[1]]; S[x[1]] = new Map(sn.docs.map(d => [d.id, d.data()]));
    if (prev) sn.docChanges().forEach(ch => {
      if (ch.type === 'removed') return; const c = ch.doc.data(), p = prev.get(ch.doc.id);
      if (c.lf !== me && (!p || (c.at || 0) > (p.at || 0)) && !(qaf().v === 'msg' && qaf().cid === ch.doc.id && S.tab === 'qa' && !S.route)) notify(nameOf(c.t === me ? c.c : c.t) + ' ti ha scritto nella chat Tester QA', 'qa');
    });
    qaMarkRead(); render();
  }, () => { S[x[1]] = new Map(); })));
  dataUnsubs.push(onSnapshot(collection(db, 'qa'), sn => { S.qa = new Map(sn.docs.map(d => [d.id, d.data()])); render(); }, () => { S.qa = new Map(); }));
  dataUnsubs.push(onSnapshot(collection(db, 'hidden'), sn => { S.hidden = new Set(sn.docs.map(d => d.id)); render(); }, () => { S.hidden = new Set(); }));
  /* Segnalazioni: le legge il proprietario subito; un amministratore nominato appena il suo documento in «admins» esiste. */
  let repOn = false;
  const repStart = () => { if (repOn) return; repOn = true; dataUnsubs.push(onSnapshot(collection(db, 'reports'), sn => { S.reports = new Map(sn.docs.map(d => [d.id, read(d)])); render(); }, () => { S.reports = new Map(); })); };
  if (isOwner()) repStart();
  else if (auth.currentUser && auth.currentUser.email) dataUnsubs.push(onSnapshot(doc(db, 'admins', auth.currentUser.email.toLowerCase()), sn => { S.adm = sn.exists(); if (S.adm) repStart(); render(); }, () => { S.adm = false; }));
  dataUnsubs.push(onSnapshot(doc(db, 'refs', me), sn => { S.myRef = sn.exists() ? sn.data() : null; }, () => { S.myRef = null; }));
  dataUnsubs.push(onSnapshot(query(collection(db, 'refs'), where('by', '==', me)), sn => { S.refs = new Map(sn.docs.map(d => [d.id, read(d)])); render(); }, () => { /* senza inviti non c'è nulla da mostrare */ }));
  dataUnsubs.push(onSnapshot(doc(db, 'userPrivate', me), sn => { S.priv = sn.exists() ? sn.data() : { email: '' }; loaded.priv = true; render(); }, toastErr));
}
function stopData() { dataUnsubs.forEach(u => u()); dataUnsubs = []; S.blockedMe = false; S.blk = new Map(); S.adm = false; S.admins = new Map(); S.pr = new Map(); S.ev = new Map(); S.pf = new Map(); S.qa = new Map(); S.qaDraft = null; S.qct = null; S.qcc = null; qaClose(); S.votes = new Map(); S.vrw = new Map(); S.vpv = new Map(); S.vpo = new Map(); S.vp = new Map(); S.vpriv = new Map(); S.vote = null; votePub.clear(); S.hidden = new Set(); S.showcase = new Map(); S.reports = new Map(); msgWatch.forEach(u => u()); msgWatch.clear(); msgFirst.clear(); digestDone = false; S.lastMsg = new Map(); stopSubs(); S.users = new Map(); S.swaps = new Map(); S.fb = new Map(); S.priv = { email: '' }; S.refs = new Map(); S.myRef = undefined; S.paid = 0; S.slotReq = undefined; S.reqs = new Map(); closeSlot(); Object.keys(loaded).forEach(k => { loaded[k] = false; }); firstRoute = false; S.route = null; S.tab = 'explore'; S.delOpen = false; }

if (!firebaseConfig.apiKey || /INCOLLA/.test(firebaseConfig.apiKey)) {
  gate('Manca la configurazione di Firebase', 'Apri il file firebase-config.js e incolla i valori del tuo progetto Firebase. I passaggi sono nel README.');
} else {
  app = initializeApp(firebaseConfig); auth = getAuth(app); /* Su molte reti mobili la connessione in tempo reale resta bloccata e gli aggiornamenti non arrivano.
     Con il rilevamento automatico Firestore passa da solo a una connessione più compatibile. */
  db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  onAuthStateChanged(auth, u => {
    stopData(); me = u ? u.uid : null; readsReady = false; clearTimeout(readsTimer);
    if (me) { startData(); refreshRem(); loadReads(); }
    render(true);
    if (me && pendingGo) goTodo();
  });
}
