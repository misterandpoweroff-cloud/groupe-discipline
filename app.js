/* GROUPE DISCIPLINE : l'appli (téléphone + PC).
   Tout ce qui compte (heures, réveil, points) est décidé par le serveur, avec son heure à lui.
   Pages : #/groupe · #/chrono · #/programme · #/semaine · #/admin
   Mode démo (vérification du design sans toucher à la vraie base) : ?demo */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { SUPABASE_URL, SUPABASE_CLE, VAPID_PUBLIQUE, DOMAINE_PSEUDO } from "./config.js";

const DEMO = new URLSearchParams(location.search).has("demo");
const demo = DEMO ? (await import("./demo.js")).creerDemo() : null;
const sb = DEMO ? null : createClient(SUPABASE_URL, SUPABASE_CLE, { auth: { persistSession: true, autoRefreshToken: true } });

const $app = document.getElementById("app");
const $modale = document.getElementById("modale");
const $toast = document.getElementById("toast");

let E = null;              // état renvoyé par le serveur
let decalage = 0;          // heure serveur − heure de l'appareil (secondes)
let session = null;
let vue = "groupe";
let tic = null, rafr = null;
let duree = lireLocal("gd-duree", 120);
if (!(duree >= 15)) duree = 120;
let semaineVue = null;
let progSemaine = null;
let P = null;              // programme en cours d'édition
let ouvert = null;         // jour ouvert dans le programme
let modifie = false;
let membreOuvert = null;
let verifAffichee = null;
let installation = null;
const photos = new Map();

/* ---------- outils ---------- */
function lireLocal(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } }
function ecrireLocal(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* rien */ } }
const echap = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const deux = (n) => String(n).padStart(2, "0");
const maintenant = () => Date.now() / 1000 + decalage;
const hms = (s) => { s = Math.max(0, Math.floor(s)); return `${deux(Math.floor(s / 3600))}:${deux(Math.floor((s % 3600) / 60))}:${deux(s % 60)}`; };
const hm = (s) => { s = Math.max(0, Math.round(s / 60)); const h = Math.floor(s / 60), m = s % 60; return h ? `${h} h${m ? " " + deux(m) : ""}` : `${m} min`; };
const heureDe = (ts) => new Date(ts * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const dateDe = (iso) => new Date(iso + "T12:00:00");
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const jourLong = (iso) => { const d = dateDe(iso); return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]}`; };
const jourMoyen = (iso) => { const d = dateDe(iso); return `${JOURS[d.getDay()].slice(0, 3)}. ${d.getDate()}`; };
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const dateCourte = (iso) => { const d = dateDe(iso); return `${d.getDate()} ${MOIS_C[d.getMonth()]}`; };
const ajouterJours = (iso, n) => { const d = dateDe(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`; };
const heuresTxt = (h) => { const n = Number(h || 0); if (!n) return "0 h"; const H = Math.floor(n), M = Math.round((n - H) * 60); return M ? `${H} h ${deux(M)}` : `${H} h`; };
const dureeTxt = (min) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h} h ${deux(m)}` : `${m} min`; };
const initiale = (n) => (n || "?").trim().charAt(0).toUpperCase();
const maj = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const moiM = () => (E ? E.membres.find((m) => m.id === E.moi.id) : null);

function toast(msg, mal = false) {
  $toast.textContent = msg; $toast.className = mal ? "mal" : ""; $toast.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { $toast.hidden = true; }, mal ? 5000 : 2600);
}

async function rpc(nom, args = {}) {
  if (DEMO) return demo.rpc(nom, args);
  const { data, error } = await sb.rpc(nom, args);
  if (error) throw new Error(traduire(error.message));
  return data;
}
function traduire(m) {
  if (/Invalid login credentials/i.test(m)) return "Pseudo ou mot de passe incorrect.";
  if (/already registered|already been registered/i.test(m)) return "Ce pseudo existe déjà. Connecte-toi.";
  if (/Password should be at least/i.test(m)) return "Mot de passe trop court (6 caractères minimum).";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Pas de connexion internet.";
  if (/JWT|session/i.test(m)) return "Session expirée, reconnecte-toi.";
  return m;
}
const pseudoPropre = (p) => (p || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9._-]/g, "");
const emailDe = (p) => `${pseudoPropre(p)}@${DOMAINE_PSEUDO}`;

function bip(fort = false) {
  try {
    const ctx = bip.ctx || (bip.ctx = new (window.AudioContext || window.webkitAudioContext)());
    for (let i = 0; i < (fort ? 3 : 1); i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.32;
      o.type = "sine"; o.frequency.value = fort ? 988 : 784;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.3);
    }
    if (navigator.vibrate) navigator.vibrate(fort ? [300, 120, 300, 120, 300] : 120);
  } catch (_) { /* rien */ }
}

const I = {
  groupe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.1c2.4.4 4 2.6 4 5.4"/></svg>',
  chrono: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 10v3.6l2.4 1.6M9.5 2.8h5"/></svg>',
  programme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  semaine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V11M12 20V4M19 20v-6"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2l7 2.8v5.2c0 4.4-3 8.1-7 9.3-4-1.2-7-4.9-7-9.3V6z"/><path d="M9.2 12l2 2 3.6-3.8"/></svg>',
  reveil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2 1.5M5 4 2.5 6.5M19 4l2.5 2.5"/></svg>',
  travail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13M9.5 2.8h5"/></svg>',
  chevron: '<svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  gauche: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>',
  droite: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  ko: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  cloche: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2 2 0 0 0 4 0"/></svg>',
  ecran: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  copier: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
};
const LOGO = '<svg viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="17" stroke="#3f3f46" stroke-width="5"/><path d="M24 7a17 17 0 1 1-17 17" stroke="#ef4444" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="24" r="3.6" fill="#fafafa"/></svg>';

function anneau(pct, centre, taille, classe = "", ep = 9) {
  const r = 50 - ep / 2 - 1, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct || 0));
  return `<div class="anneau ${classe}" style="width:${taille}px;height:${taille}px">
    <svg viewBox="0 0 100 100"><circle class="piste" cx="50" cy="50" r="${r}" fill="none" stroke-width="${ep}"/>
    <circle class="arc" cx="50" cy="50" r="${r}" fill="none" stroke-width="${ep}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" data-c="${c}"/></svg>
    <div class="anneau-centre">${centre}</div></div>`;
}
function pips(total, seuil) {
  let h = "";
  for (let i = 0; i < seuil; i++) h += `<i class="${i < total ? "plein" : ""}"></i>`;
  if (total > seuil) h += `<b>+${total - seuil}</b>`;
  return `<span class="pips" title="${total} point${total > 1 ? "s" : ""} sur ${seuil}">${h}</span>`;
}

/* ---------- démarrage ---------- */
async function demarrer() {
  if (!DEMO && SUPABASE_URL.startsWith("A_REMPLIR")) { $app.innerHTML = `<div class="entree"><div class="entree-boite"><div class="entree-logo">${LOGO}</div><h1>Pas encore branchée</h1></div></div>`; return; }
  if (!DEMO && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => null);
    navigator.serviceWorker.addEventListener("message", (ev) => { if (ev.data && ev.data.type === "aller") { const h = new URL(ev.data.url).hash; if (h) location.hash = h; } });
  }
  window.addEventListener("beforeinstallprompt", (ev) => { ev.preventDefault(); installation = ev; if (vue === "groupe") dessiner(); });
  window.addEventListener("hashchange", () => { lireVue(); dessiner(true); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && (session || DEMO)) charger(); });
  document.addEventListener("keydown", clavier);
  window.addEventListener("beforeunload", (ev) => { if (modifie) { ev.preventDefault(); ev.returnValue = ""; } });
  if (DEMO) { session = { demo: true }; return charger(); }
  const { data } = await sb.auth.getSession();
  session = data.session;
  sb.auth.onAuthStateChange((_e, s) => { session = s; });
  if (!session) return ecranConnexion();
  await charger();
}

function lireVue() {
  const h = (location.hash || "#/groupe").replace(/^#\/?/, "");
  vue = ["groupe", "chrono", "programme", "semaine", "admin"].includes(h) ? h : "groupe";
}

async function charger() {
  try {
    const d = await rpc("etat");
    if (!d.membre) return ecranRejoindre();
    E = d;
    decalage = E.maintenant - Date.now() / 1000;
    lireVue();
    if (!document.getElementById("vue")) coquille();
    dessiner();
    verifierQuestion();
    minuteries();
  } catch (e) {
    if (/reconnecte/i.test(e.message) && sb) { await sb.auth.signOut(); return ecranConnexion(); }
    if (!E) $app.innerHTML = `<div class="entree"><div class="entree-boite"><div class="entree-logo">${LOGO}</div><h1>Oups</h1><p class="sous">${echap(e.message)}</p><button class="btn btn-blanc btn-plein" onclick="location.reload()">Réessayer</button></div></div>`;
    else toast(e.message, true);
  }
}
function minuteries() {
  clearInterval(tic); clearInterval(rafr);
  tic = setInterval(battre, 1000);
  const enCours = E && E.moi.bloc && !E.moi.bloc.en_pause;
  rafr = setInterval(charger, enCours ? 15000 : 30000);
}

/* ---------- connexion ---------- */
function ecranConnexion(onglet = "connexion") {
  clearInterval(tic); clearInterval(rafr); E = null;
  const creation = onglet === "creation";
  $app.innerHTML = `
  <div class="entree"><div class="entree-boite vue-entree">
    <div class="entree-logo">${LOGO}</div>
    <div>
      <h1>Groupe Discipline</h1>
      <p class="sous">Réveil, programme, chrono et points. Tout est vérifié par le serveur.</p>
    </div>
    <div>
      <div class="seg" style="margin-bottom:18px">
        <button data-onglet="connexion" class="${creation ? "" : "actif"}">Se connecter</button>
        <button data-onglet="creation" class="${creation ? "actif" : ""}">Créer mon compte</button>
      </div>
      <form id="f-auth" class="pile" autocomplete="on">
        ${creation ? `
        <label class="champ"><span>Code du groupe</span><input name="code" required autocapitalize="characters" placeholder="6 lettres, donné par l'admin" maxlength="12"></label>
        <label class="champ"><span>Prénom affiché au groupe</span><input name="nom" required maxlength="24" placeholder="Ex : Ablo"></label>` : ""}
        <label class="champ"><span>Pseudo</span><input name="pseudo" required autocomplete="username" autocapitalize="none" maxlength="24" placeholder="Pour te connecter"></label>
        <label class="champ"><span>Mot de passe</span><input name="mdp" type="password" required minlength="6" autocomplete="${creation ? "new-password" : "current-password"}" placeholder="6 caractères minimum"></label>
        <div class="erreur" id="err"></div>
        <button class="btn btn-blanc btn-grand btn-plein" type="submit">${creation ? "Créer mon compte" : "Entrer"}</button>
      </form>
    </div>
  </div></div>`;
  $app.querySelectorAll("[data-onglet]").forEach((b) => (b.onclick = () => ecranConnexion(b.dataset.onglet)));
  const f = document.getElementById("f-auth");
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const err = document.getElementById("err"); err.textContent = "";
    const fd = new FormData(f), bouton = f.querySelector("button[type=submit]");
    const pseudo = pseudoPropre(fd.get("pseudo"));
    if (pseudo.length < 2) { err.textContent = "Pseudo : au moins 2 lettres ou chiffres."; return; }
    bouton.disabled = true;
    try {
      if (creation) {
        const code = String(fd.get("code") || "");
        if (!(await rpc("verifier_code", { p_code: code }))) throw new Error("Code du groupe incorrect. C'est 6 lettres (ex : ABCDEF).");
        const { data, error } = await sb.auth.signUp({ email: emailDe(pseudo), password: fd.get("mdp") });
        if (error) throw new Error(traduire(error.message));
        if (!data.session) throw new Error("Compte créé mais pas connecté. Préviens l'admin.");
        session = data.session;
        await rpc("rejoindre", { p_code: code, p_pseudo: pseudo, p_nom: String(fd.get("nom") || "") });
      } else {
        const { data, error } = await sb.auth.signInWithPassword({ email: emailDe(pseudo), password: fd.get("mdp") });
        if (error) throw new Error(traduire(error.message));
        session = data.session;
      }
      $app.innerHTML = `<div class="chargement"><div class="attente"></div></div>`;
      await charger();
    } catch (e) { err.textContent = e.message; bouton.disabled = false; }
  };
}

function ecranRejoindre() {
  $app.innerHTML = `
  <div class="entree"><div class="entree-boite vue-entree">
    <div class="entree-logo">${LOGO}</div>
    <div><h1>Rejoindre le groupe</h1><p class="sous">Ton compte existe, il reste à entrer dans le groupe.</p></div>
    <form id="f-rej" class="pile">
      <label class="champ"><span>Code du groupe</span><input name="code" required autocapitalize="characters" maxlength="12"></label>
      <label class="champ"><span>Prénom affiché au groupe</span><input name="nom" required maxlength="24"></label>
      <div class="erreur" id="err"></div>
      <button class="btn btn-blanc btn-grand btn-plein" type="submit">Rejoindre</button>
      <button class="btn btn-fantome btn-plein" type="button" id="deco">Changer de compte</button>
    </form>
  </div></div>`;
  document.getElementById("deco").onclick = async () => { await sb.auth.signOut(); ecranConnexion(); };
  const f = document.getElementById("f-rej");
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(f);
    const pseudo = (session?.user?.email || "").split("@")[0];
    try { await rpc("rejoindre", { p_code: fd.get("code"), p_pseudo: pseudo, p_nom: fd.get("nom") }); await charger(); }
    catch (e) { document.getElementById("err").textContent = e.message; }
  };
}

/* ---------- coquille ---------- */
function coquille() {
  $app.innerHTML = `
  <div class="app">
    <aside class="cote">
      <div class="marque">${LOGO}<div><b id="nom-groupe-c"></b><small>Réveil · programme · chrono</small></div></div>
      <nav id="nav-cote"></nav>
      <div class="cote-pied" id="pied-cote"></div>
    </aside>
    <div class="principal">
      <header class="barre-haut"><div class="marque">${LOGO}<b id="nom-groupe"></b></div><a class="puce-points" id="puce" href="#/semaine"></a></header>
      <main id="vue" class="contenu"></main>
    </div>
    <nav class="onglets"><div class="onglets-int" id="nav-bas"></div></nav>
  </div>`;
}

function dessinerNav() {
  const liens = [["groupe", "Groupe"], ["chrono", "Chrono"], ["programme", "Programme"], ["semaine", "Semaine"]];
  if (E.moi.admin) liens.push(["admin", "Admin"]);
  const html = liens.map(([k, l]) => `<a href="#/${k}" class="${vue === k ? "actif" : ""}">${I[k]}<span>${l}</span></a>`).join("");
  document.getElementById("nav-bas").innerHTML = html;
  document.getElementById("nav-cote").innerHTML = html;
  document.getElementById("nom-groupe").textContent = E.groupe.nom;
  document.getElementById("nom-groupe-c").textContent = E.groupe.nom;
  const m = moiM() || { points_semaine: 0, report: 0 };
  const total = m.points_semaine + m.report, s = E.groupe.seuil;
  const puce = document.getElementById("puce");
  puce.className = "puce-points" + (total >= s ? " alerte" : "");
  puce.innerHTML = `${pips(total, s)}<span class="nombre">${total}/${s}</span>`;
  document.getElementById("pied-cote").innerHTML = `
    <div class="carte" style="padding:14px">
      <div class="surtitre">Mes points</div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-top:10px">
        <b class="nombre t1" style="font-size:22px;font-weight:500">${total} <span class="t4" style="font-size:14px">/ ${s}</span></b>${pips(total, s)}
      </div>
      <div class="t4 petit" style="margin-top:6px">${s} points = ${E.groupe.montant} DH</div>
    </div>`;
}

function dessiner(changement = false) {
  if (!E) return;
  if (!document.getElementById("vue")) coquille();
  dessinerNav();
  const $v = document.getElementById("vue");
  const garde = { programme: "prog", semaine: "cr", admin: "adm" }[vue];
  if (vue === "groupe") vueGroupe($v);
  else if (vue === "chrono") vueChrono($v);
  else if (changement || !$v.dataset[garde]) {
    ["prog", "cr", "adm"].forEach((k) => delete $v.dataset[k]);
    if (vue === "programme") vueProgramme($v);
    else if (vue === "semaine") vueSemaine($v);
    else if (vue === "admin") vueAdmin($v);
  }
  if (vue === "groupe" || vue === "chrono") ["prog", "cr", "adm"].forEach((k) => delete $v.dataset[k]);
  $v.classList.toggle("vue-entree", changement);
  if (changement) window.scrollTo(0, 0);
}

/* ---------- GROUPE ---------- */
function statutMembre(m) {
  const t = maintenant();
  if (m.travaille) return { classe: "travaille", html: `<span class="vivant"></span><span class="vert">Travaille</span>` };
  if (m.reveil_clique) {
    if (m.a_l_heure === false) return { classe: "retard", html: `<span class="rouge">En retard · ${heureDe(m.reveil_clique)}</span>` };
    return { classe: "reveille", html: `Réveillé · ${heureDe(m.reveil_clique)}` };
  }
  if (m.reveil_prevu) {
    const [H, M] = m.reveil_prevu.split(":").map(Number);
    const d = dateDe(E.jour); d.setHours(H, M, 0, 0);
    if (t * 1000 >= d.getTime()) return { classe: "retard", html: `<span class="rouge">Pas réveillé · ${m.reveil_prevu}</span>` };
    return { classe: "", html: `Réveil à ${m.reveil_prevu}` };
  }
  return { classe: "", html: `Repos` };
}

function vueGroupe($v) {
  const moi = moiM();
  const autres = E.membres.filter((m) => m.id !== E.moi.id).sort((a, b) => (b.travaille - a.travaille) || (b.fait_s - a.fait_s));
  const tous = [moi, ...autres].filter(Boolean);
  const actifs = E.membres.filter((m) => m.travaille).length;
  const avantDebut = dateDe(E.jour) < dateDe(E.groupe.debut);
  $v.innerHTML = `
    <div class="surtitre">${echap(jourLong(E.jour))}</div>
    <h1 class="titre">Salut ${echap(E.moi.nom)}</h1>
    <p class="titre-desc">${avantDebut ? `Le groupe démarre ${echap(jourLong(E.groupe.debut))}. Dépose ton programme avant minuit.` : actifs ? `${actifs} ${actifs > 1 ? "personnes travaillent" : "personne travaille"} en ce moment.` : "Personne ne travaille en ce moment."}</p>
    <div class="accueil-grille">
      <section>
        <div class="sect-tete"><h2>Ma journée</h2><span>${E.groupe.seuil} points = ${E.groupe.montant} DH</span></div>
        ${carteJour(moi)}
        ${bandeaux(moi)}
      </section>
      <section>
        <div class="sect-tete"><h2>Le groupe</h2><span>${E.membres.length} membre${E.membres.length > 1 ? "s" : ""}</span></div>
        <div class="carte liste">${tous.map((m) => ligneMembre(m)).join("")}</div>
      </section>
    </div>`;
  $v.querySelectorAll("[data-ouvrir]").forEach((el) => (el.onclick = () => { membreOuvert = membreOuvert === el.dataset.ouvrir ? null : el.dataset.ouvrir; vueGroupe($v); }));
  $v.querySelectorAll("[data-photo]").forEach((el) => afficherPhoto(el, el.dataset.photo));
  $v.querySelectorAll("[data-grande]").forEach((el) => (el.onclick = (ev) => { ev.stopPropagation(); photoGrande(el.dataset.grande, el.dataset.nom); }));
  const br = $v.querySelector("#btn-reveil"); if (br) br.onclick = ouvrirCamera;
  const bn = $v.querySelector("#btn-notifs"); if (bn) bn.onclick = activerNotifs;
  const bi = $v.querySelector("#btn-installer"); if (bi) bi.onclick = async () => { installation.prompt(); await installation.userChoice; installation = null; dessiner(); };
}

function carteJour(m) {
  if (!m) return "";
  const b = E.moi.bouton_reveil, t = maintenant();
  const obj = Number(m.heures_obj || 0) * 3600;
  const enCours = E.moi.bloc && !E.moi.bloc.en_pause;
  const fait = m.fait_s + (enCours ? t - E.maintenant : 0);
  const total = m.points_semaine + m.report;
  let reveil = `<span class="t4">Repos</span>`;
  if (b && b.heure) {
    if (b.deja) reveil = `${heureDe(b.clique_le)} ${b.a_l_heure === false ? `<span class="rouge">· retard</span>` : `<span class="vert">✓</span>`}`;
    else reveil = `<span class="nombre">${echap(b.heure)}</span>`;
  }
  let action = "";
  if (b && b.heure && !b.deja && t >= b.ouvre_a) {
    const reste = b.limite - t;
    action = `<div class="carte urgent" style="margin-top:18px">
      <div class="reveil-bloc"><div><div class="surtitre">Réveil prévu</div><div class="grand">${echap(b.heure)}</div></div>
      <div class="reste">${reste > 0 ? `<small>Il reste</small><b class="nombre" data-compte="${b.limite}">${hms(reste)}</b>` : `<small>Heure passée</small><b>−1 point</b>`}</div></div>
      <button class="btn btn-rouge btn-grand btn-plein" id="btn-reveil">Je suis réveillé</button>
      <p class="note" style="margin-top:10px">Une photo prise en direct est demandée. Le groupe la voit.</p></div>`;
  } else if (b && b.heure && !b.deja) {
    action = `<div class="info" style="margin-top:18px">${I.reveil}<span>Le bouton « Je suis réveillé » s'ouvre à <b class="t1">${heureDe(b.ouvre_a)}</b>, 1 h 30 avant ton réveil.</span></div>`;
  } else if (E.moi.bloc) {
    action = `<a class="btn btn-plein btn-grand jour-action" href="#/chrono">${enCours ? `<span class="vivant rouge"></span>Chrono en cours` : "Chrono en pause"} · <span class="nombre" data-bloc>${hms(resteBloc())}</span></a>`;
  } else if (obj && fait < obj) {
    action = `<a class="btn btn-blanc btn-plein btn-grand jour-action" href="#/chrono">${I.chrono}Lancer le chrono</a>`;
  } else if (obj) {
    action = `<div class="info jour-action" style="border-color:var(--vert-l);color:var(--vert)">${I.ok}<span>Objectif du jour atteint.</span></div>`;
  }
  return `<div class="carte jour-carte">
    <div class="jour-haut">
      ${anneau(obj ? fait / obj : 0, `<b data-fait>${hm(fait)}</b><small>${obj ? "sur " + heuresTxt(m.heures_obj) : "rien de prévu"}</small>`, 124, obj && fait >= obj ? "ok" : enCours ? "marche" : "", 8)}
      <div class="stats">
        <div class="stat"><span>Réveil</span><b>${reveil}</b></div>
        <div class="stat"><span>Il manque</span><b class="nombre" data-manque>${obj ? (fait >= obj ? `<span class="vert">0</span>` : hm(obj - fait)) : "—"}</b></div>
        <div class="stat"><span>Points</span><b>${pips(total, E.groupe.seuil)}</b></div>
      </div>
    </div>
    ${action}
  </div>`;
}

function resteBloc() {
  const b = E.moi.bloc; if (!b) return 0;
  const fait = b.fait_s + (!b.en_pause ? maintenant() - E.maintenant : 0);
  return b.objectif_min ? Math.max(0, b.objectif_min * 60 - fait) : fait;
}

function bandeaux(moi) {
  let h = "";
  const app = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!app && installation) h += `<div class="info">${I.ecran}<span>Installe l'appli sur ton écran d'accueil.</span><button class="btn btn-mini btn-blanc" id="btn-installer">Installer</button></div>`;
  else if (!app && ios) h += `<div class="info">${I.ecran}<span>Sur iPhone : Partager puis « Sur l'écran d'accueil ». Sinon, pas de notifications.</span></div>`;
  if (!DEMO && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window) {
    if (Notification.permission !== "granted" && !lireLocal("gd-notifs-refus", false)) h += `<div class="info">${I.cloche}<span>Active les notifications : réveil, « Toujours là ? », points.</span><button class="btn btn-mini btn-blanc" id="btn-notifs">Activer</button></div>`;
    else if (Notification.permission === "granted") abonnerEnSilence();
  }
  if (moi && !moi.programme_suivant && [5, 6, 0].includes(dateDe(E.jour).getDay())) {
    h += `<div class="info">${I.cal}<span>Programme de la semaine prochaine pas encore déposé. Avant dimanche minuit.</span><a class="btn btn-mini btn-blanc" href="#/programme">Le faire</a></div>`;
  }
  return h ? `<div class="info-pile" style="margin-top:12px">${h}</div>` : "";
}

function ligneMembre(m) {
  const obj = Number(m.heures_obj || 0) * 3600;
  const fait = m.fait_s + (m.travaille ? maintenant() - E.maintenant : 0);
  const st = statutMembre(m), total = m.points_semaine + m.report, moi = m.id === E.moi.id;
  const ouvre = membreOuvert === m.id;
  return `<button class="membre" data-ouvrir="${m.id}">
      <span class="avatar ${st.classe}" ${m.reveil_photo ? `data-photo="${echap(m.reveil_photo)}"` : ""}>${echap(initiale(m.nom))}</span>
      <span class="membre-corps">
        <span class="membre-nom">${echap(m.nom)}${moi ? "<em>toi</em>" : ""}</span>
        <span class="membre-etat">${st.html}</span>
        ${obj ? `<span class="jauge ${fait >= obj ? "ok" : ""}"><i style="width:${Math.min(100, (fait / obj) * 100)}%"></i></span>` : ""}
      </span>
      <span class="membre-droite">
        <span class="h" ${m.travaille ? `data-vivant="${m.fait_s}"` : ""}>${hm(fait)}${obj ? `<span> / ${heuresTxt(m.heures_obj)}</span>` : ""}</span>
        ${pips(total, E.groupe.seuil)}
      </span>
    </button>
    ${ouvre ? `<div class="membre-detail">
      ${m.taches ? `<div class="taches">${echap(m.taches)}</div>` : `<div class="t4">Pas de tâches écrites pour aujourd'hui.</div>`}
      ${m.reveil_photo ? `<img data-photo-img="${echap(m.reveil_photo)}" data-grande="${echap(m.reveil_photo)}" data-nom="${echap(m.nom)}" alt="Photo du réveil">` : ""}
      <div class="t4 petit" style="margin-top:10px">Points cette semaine : ${m.points_semaine}${m.report ? ` · ${m.report} reporté${m.report > 1 ? "s" : ""}` : ""}</div>
    </div>` : ""}`;
}

async function urlPhoto(chemin) {
  if (DEMO) return demo.photo(chemin);
  const c = photos.get(chemin);
  if (c && c.expire > Date.now()) return c.url;
  const { data, error } = await sb.storage.from("reveils").createSignedUrl(chemin, 3600);
  if (error) return null;
  photos.set(chemin, { url: data.signedUrl, expire: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}
async function afficherPhoto(el, chemin) {
  const url = await urlPhoto(chemin);
  if (!url || !el.isConnected) return;
  el.innerHTML = `<img src="${echap(url)}" alt="">`;
  const grand = el.closest(".membre")?.nextElementSibling?.querySelector("[data-photo-img]");
  if (grand) grand.src = url;
}
async function photoGrande(chemin, nom) {
  const url = await urlPhoto(chemin);
  if (!url) return;
  ouvrirModale(`<div class="boite"><h3>Réveil de ${echap(nom)}</h3><img class="photo-grande" src="${echap(url)}" alt=""><button class="btn btn-plein" data-fermer>Fermer</button></div>`);
}

/* ---------- photo du réveil ---------- */
let flux = null;
async function ouvrirCamera() {
  ouvrirModale(`<div class="boite">
    <h3>Je suis réveillé</h3>
    <p>Prends une photo maintenant. L'heure retenue est celle du serveur.</p>
    <div class="camera" id="cam"><video id="video" playsinline autoplay muted></video></div>
    <div class="erreur" id="cam-err"></div>
    <div class="pile"><button class="btn btn-rouge btn-grand btn-plein" id="cliquer">Prendre la photo</button>
    <button class="btn btn-fantome btn-plein" data-fermer>Annuler</button></div>
  </div>`, fermerCamera);
  const video = document.getElementById("video");
  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 720 } }, audio: false });
    video.srcObject = flux;
  } catch (e) {
    document.getElementById("cam").hidden = true;
    document.getElementById("cam-err").textContent = "Caméra indisponible. Tu peux valider sans photo : le groupe verra « sans photo ».";
    const b = document.getElementById("cliquer"); b.textContent = "Valider sans photo"; b.onclick = () => envoyerReveil(null);
    return;
  }
  document.getElementById("cliquer").onclick = async () => {
    const b = document.getElementById("cliquer"); b.disabled = true; b.textContent = "Envoi…";
    try {
      const w = 540, h = Math.round((video.videoHeight / video.videoWidth) * w) || 720;
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const ctx = c.getContext("2d"); ctx.translate(w, 0); ctx.scale(-1, 1); ctx.drawImage(video, 0, 0, w, h);
      const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.72));
      const chemin = `${E.moi.id}/${E.moi.bouton_reveil.jour}-${Date.now()}.jpg`;
      if (!DEMO) {
        const { error } = await sb.storage.from("reveils").upload(chemin, blob, { contentType: "image/jpeg", upsert: false });
        if (error) throw new Error("Photo pas envoyée : " + error.message);
      }
      await envoyerReveil(chemin);
    } catch (e) { document.getElementById("cam-err").textContent = e.message; b.disabled = false; b.textContent = "Réessayer"; }
  };
}
function fermerCamera() { if (flux) { flux.getTracks().forEach((t) => t.stop()); flux = null; } }
async function envoyerReveil(chemin) {
  try {
    const r = await rpc("je_suis_reveille", { p_photo: chemin });
    fermerModale();
    toast(r.a_l_heure === false ? "Réveil noté, mais en retard : −1 point." : "Réveil noté. Bonne journée.", r.a_l_heure === false);
    await charger();
  } catch (e) { const el = document.getElementById("cam-err"); if (el) el.textContent = e.message; else toast(e.message, true); }
}

/* ---------- notifications ---------- */
function cleOctets(b64) {
  const p = "=".repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
}
async function abonner() {
  const reg = await navigator.serviceWorker.ready;
  let abo = await reg.pushManager.getSubscription();
  if (!abo) abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleOctets(VAPID_PUBLIQUE) });
  const j = abo.toJSON();
  await rpc("push_abonner", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
}
async function activerNotifs() {
  try {
    const p = await Notification.requestPermission();
    if (p !== "granted") { ecrireLocal("gd-notifs-refus", true); toast("Notifications refusées. Autorise-les dans les réglages du navigateur.", true); dessiner(); return; }
    await abonner(); toast("Notifications activées sur cet appareil."); dessiner();
  } catch (e) { toast("Notifications impossibles ici : " + e.message, true); }
}
let aboFait = false;
function abonnerEnSilence() { if (aboFait) return; aboFait = true; abonner().catch(() => { aboFait = false; }); }

/* ---------- CHRONO ---------- */
const DUREES = [30, 60, 90, 120, 180, 240];
function vueChrono($v) {
  const m = moiM() || {};
  const b = E.moi.bloc, t = maintenant();
  const obj = Number(m.heures_obj || 0) * 3600;
  const enCours = b && !b.en_pause;
  const faitJour = m.fait_s + (enCours ? t - E.maintenant : 0);
  let principal;
  if (b) {
    const faitBloc = b.fait_s + (enCours ? t - E.maintenant : 0), cible = (b.objectif_min || 0) * 60;
    const fin = enCours && cible ? new Date((t + cible - faitBloc) * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : null;
    principal = `<div class="carte chrono-carte">
      ${anneau(cible ? faitBloc / cible : 0, `<div class="etat">${enCours ? "En cours" : "En pause"}</div><div class="temps nombre" id="t-bloc">${hms(cible ? cible - faitBloc : faitBloc)}</div><div class="sous">${cible ? `reste sur ${dureeTxt(b.objectif_min)}` : "écoulé"}</div>`, 272, enCours ? "marche" : "pause", 5)}
      ${fin ? `<div class="fin-prevue">Fin prévue à <b class="t1 nombre">${fin}</b></div>` : ""}
      <div class="rangee chrono-boutons">
        ${enCours ? `<button class="btn btn-blanc btn-grand" id="c-pause">Pause</button>` : `<button class="btn btn-blanc btn-grand" id="c-reprendre">Reprendre</button>`}
        <button class="btn btn-grand" id="c-fin">Terminer</button>
      </div>
      <p class="note">« Toujours là ? » arrive au hasard toutes les ${E.groupe.verif_min} à ${E.groupe.verif_max} min. Sans réponse en ${E.groupe.reponse_min} min, le chrono se met en pause.${matchMedia("(pointer:fine)").matches ? " Barre d'espace : pause / reprendre." : ""}</p>
    </div>`;
  } else {
    principal = `<div class="carte chrono-carte">
      ${anneau(0, `<div class="etat">Durée du bloc</div><div class="temps nombre">${dureeTxt(duree)}</div><div class="sous">Fin à ${new Date((t + duree * 60) * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</div>`, 272, "", 5)}
      <div class="choix-duree">
        <div class="pas"><button id="d-moins" aria-label="Moins 15 minutes">−</button><output class="nombre">${dureeTxt(duree)}</output><button id="d-plus" aria-label="Plus 15 minutes">+</button></div>
        <div class="puces">${DUREES.map((d) => `<button data-duree="${d}" class="${duree === d ? "actif" : ""}">${dureeTxt(d).replace(" 00", "")}</button>`).join("")}</div>
      </div>
      <button class="btn btn-blanc btn-grand btn-plein chrono-boutons" id="c-go">Démarrer ${dureeTxt(duree)}</button>
      <p class="note">Seul le temps chronométré compte. Un seul chrono à la fois, sur le téléphone ou sur le PC.</p>
    </div>`;
  }
  $v.innerHTML = `
    <div class="surtitre">${echap(jourLong(E.jour))}</div>
    <h1 class="titre">Chrono</h1>
    <p class="titre-desc">La journée se ferme à minuit ${deux(E.groupe.delai_min)}. Les heures manquantes coûtent 1 point.</p>
    <div class="chrono-grille">
      <section>
        <div class="sect-tete"><h2>Aujourd'hui</h2><span>${obj ? "objectif " + heuresTxt(m.heures_obj) : "rien de prévu"}</span></div>
        <div class="carte journee">
          <div class="journee-haut"><b id="t-jour">${hm(faitJour)}</b><span id="r-jour">${obj ? (faitJour >= obj ? "Objectif atteint ✓" : "il manque " + hm(obj - faitJour)) : ""}</span></div>
          ${obj ? `<span class="jauge ${faitJour >= obj ? "ok" : ""}"><i id="b-jour" style="width:${Math.min(100, (faitJour / obj) * 100)}%"></i></span>` : `<span class="t4 petit">Pas d'heures prévues aujourd'hui dans ton programme.</span>`}
        </div>
      </section>
      <section><div class="sect-tete"><h2>${b ? "Bloc en cours" : "Nouveau bloc"}</h2></div>${principal}</section>
    </div>`;
  const regler = (d) => { duree = Math.max(15, Math.min(720, d)); ecrireLocal("gd-duree", duree); vueChrono($v); };
  const q = (s) => $v.querySelector(s);
  if (q("#d-moins")) q("#d-moins").onclick = () => regler(duree - 15);
  if (q("#d-plus")) q("#d-plus").onclick = () => regler(duree + 15);
  $v.querySelectorAll("[data-duree]").forEach((el) => (el.onclick = () => regler(Number(el.dataset.duree))));
  if (q("#c-go")) q("#c-go").onclick = (ev) => actionChrono("chrono_demarrer", { p_objectif_min: duree }, ev.currentTarget);
  if (q("#c-pause")) q("#c-pause").onclick = (ev) => actionChrono("chrono_pause", {}, ev.currentTarget);
  if (q("#c-reprendre")) q("#c-reprendre").onclick = (ev) => actionChrono("chrono_reprendre", {}, ev.currentTarget);
  if (q("#c-fin")) q("#c-fin").onclick = () => ouvrirModale(`<div class="boite"><h3>Terminer le bloc ?</h3><p>Le temps déjà fait reste compté.</p><div class="rangee" style="margin-top:18px"><button class="btn" data-fermer>Annuler</button><button class="btn btn-blanc" id="ok-fin">Terminer</button></div></div>`, null, (mo) => {
    mo.querySelector("#ok-fin").onclick = () => { fermerModale(); actionChrono("chrono_terminer"); };
  });
}

async function actionChrono(nom, args = {}, bouton) {
  if (bouton) bouton.disabled = true;
  try { if (!bip.ctx) bip(false); await rpc(nom, args); await charger(); }
  catch (e) { toast(e.message, true); if (bouton) bouton.disabled = false; }
}
function clavier(ev) {
  if (vue !== "chrono" || !E || ev.code !== "Space" || /input|textarea|select|button/i.test(ev.target.tagName) || !$modale.hidden) return;
  ev.preventDefault();
  const b = E.moi.bloc; if (!b) return;
  actionChrono(b.en_pause ? "chrono_reprendre" : "chrono_pause");
}

/* « Toujours là ? » */
function verifierQuestion() {
  const b = E && E.moi.bloc;
  const limite = b && !b.en_pause ? b.verif_limite : null;
  if (!limite) { if (verifAffichee) { verifAffichee = null; if ($modale.dataset.type === "verif") fermerModale(); } return; }
  if (verifAffichee === limite) return;
  verifAffichee = limite;
  bip(true);
  if (!DEMO && document.hidden && "serviceWorker" in navigator && Notification.permission === "granted") {
    navigator.serviceWorker.ready.then((r) => r.showNotification("Toujours là ?", { body: "Touche pour confirmer, sinon ton chrono se met en pause.", tag: "verif", renotify: true, requireInteraction: true, data: { url: "./#/chrono" } })).catch(() => null);
  }
  ouvrirModale(`<div class="boite urgent">
    <div class="surtitre">Vérification</div>
    <h3 style="margin-top:8px">Toujours là ?</h3>
    <p>Confirme que tu travailles encore.</p>
    <div class="gros-chiffre nombre" id="v-reste">${hms(limite - maintenant())}</div>
    <button class="btn btn-rouge btn-grand btn-plein" id="v-oui">Oui, je suis là</button>
  </div>`, null, (mo) => {
    mo.querySelector("#v-oui").onclick = async () => {
      try { const r = await rpc("chrono_present"); fermerModale(); toast(r.ok ? "Confirmé. Continue." : "Trop tard : le chrono s'est mis en pause.", !r.ok); verifAffichee = null; await charger(); }
      catch (e) { toast(e.message, true); }
    };
  }, "verif");
}

/* chaque seconde : compteurs vivants sans recharger */
function battre() {
  if (!E) return;
  const t = maintenant(), ecoule = t - E.maintenant;
  document.querySelectorAll("[data-compte]").forEach((el) => {
    const r = Number(el.dataset.compte) - t;
    el.textContent = hms(r);
    if (r <= 0 && !battre.recharge) { battre.recharge = true; setTimeout(() => { battre.recharge = false; charger(); }, 1500); }
  });
  document.querySelectorAll("[data-vivant]").forEach((el) => {
    const n = el.firstChild;
    if (n && n.nodeType === 3) n.textContent = hm(Number(el.dataset.vivant) + ecoule);
  });
  document.querySelectorAll("[data-bloc]").forEach((el) => (el.textContent = hms(resteBloc())));
  const vr = document.getElementById("v-reste");
  if (vr && verifAffichee) vr.textContent = hms(verifAffichee - t);
  const m = moiM(), b = E.moi.bloc, enCours = b && !b.en_pause;
  if (m) {
    const obj = Number(m.heures_obj || 0) * 3600, faitJour = m.fait_s + (enCours ? ecoule : 0);
    const f = document.querySelector("[data-fait]"); if (f) f.textContent = hm(faitJour);
    const mq = document.querySelector("[data-manque]"); if (mq && obj) mq.innerHTML = faitJour >= obj ? `<span class="vert">0</span>` : hm(obj - faitJour);
    const tj = document.getElementById("t-jour"); if (tj) tj.textContent = hm(faitJour);
    const bj = document.getElementById("b-jour"); if (bj && obj) bj.style.width = Math.min(100, (faitJour / obj) * 100) + "%";
    const rj = document.getElementById("r-jour"); if (rj && obj) rj.textContent = faitJour >= obj ? "Objectif atteint ✓" : "il manque " + hm(obj - faitJour);
  }
  const br = E.moi.bouton_reveil;
  if (vue === "groupe" && br && br.heure && !br.deja && br.ouvre_a && Math.abs(t - br.ouvre_a) < 1) dessiner();
  if (vue === "chrono" && b) {
    const faitBloc = b.fait_s + (enCours ? ecoule : 0), cible = (b.objectif_min || 0) * 60;
    const tb = document.getElementById("t-bloc"); if (tb) tb.textContent = hms(cible ? Math.max(0, cible - faitBloc) : faitBloc);
    const arc = document.querySelector(".chrono-carte .arc");
    if (arc && cible) arc.setAttribute("stroke-dashoffset", Number(arc.dataset.c) * (1 - Math.min(1, faitBloc / cible)));
    if (cible && enCours && faitBloc >= cible && !battre.fini) {
      battre.fini = true; bip(true); toast("Bloc terminé ✓");
      actionChrono("chrono_terminer").finally(() => { battre.fini = false; });
    }
  }
}

/* ---------- PROGRAMME ---------- */
const LETTRES = ["L", "M", "M", "J", "V", "S", "D"];
async function vueProgramme($v, recharger = true) {
  $v.dataset.prog = "1";
  const lundiC = E.lundi, lundiS = ajouterJours(E.lundi, 7);
  if (!progSemaine) progSemaine = dateDe(E.jour) < dateDe(E.groupe.debut) && dateDe(E.groupe.debut) < dateDe(lundiS) ? lundiC : lundiS;
  if (recharger) {
    $v.innerHTML = `<div class="surtitre">Ma semaine</div><h1 class="titre">Programme</h1><div class="chargement" style="min-height:240px"><div class="attente"></div></div>`;
    let S;
    try { S = await rpc("ma_semaine", { p_lundi: progSemaine }); } catch (e) { $v.innerHTML = `<div class="carte">${echap(e.message)}</div>`; return; }
    if (vue !== "programme") return;
    P = { ...S, jours: S.jours.map((j) => ({ ...j, heures: j.heures == null ? null : Number(j.heures), repos: j.existe && !j.reveil && !Number(j.heures) })) };
    modifie = false; ouvert = null;
  }
  const libre = (j) => j.etat === "ok" || j.etat === "retard";
  const tousVerrou = !P.jours.some(libre);
  const retard = P.jours.some((j) => j.etat === "retard");
  const limite = new Date(P.limite * 1000 - 1000), resteS = P.limite - maintenant();
  const resteTxt = resteS > 86400 ? `${Math.floor(resteS / 86400)} j ${Math.floor((resteS % 86400) / 3600)} h` : hms(resteS);
  const totalH = P.jours.reduce((s, j) => s + (j.repos ? 0 : Number(j.heures || 0)), 0);
  const nbReveils = P.jours.filter((j) => !j.repos && j.reveil).length;
  const travailles = P.jours.filter((j) => !j.repos && (j.reveil || j.heures));
  const modele = travailles[0] || { reveil: "07:00", heures: 10 };
  const joursActifs = P.jours.map((j, i) => (P.jours.some((x) => x.existe) ? !j.repos : i < 6));
  let statut;
  if (tousVerrou) statut = `<div class="info" style="margin-top:18px">${I.cal}<span><b class="t1">Verrouillé.</b> La limite était ${JOURS[limite.getDay()]} à minuit.</span></div>`;
  else if (retard) statut = `<div class="info" style="margin-top:18px;border-color:var(--rouge-l)">${I.cal}<span><b class="rouge">En retard : −1 point.</b> Tu peux encore le déposer une seule fois, pour les jours à venir.</span></div>`;
  else statut = `<div class="info" style="margin-top:18px">${I.cal}<span>À déposer avant <b class="t1">${JOURS[limite.getDay()]} ${limite.getDate()} ${MOIS[limite.getMonth()]} à minuit</b>. Ensuite, il est verrouillé.</span><span class="pastille" style="margin-left:auto">${resteS > 0 ? resteTxt : "—"}</span></div>`;

  $v.innerHTML = `
    <div class="surtitre">Ma semaine</div>
    <h1 class="titre">Programme</h1>
    <p class="titre-desc">Ton heure de réveil et tes heures de travail, jour par jour.</p>
    <div class="seg" style="margin-top:22px">
      <button data-sem="${lundiC}" class="${progSemaine === lundiC ? "actif" : ""}">Cette semaine<small>${dateCourte(lundiC)} – ${dateCourte(ajouterJours(lundiC, 6))}</small></button>
      <button data-sem="${lundiS}" class="${progSemaine === lundiS ? "actif" : ""}">Semaine prochaine<small>${dateCourte(lundiS)} – ${dateCourte(ajouterJours(lundiS, 6))}</small></button>
    </div>
    ${statut}
    <div class="prog-grille">
      ${tousVerrou ? "" : `<section>
        <div class="sect-tete"><h2>Remplir vite</h2><span>même chose sur les jours choisis</span></div>
        <div class="carte pile">
          <div class="rapide-grille">
            <label class="champ"><span>Réveil avant</span><input type="time" id="r-reveil" value="${echap(modele.reveil || "07:00")}"></label>
            <div class="champ"><span>Heures de travail</span><div class="pas petit-pas"><button type="button" data-pas="r-heures:-0.5">−</button><input id="r-heures" inputmode="decimal" value="${Number(modele.heures || 10)}"><button type="button" data-pas="r-heures:0.5">+</button></div></div>
          </div>
          <div class="champ"><span>Jours de travail</span><div class="jours-puces">${LETTRES.map((l, i) => `<button type="button" data-jp="${i}" class="${joursActifs[i] ? "actif" : ""}" ${libre(P.jours[i]) ? "" : "disabled style=\"opacity:.35\""}>${l}</button>`).join("")}</div></div>
          <button class="btn btn-plein" id="r-appliquer">Appliquer à la semaine</button>
        </div>
      </section>`}
      <section>
        <div class="sect-tete"><h2>Jour par jour</h2><span>touche un jour pour le modifier</span></div>
        <div class="carte liste semaine-liste">
          ${P.jours.map((j, i) => ligneJour(j, i, libre(j))).join("")}
          <div class="total-semaine"><span>Total de la semaine</span><span><b>${heuresTxt(totalH)}</b> de travail · <b>${nbReveils}</b> réveil${nbReveils > 1 ? "s" : ""}</span></div>
        </div>
      </section>
    </div>
    ${tousVerrou ? "" : `<div class="barre-enreg"><span>${modifie ? "Modifications pas encore enregistrées." : P.jours.some((j) => j.existe && !j.copie) ? "Programme déjà enregistré." : "Programme pas encore déposé."}</span><button class="btn ${modifie || !P.jours.some((j) => j.existe && !j.copie) ? "btn-blanc" : ""}" id="p-enreg">Enregistrer</button></div>`}`;

  $v.querySelectorAll("[data-sem]").forEach((b) => (b.onclick = () => {
    if (modifie && !confirm("Tes modifications ne sont pas enregistrées. Changer de semaine quand même ?")) return;
    progSemaine = b.dataset.sem; vueProgramme($v);
  }));
  $v.querySelectorAll("[data-jp]").forEach((b) => (b.onclick = () => b.classList.toggle("actif")));
  $v.querySelectorAll("[data-pas]").forEach((b) => (b.onclick = () => {
    const [id, pas] = b.dataset.pas.split(":"), el = document.getElementById(id);
    const v = Math.max(0, Math.min(20, (parseFloat(String(el.value).replace(",", ".")) || 0) + Number(pas)));
    el.value = v; el.dispatchEvent(new Event("input", { bubbles: true }));
  }));
  const app = $v.querySelector("#r-appliquer");
  if (app) app.onclick = () => {
    const rev = $v.querySelector("#r-reveil").value, h = parseFloat(String($v.querySelector("#r-heures").value).replace(",", ".")) || 0;
    if (!rev || !h) { toast("Mets une heure de réveil et un nombre d'heures.", true); return; }
    $v.querySelectorAll("[data-jp]").forEach((b) => {
      const j = P.jours[Number(b.dataset.jp)]; if (!libre(j)) return;
      if (b.classList.contains("actif")) { j.repos = false; j.reveil = rev; j.heures = h; } else { j.repos = true; j.reveil = null; j.heures = 0; }
    });
    modifie = true; vueProgramme($v, false); toast("Appliqué. Vérifie, puis enregistre.");
  };
  $v.querySelectorAll("[data-jour]").forEach((b) => (b.onclick = () => { const i = Number(b.dataset.jour); if (!libre(P.jours[i])) return; ouvert = ouvert === i ? null : i; vueProgramme($v, false); }));
  const ed = $v.querySelector(".edition");
  if (ed) {
    const j = P.jours[ouvert];
    const er = ed.querySelector("[name=reveil]"), eh = ed.querySelector("[name=heures]");
    if (er) er.oninput = (e) => { j.reveil = e.target.value; modifie = true; majLigne($v); };
    if (eh) eh.oninput = (e) => { j.heures = parseFloat(String(e.target.value).replace(",", ".")) || 0; modifie = true; majLigne($v); };
    ed.querySelector("[name=taches]").oninput = (e) => { j.taches = e.target.value; modifie = true; majLigne($v); };
    ed.querySelector("[name=repos]").onchange = (e) => { j.repos = e.target.checked; if (j.repos) { j.reveil = null; j.heures = 0; } else { j.reveil = j.reveil || "07:00"; j.heures = j.heures || 10; } modifie = true; vueProgramme($v, false); };
  }
  const en = $v.querySelector("#p-enreg");
  if (en) en.onclick = () => enregistrerProgramme($v, en);
}

function ligneJour(j, i, libre) {
  const d = dateDe(j.jour), auj = j.jour === E.jour;
  const resume = j.repos ? `<span class="jour-repos">Repos</span>`
    : (j.reveil || j.heures) ? `<span class="v">${I.reveil}${echap(j.reveil || "—")}</span><span class="v">${I.travail}${j.heures ? heuresTxt(j.heures) : "—"}</span>${j.taches ? `<span class="taches-mini">${echap(j.taches.split("\n")[0])}</span>` : ""}`
    : `<span class="jour-repos">À remplir</span>`;
  const ligne = `<button class="jour ${ouvert === i ? "ouvert" : ""} ${libre ? "" : "verrou"} ${auj ? "aujourdhui" : ""}" data-jour="${i}">
    <span class="jour-date"><small>${JOURS[d.getDay()].slice(0, 3)}${auj ? " · auj." : ""}</small><b>${d.getDate()}</b></span>
    <span class="jour-resume" data-resume="${i}">${resume}</span>
    ${j.copie ? `<span class="pastille rouge">repris</span>` : libre ? "<span></span>" : `<span class="pastille">verrouillé</span>`}
    ${libre ? I.chevron : "<span></span>"}
  </button>`;
  if (ouvert !== i) return ligne;
  return ligne + `<div class="edition">
    <label class="interrupteur"><span>Jour de repos</span><input type="checkbox" name="repos" ${j.repos ? "checked" : ""}></label>
    ${j.repos ? "" : `<div class="edition-haut">
      <label class="champ"><span>Réveil avant</span><input type="time" name="reveil" value="${echap(j.reveil || "")}"></label>
      <div class="champ"><span>Heures de travail</span><div class="pas petit-pas"><button type="button" data-pas="e-heures:-0.5">−</button><input id="e-heures" name="heures" inputmode="decimal" value="${j.heures ?? ""}"><button type="button" data-pas="e-heures:0.5">+</button></div></div>
    </div>`}
    <label class="champ"><span>Tâches les plus importantes</span><textarea name="taches" rows="2" maxlength="2000" placeholder="Ex : finir la pub, 20 prospects…">${echap(j.taches || "")}</textarea></label>
  </div>`;
}
function majLigne($v) {
  const el = $v.querySelector(`[data-resume="${ouvert}"]`); if (!el) return;
  const j = P.jours[ouvert];
  el.innerHTML = j.repos ? `<span class="jour-repos">Repos</span>` : `<span class="v">${I.reveil}${echap(j.reveil || "—")}</span><span class="v">${I.travail}${j.heures ? heuresTxt(j.heures) : "—"}</span>${j.taches ? `<span class="taches-mini">${echap(j.taches.split("\n")[0])}</span>` : ""}`;
  const barre = $v.querySelector(".barre-enreg span"); if (barre) barre.textContent = "Modifications pas encore enregistrées.";
  const bt = $v.querySelector("#p-enreg"); if (bt) bt.className = "btn btn-blanc";
}
async function enregistrerProgramme($v, bouton) {
  const libre = (j) => j.etat === "ok" || j.etat === "retard";
  const aFaire = P.jours.filter(libre);
  const manque = aFaire.find((j) => !j.repos && (!j.reveil || !j.heures));
  if (manque) { toast(`${maj(jourLong(manque.jour))} : mets le réveil et les heures, ou choisis « Repos ».`, true); ouvert = P.jours.indexOf(manque); vueProgramme($v, false); return; }
  bouton.disabled = true;
  try {
    const r = await rpc("enregistrer_programme", { p_jours: aFaire.map((j) => ({ jour: j.jour, reveil: j.repos ? "" : j.reveil, heures: j.repos ? 0 : j.heures, taches: j.taches || "" })) });
    modifie = false;
    toast(r.retard ? "Programme enregistré, en retard : −1 point." : "Programme enregistré ✓", r.retard);
    await charger(); vueProgramme($v);
  } catch (e) { toast(e.message, true); bouton.disabled = false; }
}

/* ---------- SEMAINE (compte rendu) ---------- */
async function vueSemaine($v) {
  $v.dataset.cr = "1";
  if (!semaineVue) semaineVue = E.lundi;
  $v.innerHTML = `<div class="surtitre">Compte rendu</div><h1 class="titre">Semaine</h1><div class="chargement" style="min-height:240px"><div class="attente"></div></div>`;
  let C;
  try { C = await rpc("compte_rendu", { p_lundi: semaineVue }); } catch (e) { $v.innerHTML = `<div class="carte">${echap(e.message)}</div>`; return; }
  if (vue !== "semaine") return;
  const dim = ajouterJours(C.lundi, 6), enCours = C.lundi === E.lundi;
  const lib = `${dateCourte(C.lundi)} – ${dateCourte(dim)}`;
  $v.innerHTML = `
    <div class="surtitre">Compte rendu</div>
    <h1 class="titre">Semaine</h1>
    <p class="titre-desc">${C.seuil} points = ${C.montant} DH, une fois par semaine. Le reste passe à la semaine suivante. Calcul automatique le lundi à 00 h ${deux(E.groupe.delai_min)}.</p>
    <div class="semaine-nav">
      <button class="btn" id="s-prec" aria-label="Semaine précédente">${I.gauche}</button>
      <div class="lib">${lib}<small>${enCours ? "semaine en cours" : C.lundi > E.lundi ? "à venir" : "terminée"}</small></div>
      <button class="btn" id="s-suiv" aria-label="Semaine suivante" ${C.lundi >= E.lundi ? "disabled" : ""}>${I.droite}</button>
    </div>
    <div class="cr-grille">${C.membres.map((m) => carteCR(m, C)).join("") || `<div class="carte t4">Rien cette semaine.</div>`}</div>
    <button class="btn btn-blanc btn-grand btn-plein" style="margin-top:16px" id="s-copier">${I.copier}Copier le compte rendu pour WhatsApp</button>`;
  $v.querySelector("#s-prec").onclick = () => { semaineVue = ajouterJours(semaineVue, -7); vueSemaine($v); };
  $v.querySelector("#s-suiv").onclick = () => { semaineVue = ajouterJours(semaineVue, 7); vueSemaine($v); };
  $v.querySelector("#s-copier").onclick = () => copier(texteCR(C, lib));
  $v.querySelectorAll("[data-photo]").forEach((el) => afficherPhoto(el, el.dataset.photo));
}

function chiffres(m, C) {
  if (m.bilan) return { total: m.bilan.total, payer: m.bilan.a_payer_dh, reste: m.bilan.report_sortie, regle: true, paye: m.bilan.paye };
  const total = Math.max(0, m.report_entree + m.points_semaine), payer = total >= C.seuil ? C.montant : 0;
  return { total, payer, reste: payer ? total - C.seuil : total, regle: false, paye: false };
}
function caseReveil(j) {
  if (!j.reveil_prevu) return `<span class="case vide" title="Repos"></span>`;
  if (j.reveil_clique) return j.a_l_heure === false ? `<span class="case ko" title="Réveillé à ${heureDe(j.reveil_clique)} (prévu ${j.reveil_prevu})">${I.ko}</span>` : `<span class="case ok" title="Réveillé à ${heureDe(j.reveil_clique)}">${I.ok}</span>`;
  if (j.futur || j.jour === E.jour) return `<span class="case" title="Prévu ${j.reveil_prevu}"></span>`;
  return `<span class="case ko" title="Pas réveillé (prévu ${j.reveil_prevu})">${I.ko}</span>`;
}
function caseHeures(j) {
  const obj = Number(j.heures_obj || 0) * 3600;
  if (!obj) return `<span class="case vide" title="Repos"></span>`;
  if (j.futur) return `<span class="case" title="${heuresTxt(j.heures_obj)} prévues"></span>`;
  const ok = j.bilan === true || (j.bilan == null && j.fait_s >= obj);
  if (j.bilan == null && !ok) return `<span class="case" title="${hm(j.fait_s || 0)} sur ${heuresTxt(j.heures_obj)} (journée en cours)"></span>`;
  return ok ? `<span class="case ok" title="${hm(j.fait_s || 0)} sur ${heuresTxt(j.heures_obj)}">${I.ok}</span>` : `<span class="case ko" title="${hm(j.fait_s || 0)} sur ${heuresTxt(j.heures_obj)}">${I.ko}</span>`;
}
function carteCR(m, C) {
  const c = chiffres(m, C);
  const badge = c.regle ? (c.payer ? (c.paye ? `<span class="pastille vert">Payé</span>` : `<span class="pastille rouge">${c.payer} DH à payer</span>`) : `<span class="pastille">Rien à payer</span>`) : `<span class="pastille">En cours</span>`;
  const heuresFaites = m.jours.reduce((s, j) => s + (j.fait_s || 0), 0);
  return `<div class="carte cr">
    <div class="cr-tete"><span class="avatar">${echap(initiale(m.nom))}</span><b>${echap(m.nom)}</b>${badge}</div>
    <div class="cr-chiffres">
      <div><b>${m.report_entree}</b><small>report</small></div>
      <div><b>${m.points_semaine}</b><small>cette semaine</small></div>
      <div class="${c.payer ? "paie" : ""}"><b>${c.payer} DH</b><small>${c.regle ? "à payer" : "si ça s'arrête là"}</small></div>
    </div>
    <div class="cr-jours">
      <span></span>${m.jours.map((j) => `<span class="j">${JOURS[dateDe(j.jour).getDay()].charAt(0).toUpperCase()}</span>`).join("")}
      <span class="lib">Réveil</span>${m.jours.map(caseReveil).join("")}
      <span class="lib">Heures</span>${m.jours.map(caseHeures).join("")}
    </div>
    <div class="cr-reste">Total <b>${c.total} point${c.total > 1 ? "s" : ""}</b> · <b>${c.reste}</b> reporté${c.reste > 1 ? "s" : ""} sur la semaine suivante · <b>${hm(heuresFaites)}</b> travaillées</div>
    ${m.points.length ? `<ul class="cr-points">${m.points.map((p) => `<li><b class="${p.valeur < 0 ? "plus" : ""}">${p.valeur > 0 ? "−" + p.valeur : "+" + Math.abs(p.valeur)}</b><span>${echap(jourMoyen(p.jour))} · ${echap(p.raison)}</span></li>`).join("")}</ul>` : `<div class="cr-reste vert">Aucun point perdu.</div>`}
  </div>`;
}
function texteCR(C, lib) {
  const l = [`*COMPTE RENDU · ${lib}*`, `${C.seuil} points = ${C.montant} DH`, ""];
  for (const m of C.membres) {
    const c = chiffres(m, C), jours = m.jours.filter((j) => !j.futur);
    const rev = jours.filter((j) => j.reveil_prevu), revOk = rev.filter((j) => j.reveil_clique && j.a_l_heure !== false).length;
    const trav = jours.filter((j) => Number(j.heures_obj) > 0), travOk = trav.filter((j) => j.bilan === true || (j.bilan == null && j.fait_s >= Number(j.heures_obj) * 3600)).length;
    const heures = jours.reduce((s, j) => s + (j.fait_s || 0), 0);
    l.push(`*${m.nom.toUpperCase()}*`);
    l.push(`Réveils à l'heure : ${revOk}/${rev.length}`);
    l.push(`Heures tenues : ${travOk}/${trav.length} jours (${hm(heures)} au total)`);
    l.push(`Points : ${m.points_semaine} + ${m.report_entree} reporté(s) = ${c.total}`);
    l.push(c.payer ? `➡️ ${c.payer} DH à payer, ${c.reste} point(s) pour la semaine prochaine${c.paye ? " (payé ✅)" : ""}` : `➡️ Rien à payer, ${c.reste} point(s) reporté(s)`);
    l.push("");
  }
  return l.join("\n").trim();
}
async function copier(txt) {
  try { await navigator.clipboard.writeText(txt); toast("Copié. Colle-le dans le groupe."); }
  catch (_) { ouvrirModale(`<div class="boite"><h3>Compte rendu</h3><textarea class="saisie" rows="14" readonly style="margin:14px 0">${echap(txt)}</textarea><button class="btn btn-plein" data-fermer>Fermer</button></div>`, null, (mo) => mo.querySelector("textarea").select()); }
}

/* ---------- ADMIN ---------- */
async function vueAdmin($v) {
  $v.dataset.adm = "1";
  if (!E.moi.admin) { location.hash = "#/groupe"; return; }
  $v.innerHTML = `<div class="surtitre">Réservé à l'admin</div><h1 class="titre">Admin</h1><div class="chargement" style="min-height:240px"><div class="attente"></div></div>`;
  let A;
  try { A = await rpc("admin_lire"); } catch (e) { $v.innerHTML = `<div class="carte">${echap(e.message)}</div>`; return; }
  if (vue !== "admin") return;
  const R = A.reglages, lien = location.origin + location.pathname;
  $v.innerHTML = `
    <div class="surtitre">Réservé à l'admin</div>
    <h1 class="titre">Admin</h1>
    <p class="titre-desc">Les règles tournent toutes seules. Ici : inviter, paiements, corrections.</p>
    <div class="accueil-grille">
      <section>
        <div class="sect-tete"><h2>Inviter</h2><span>notifications ${R.notifications ? `<span class="vert">branchées</span>` : `<span class="rouge">pas branchées</span>`}</span></div>
        <div class="carte pile">
          <div><div class="t4 petit">Code du groupe</div><div class="code-grand">${echap(R.code_groupe)}</div></div>
          <button class="btn btn-blanc btn-plein" id="a-invit">${I.copier}Copier l'invitation (lien + code)</button>
        </div>
        <div class="sect-tete"><h2>Paiements</h2><span>coche quand c'est payé</span></div>
        <div class="carte liste">
          ${A.paiements.length ? `<table class="tab"><thead><tr><th>Semaine</th><th>Membre</th><th>Montant</th><th class="d">Payé</th></tr></thead><tbody>
          ${A.paiements.map((p) => `<tr><td>${echap(dateCourte(p.lundi))}</td><td class="t1">${echap(p.nom)}</td><td class="nombre">${p.a_payer_dh} DH</td><td class="d"><label class="interrupteur" style="border:0;height:auto;padding:0;justify-content:flex-end"><input type="checkbox" data-paye="${p.membre}|${p.lundi}" ${p.paye ? "checked" : ""}></label></td></tr>`).join("")}
          </tbody></table>` : `<div class="ligne"><span class="t4">Aucun paiement pour l'instant.</span></div>`}
        </div>
        <div class="sect-tete"><h2>Corriger un point</h2><span>visible par tous</span></div>
        <form class="carte pile" id="a-point">
          <label class="champ"><span>Membre</span><select name="membre">${A.membres.filter((m) => m.actif).map((m) => `<option value="${m.id}">${echap(m.nom)}</option>`).join("")}</select></label>
          <label class="champ"><span>Raison</span><input name="raison" required maxlength="140" placeholder="Ex : coupure internet vérifiée"></label>
          <div class="rangee"><button class="btn" type="submit" data-v="-1">Retirer 1 point</button><button class="btn btn-blanc" type="submit" data-v="1">Ajouter 1 point</button></div>
        </form>
      </section>
      <section>
        <div class="sect-tete"><h2>Membres</h2><span>${A.membres.length}</span></div>
        <div class="carte liste">
          <table class="tab"><thead><tr><th>Membre</th><th>Notifs</th><th>Actif</th><th class="d">Admin</th></tr></thead><tbody>
          ${A.membres.map((m) => `<tr><td><span class="t1">${echap(m.nom)}</span><br><span class="t4 petit">${echap(m.pseudo)}</span></td>
            <td>${m.notifs ? `<span class="vert">✓</span>` : `<span class="t4">—</span>`}</td>
            <td><label class="interrupteur" style="border:0;height:auto;padding:0"><input type="checkbox" data-actif="${m.id}" ${m.actif ? "checked" : ""}></label></td>
            <td class="d"><label class="interrupteur" style="border:0;height:auto;padding:0;justify-content:flex-end"><input type="checkbox" data-adm="${m.id}" ${m.admin ? "checked" : ""} ${m.id === E.moi.id ? "disabled" : ""}></label></td></tr>`).join("")}
          </tbody></table>
        </div>
        <div class="sect-tete"><h2>Réglages</h2></div>
        <form class="carte pile" id="a-regl">
          <label class="champ"><span>Nom du groupe</span><input name="nom_groupe" value="${echap(E.groupe.nom)}" maxlength="40"></label>
          <label class="champ"><span>Date de début (aucun point avant)</span><input type="date" name="debut" value="${echap(R.debut)}"></label>
          <div class="rapide-grille">
            <label class="champ"><span>Points pour payer</span><input type="number" name="seuil_points" min="1" value="${R.seuil_points}"></label>
            <label class="champ"><span>Montant (DH)</span><input type="number" name="montant_dh" min="0" value="${R.montant_dh}"></label>
          </div>
          <label class="champ"><span>Code du groupe</span><input name="code_groupe" value="${echap(R.code_groupe)}" maxlength="12" autocapitalize="characters"></label>
          <button class="btn btn-blanc btn-plein" type="submit">Enregistrer les réglages</button>
        </form>
        <button class="btn btn-fantome btn-plein" style="margin-top:12px" id="a-deco">Se déconnecter</button>
      </section>
    </div>`;
  $v.querySelector("#a-invit").onclick = () => copier(`Le groupe passe sur une appli, tout est compté automatiquement (réveil, heures, points, compte rendu).\nLien : ${lien}\n1. « Créer mon compte », code du groupe : ${R.code_groupe}\n2. Ajoute-la à l'écran d'accueil et active les notifications\n3. Onglet Programme : ton réveil et tes heures pour chaque jour, puis Enregistrer (chaque semaine avant dimanche minuit)\n4. Chaque matin : « Je suis réveillé » + photo AVANT ton heure\n5. Pour travailler : onglet Chrono. Seul le temps chronométré compte\n${R.seuil_points} points = ${R.montant_dh} DH, le reste passe à la semaine suivante.`);
  const bascule = (sel, fn) => $v.querySelectorAll(sel).forEach((el) => (el.onchange = async () => { try { await fn(el); toast("Enregistré."); } catch (e) { toast(e.message, true); el.checked = !el.checked; } }));
  bascule("[data-paye]", (el) => { const [m, l] = el.dataset.paye.split("|"); return rpc("admin_payer", { p_membre: m, p_lundi: l, p_paye: el.checked }); });
  bascule("[data-actif]", (el) => rpc("admin_membre", { p_membre: el.dataset.actif, p_actif: el.checked, p_admin: null }));
  bascule("[data-adm]", (el) => rpc("admin_membre", { p_membre: el.dataset.adm, p_actif: null, p_admin: el.checked }));
  const fp = $v.querySelector("#a-point");
  fp.onsubmit = async (ev) => {
    ev.preventDefault();
    const val = Number(ev.submitter?.dataset.v || 1), fd = new FormData(fp);
    try { await rpc("admin_point", { p_membre: fd.get("membre"), p_valeur: val, p_raison: fd.get("raison") }); toast(val > 0 ? "Point ajouté." : "Point retiré."); fp.reset(); await charger(); }
    catch (e) { toast(e.message, true); }
  };
  const fr = $v.querySelector("#a-regl");
  fr.onsubmit = async (ev) => {
    ev.preventDefault();
    try { await rpc("admin_reglages", { p: Object.fromEntries(new FormData(fr).entries()) }); toast("Réglages enregistrés."); await charger(); vueAdmin($v); }
    catch (e) { toast(e.message, true); }
  };
  $v.querySelector("#a-deco").onclick = async () => { if (sb) await sb.auth.signOut(); location.hash = "#/groupe"; ecranConnexion(); };
}

/* ---------- fenêtres ---------- */
let surFermeture = null;
function ouvrirModale(html, quandFerme = null, apres = null, type = "") {
  if (surFermeture) { const f = surFermeture; surFermeture = null; f(); }
  $modale.innerHTML = html; $modale.hidden = false; $modale.dataset.type = type;
  surFermeture = quandFerme;
  $modale.querySelectorAll("[data-fermer]").forEach((b) => (b.onclick = fermerModale));
  $modale.onclick = (ev) => { if (ev.target === $modale && type !== "verif") fermerModale(); };
  if (apres) apres($modale);
}
function fermerModale() {
  $modale.hidden = true; $modale.innerHTML = ""; $modale.dataset.type = "";
  if (surFermeture) { const f = surFermeture; surFermeture = null; f(); }
}

demarrer();
