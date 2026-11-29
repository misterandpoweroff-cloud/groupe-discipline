/* GROUPE DISCIPLINE : l'appli (téléphone + PC).
   Tout ce qui compte (heures, réveil, points) est décidé par le serveur, avec son heure à lui.
   Pages : #/groupe · #/chrono · #/programme · #/semaine · #/admin */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { SUPABASE_URL, SUPABASE_CLE, VAPID_PUBLIQUE, DOMAINE_PSEUDO } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_CLE, { auth: { persistSession: true, autoRefreshToken: true } });
const $app = document.getElementById("app");
const $modale = document.getElementById("modale");
const $toast = document.getElementById("toast");

let E = null;              // état renvoyé par le serveur
let decalage = 0;          // heure serveur − heure du téléphone (secondes)
let session = null;
let vue = "groupe";
let tic = null, rafr = null;
let choixDuree = lireLocal("gd-duree", 120);
let semaineVue = null;     // lundi affiché dans « Semaine »
let progSemaine = null;    // lundi affiché dans « Programme »
let verifAffichee = null;  // limite de la question « Toujours là ? » déjà affichée
let installation = null;   // invitation « Installer l'appli » (Android / PC)
const photos = new Map();  // chemin → { url, expire }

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
const jourLong = (iso) => { const d = dateDe(iso); return `${JOURS[d.getDay()]} ${d.getDate()}/${deux(d.getMonth() + 1)}`; };
const jourCourt = (iso) => { const d = dateDe(iso); return `${JOURS[d.getDay()].slice(0, 3)}. ${d.getDate()}`; };
const ajouterJours = (iso, n) => { const d = dateDe(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`; };
const heuresTxt = (h) => { const n = Number(h || 0); if (!n) return "0 h"; const H = Math.floor(n), M = Math.round((n - H) * 60); return M ? `${H} h ${deux(M)}` : `${H} h`; };
const initiale = (n) => (n || "?").trim().charAt(0).toUpperCase();

function toast(msg, mal = false) {
  $toast.textContent = msg; $toast.className = mal ? "mal" : ""; $toast.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { $toast.hidden = true; }, mal ? 5000 : 2600);
}

async function rpc(nom, args = {}) {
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
    const fois = fort ? 3 : 1;
    for (let i = 0; i < fois; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "square"; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.35);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.35 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.35 + 0.25);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + i * 0.35); o.stop(ctx.currentTime + i * 0.35 + 0.3);
    }
    if (navigator.vibrate) navigator.vibrate(fort ? [300, 120, 300, 120, 300] : 150);
  } catch (_) { /* rien */ }
}

const ICONES = {
  groupe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.3 5 2.6 5 5.8"/></svg>',
  chrono: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.6 1.8M9.5 2.5h5M12 2.5V6"/></svg>',
  programme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M8 17h6"/></svg>',
  semaine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.4-7.5 9.5-4.3-1.1-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2 2 4-4"/></svg>',
};

/* ---------- démarrage ---------- */
async function demarrer() {
  if (SUPABASE_URL.startsWith("A_REMPLIR")) {
    $app.innerHTML = `<div class="accueil"><div class="logo">Groupe<br><span>Discipline</span></div><p class="slogan">L'appli n'est pas encore branchée à sa base (config.js à remplir).</p></div>`;
    return;
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => null);
    navigator.serviceWorker.addEventListener("message", (ev) => {
      if (ev.data && ev.data.type === "aller") { const h = new URL(ev.data.url).hash; if (h) location.hash = h; }
    });
  }
  window.addEventListener("beforeinstallprompt", (ev) => { ev.preventDefault(); installation = ev; if (vue === "groupe") dessiner(); });
  window.addEventListener("hashchange", () => { lireVue(); dessiner(true); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && session) charger(); });
  document.addEventListener("keydown", clavier);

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
    if (!$app.querySelector("main")) squelette();
    dessiner();
    verifierQuestion();
    relancerMinuteries();
  } catch (e) {
    if (/reconnecte/i.test(e.message)) { await sb.auth.signOut(); return ecranConnexion(); }
    if (!E) $app.innerHTML = `<div class="accueil"><div class="logo">Groupe<br><span>Discipline</span></div><p class="slogan">${echap(e.message)}</p><button class="btn ivoire" onclick="location.reload()">Réessayer</button></div>`;
    else toast(e.message, true);
  }
}

function relancerMinuteries() {
  clearInterval(tic); clearInterval(rafr);
  tic = setInterval(battre, 1000);
  const enCours = E && E.moi.bloc && !E.moi.bloc.en_pause;
  rafr = setInterval(charger, enCours ? 15000 : 30000);
}

/* ---------- connexion ---------- */
function ecranConnexion(onglet = "connexion") {
  clearInterval(tic); clearInterval(rafr); E = null;
  $app.innerHTML = `
  <div class="accueil">
    <div class="logo">Groupe<br><span>Discipline</span></div>
    <p class="slogan">Réveil, programme, chrono, points. Tout est vérifié.</p>
    <div class="onglets">
      <button data-onglet="connexion" class="${onglet === "connexion" ? "actif" : ""}">Se connecter</button>
      <button data-onglet="creation" class="${onglet === "creation" ? "actif" : ""}">Créer mon compte</button>
    </div>
    <form id="f-auth" class="pile" autocomplete="on">
      ${onglet === "creation" ? `
      <label class="champ"><span>Code du groupe</span><input name="code" required autocapitalize="characters" placeholder="Donné par l'admin"></label>
      <label class="champ"><span>Prénom (affiché au groupe)</span><input name="nom" required maxlength="24"></label>` : ""}
      <label class="champ"><span>Pseudo</span><input name="pseudo" required autocomplete="username" autocapitalize="none" maxlength="24"></label>
      <label class="champ"><span>Mot de passe</span><input name="mdp" type="password" required minlength="6" autocomplete="${onglet === "creation" ? "new-password" : "current-password"}"></label>
      <div class="erreur" id="err"></div>
      <button class="btn rouge large" type="submit">${onglet === "creation" ? "Créer mon compte" : "Entrer"}</button>
    </form>
  </div>`;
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
      if (onglet === "creation") {
        const code = String(fd.get("code") || "");
        if (!(await rpc("verifier_code", { p_code: code }))) throw new Error("Code du groupe incorrect.");
        const { data, error } = await sb.auth.signUp({ email: emailDe(pseudo), password: fd.get("mdp") });
        if (error) throw new Error(traduire(error.message));
        if (!data.session) throw new Error("Compte créé mais pas connecté : l'admin doit couper la confirmation par e-mail dans Supabase.");
        session = data.session;
        await rpc("rejoindre", { p_code: code, p_pseudo: pseudo, p_nom: String(fd.get("nom") || "") });
      } else {
        const { data, error } = await sb.auth.signInWithPassword({ email: emailDe(pseudo), password: fd.get("mdp") });
        if (error) throw new Error(traduire(error.message));
        session = data.session;
      }
      $app.innerHTML = `<div class="chargement"><div class="anneau-attente"></div></div>`;
      await charger();
    } catch (e) { err.textContent = e.message; bouton.disabled = false; }
  };
}

function ecranRejoindre() {
  $app.innerHTML = `
  <div class="accueil">
    <div class="logo">Groupe<br><span>Discipline</span></div>
    <p class="slogan">Ton compte existe mais tu n'es pas encore dans le groupe.</p>
    <form id="f-rej" class="pile">
      <label class="champ"><span>Code du groupe</span><input name="code" required autocapitalize="characters"></label>
      <label class="champ"><span>Prénom (affiché au groupe)</span><input name="nom" required maxlength="24"></label>
      <div class="erreur" id="err"></div>
      <button class="btn rouge large" type="submit">Rejoindre</button>
      <button class="btn fantome large" type="button" id="deco">Changer de compte</button>
    </form>
  </div>`;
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

/* ---------- squelette + navigation ---------- */
function squelette() {
  $app.innerHTML = `
  <header class="entete"><div class="entete-ligne">
    <div class="marque" id="marque"></div>
    <div class="mes-points" id="mes-points"></div>
  </div></header>
  <nav class="nav"><div class="nav-int" id="nav"></div></nav>
  <main id="vue"></main>`;
}

function dessinerNav() {
  const onglets = [["groupe", "Groupe"], ["chrono", "Chrono"], ["programme", "Programme"], ["semaine", "Semaine"]];
  if (E.moi.admin) onglets.push(["admin", "Admin"]);
  document.getElementById("nav").innerHTML = onglets
    .map(([k, l]) => `<a href="#/${k}" class="${vue === k ? "actif" : ""}">${ICONES[k]}<span>${l}</span></a>`).join("");
  const g = E.groupe, moi = E.membres.find((m) => m.id === E.moi.id) || { points_semaine: 0, report: 0 };
  const total = moi.points_semaine + moi.report;
  document.getElementById("marque").innerHTML = `${echap(g.nom.split(" ")[0])} <span>${echap(g.nom.split(" ").slice(1).join(" "))}</span>`;
  const mp = document.getElementById("mes-points");
  mp.textContent = `${total} / ${g.seuil} pts`;
  mp.className = "mes-points" + (total >= g.seuil ? " alerte" : "");
  mp.title = `Points de la semaine : ${moi.points_semaine} · report : ${moi.report}`;
}

function dessiner(changementVue = false) {
  if (!E) return;
  if (!$app.querySelector("main")) squelette();
  dessinerNav();
  const $v = document.getElementById("vue");
  if (vue === "groupe") vueGroupe($v);
  else if (vue === "chrono") vueChrono($v);
  else if (vue === "programme") { if (changementVue || !$v.dataset.prog) vueProgramme($v); }
  else if (vue === "semaine") { if (changementVue || !$v.dataset.cr) vueSemaine($v); }
  else if (vue === "admin") { if (changementVue || !$v.dataset.admin) vueAdmin($v); }
  if (vue !== "programme") delete $v.dataset.prog;
  if (vue !== "semaine") delete $v.dataset.cr;
  if (vue !== "admin") delete $v.dataset.admin;
  if (changementVue) window.scrollTo(0, 0);
}

/* ---------- GROUPE ---------- */
function vueGroupe($v) {
  const moi = E.membres.find((m) => m.id === E.moi.id);
  const autres = E.membres.filter((m) => m.id !== E.moi.id);
  $v.innerHTML = `
    <h1 class="titre">${echap(jourLong(E.jour))}</h1>
    <p class="sous-titre">${dateDe(E.jour) < dateDe(E.groupe.debut) ? `Le groupe démarre le ${echap(jourLong(E.groupe.debut))}. Dépose ton programme avant.` : "Chacun voit tout. Tout est vérifié par l'heure du serveur."}</p>
    ${carteReveil()}
    ${bandeaux(moi)}
    <div class="section"><h2>Moi</h2>${carteMembre(moi, true)}</div>
    <div class="section"><h2>Le groupe</h2>${autres.length ? autres.map((m) => carteMembre(m)).join("") : `<div class="carte discret">Personne d'autre pour l'instant. Donne le code du groupe aux autres.</div>`}</div>`;
  $v.querySelectorAll("[data-photo]").forEach((el) => afficherPhoto(el, el.dataset.photo));
  $v.querySelectorAll("[data-grande]").forEach((el) => (el.onclick = () => photoGrande(el.dataset.grande, el.dataset.nom)));
  const br = $v.querySelector("#btn-reveil"); if (br) br.onclick = ouvrirCamera;
  const bn = $v.querySelector("#btn-notifs"); if (bn) bn.onclick = activerNotifs;
  const bi = $v.querySelector("#btn-installer"); if (bi) bi.onclick = async () => { installation.prompt(); await installation.userChoice; installation = null; dessiner(); };
}

function carteReveil() {
  const b = E.moi.bouton_reveil, t = maintenant();
  if (!b || !b.heure) {
    if (b && b.deja) return `<div class="section"><div class="carte"><span class="pastille vert">Réveil noté à ${heureDe(b.clique_le)}</span></div></div>`;
    return `<div class="section"><div class="carte discret">Pas de réveil prévu aujourd'hui dans ton programme.</div></div>`;
  }
  if (b.deja) {
    return `<div class="section"><div class="carte"><div class="bandeau">
      <div><div class="tres-discret">RÉVEIL PRÉVU ${echap(b.heure)}</div><div class="reveil-heure">${heureDe(b.clique_le)}</div></div>
      <div class="espace"></div>
      ${b.a_l_heure === false ? `<span class="pastille rouge">En retard · −1</span>` : `<span class="pastille vert">À l'heure ✔</span>`}
    </div></div></div>`;
  }
  if (t < b.ouvre_a) {
    return `<div class="section"><div class="carte"><div class="tres-discret">TON RÉVEIL</div>
      <div class="reveil-heure">${echap(b.heure)}</div>
      <p class="discret" style="margin:8px 0 0">Le bouton « Je suis réveillé » s'ouvre à ${heureDe(b.ouvre_a)} (${E.groupe.ouverture_min} min avant).</p></div></div>`;
  }
  const reste = b.limite - t;
  return `<div class="section"><div class="carte reveil-carte pile">
    <div class="bandeau"><div><div class="tres-discret">RÉVEIL PRÉVU</div><div class="reveil-heure">${echap(b.heure)}</div></div>
    <div class="espace"></div>
    ${reste > 0 ? `<div class="centre"><div class="tres-discret">IL RESTE</div><div class="compte" data-compte="${b.limite}">${hms(reste)}</div></div>` : `<span class="pastille rouge">Heure passée · −1</span>`}</div>
    <button class="btn rouge enorme" id="btn-reveil">Je suis réveillé</button>
    <p class="tres-discret" style="margin:0">Une photo prise en direct est demandée. Le groupe la voit.</p>
  </div></div>`;
}

function bandeaux(moi) {
  let h = "";
  const enStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!enStandalone && installation) {
    h += `<div class="carte bandeau"><p><b>Installe l'appli</b> sur ton écran d'accueil.</p><button class="btn petit ivoire" id="btn-installer">Installer</button></div>`;
  } else if (!enStandalone && ios) {
    h += `<div class="carte bandeau"><p><b>Sur iPhone :</b> touche Partager puis « Sur l'écran d'accueil ». Les notifications marchent seulement comme ça.</p></div>`;
  }
  if ("Notification" in window && "serviceWorker" in navigator && "PushManager" in window && Notification.permission !== "granted" && !lireLocal("gd-notifs-refus", false)) {
    h += `<div class="carte bandeau"><p><b>Active les notifications</b> : rappel du réveil, « Toujours là ? » du chrono, points perdus.</p><button class="btn petit rouge" id="btn-notifs">Activer</button></div>`;
  } else if ("Notification" in window && Notification.permission === "granted") {
    abonnerEnSilence();
  }
  if (moi && !moi.programme_suivant && [5, 6, 0].includes(dateDe(E.jour).getDay())) {
    h += `<div class="carte bandeau"><p><b>Programme de la semaine prochaine</b> pas encore déposé. Avant dimanche minuit, sinon −1.</p><a class="btn petit ivoire" href="#/programme">Le faire</a></div>`;
  }
  return h ? `<div class="section pile">${h}</div>` : "";
}

function carteMembre(m, estMoi = false) {
  if (!m) return "";
  const obj = Number(m.heures_obj || 0) * 3600;
  const fait = m.fait_s + (m.travaille ? maintenant() - E.maintenant : 0);
  const pct = obj ? Math.min(100, (fait / obj) * 100) : 0;
  let statut;
  if (m.travaille) statut = `<span class="pastille vert"><i class="point-vivant"></i>Travaille</span>`;
  else if (m.reveil_clique) statut = m.a_l_heure === false ? `<span class="pastille rouge">Réveil en retard</span>` : `<span class="pastille">Réveillé ${heureDe(m.reveil_clique)}</span>`;
  else if (m.reveil_prevu) statut = `<span class="pastille">Pas encore réveillé</span>`;
  else statut = `<span class="pastille">Repos</span>`;
  const total = m.points_semaine + m.report;
  return `<div class="carte membre ${estMoi ? "moi" : ""}">
    <button class="avatar" ${m.reveil_photo ? `data-photo="${echap(m.reveil_photo)}" data-grande="${echap(m.reveil_photo)}" data-nom="${echap(m.nom)}"` : ""} aria-label="Photo du réveil">${echap(initiale(m.nom))}</button>
    <div>
      <div class="membre-tete"><span class="membre-nom">${echap(m.nom)}</span>${statut}</div>
      <div class="membre-lignes">
        <span class="discret">Réveil prévu</span><span class="v">${m.reveil_prevu ? echap(m.reveil_prevu) + (m.reveil_clique ? ` → ${heureDe(m.reveil_clique)} ${m.a_l_heure === false ? '<span class="ko">✗</span>' : '<span class="ok">✔</span>'}` : "") : "—"}</span>
        <span class="discret">Travail aujourd'hui</span><span class="v" ${m.travaille ? `data-vivant="${m.fait_s}"` : ""} data-obj="${obj}">${hm(fait)} / ${obj ? heuresTxt(m.heures_obj) : "—"}</span>
        <span class="discret">Points semaine</span><span class="v ${total >= E.groupe.seuil ? "ko" : ""}">${m.points_semaine}${m.report ? ` + ${m.report} reporté${m.report > 1 ? "s" : ""}` : ""}</span>
      </div>
      ${obj ? `<div class="barre ${fait >= obj ? "ok" : ""}" style="margin-top:8px"><i style="width:${pct}%"></i></div>` : ""}
      ${m.taches ? `<div class="taches">${echap(m.taches)}</div>` : ""}
    </div>
  </div>`;
}

async function urlPhoto(chemin) {
  const c = photos.get(chemin);
  if (c && c.expire > Date.now()) return c.url;
  const { data, error } = await sb.storage.from("reveils").createSignedUrl(chemin, 3600);
  if (error) return null;
  photos.set(chemin, { url: data.signedUrl, expire: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}
async function afficherPhoto(el, chemin) {
  const url = await urlPhoto(chemin);
  if (url && el.isConnected) el.innerHTML = `<img src="${echap(url)}" alt="">`;
}
async function photoGrande(chemin, nom) {
  const url = await urlPhoto(chemin);
  if (!url) return;
  ouvrirModale(`<div class="boite pile"><h3>Réveil de ${echap(nom)}</h3><img class="photo-grande" src="${echap(url)}" alt=""><button class="btn large" data-fermer>Fermer</button></div>`);
}

/* ---------- photo du réveil ---------- */
let flux = null;
async function ouvrirCamera() {
  ouvrirModale(`<div class="boite pile">
    <h3>Je suis réveillé</h3>
    <p class="discret" style="margin:0">Prends une photo maintenant. L'heure retenue est celle du serveur.</p>
    <div class="camera" id="cam"><video id="video" playsinline autoplay muted></video></div>
    <div class="erreur" id="cam-err"></div>
    <button class="btn rouge enorme" id="cliquer">Prendre la photo</button>
    <button class="btn fantome large" data-fermer>Annuler</button>
  </div>`, fermerCamera);
  const video = document.getElementById("video");
  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 720 } }, audio: false });
    video.srcObject = flux;
  } catch (e) {
    document.getElementById("cam").hidden = true;
    document.getElementById("cam-err").textContent = "Caméra indisponible (refusée ou absente). Tu peux valider sans photo : le groupe verra « sans photo ».";
    const b = document.getElementById("cliquer"); b.textContent = "Valider sans photo";
    b.onclick = () => envoyerReveil(null);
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
      const { error } = await sb.storage.from("reveils").upload(chemin, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw new Error("Photo pas envoyée : " + error.message);
      await envoyerReveil(chemin);
    } catch (e) { document.getElementById("cam-err").textContent = e.message; b.disabled = false; b.textContent = "Réessayer"; }
  };
}
function fermerCamera() { if (flux) { flux.getTracks().forEach((t) => t.stop()); flux = null; } }
async function envoyerReveil(chemin) {
  try {
    const r = await rpc("je_suis_reveille", { p_photo: chemin });
    fermerModale();
    toast(r.a_l_heure === false ? "Réveil noté, mais en retard : −1 point." : "Réveil noté. Bonne journée de travail.", r.a_l_heure === false);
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
    if (p !== "granted") { ecrireLocal("gd-notifs-refus", true); toast("Notifications refusées. Tu peux les autoriser dans les réglages du navigateur.", true); dessiner(); return; }
    await abonner();
    toast("Notifications activées sur cet appareil.");
    dessiner();
  } catch (e) { toast("Notifications impossibles ici : " + e.message, true); }
}
let aboFait = false;
function abonnerEnSilence() { if (aboFait) return; aboFait = true; abonner().catch(() => { aboFait = false; }); }

/* ---------- CHRONO ---------- */
function vueChrono($v) {
  const moi = E.membres.find((m) => m.id === E.moi.id) || {};
  const b = E.moi.bloc;
  const obj = Number(moi.heures_obj || 0) * 3600;
  const enCours = b && !b.en_pause;
  const faitJour = moi.fait_s + (enCours ? maintenant() - E.maintenant : 0);
  const R = 118, TOUR = 2 * Math.PI * R;
  let anneau = "";
  if (b) {
    const faitBloc = b.fait_s + (enCours ? maintenant() - E.maintenant : 0);
    const cible = b.objectif_min ? b.objectif_min * 60 : 0;
    const pct = cible ? Math.min(1, faitBloc / cible) : (faitBloc % 3600) / 3600;
    anneau = `
      <div class="anneau ${enCours ? "" : "pause"}">
        <svg viewBox="0 0 260 260"><circle class="fond" cx="130" cy="130" r="${R}" fill="none" stroke-width="12"/>
        <circle class="plein" id="plein" cx="130" cy="130" r="${R}" fill="none" stroke-width="12" stroke-linecap="round" stroke-dasharray="${TOUR}" stroke-dashoffset="${TOUR * (1 - pct)}"/></svg>
        <div class="anneau-centre">
          <div class="anneau-sous">${enCours ? "En cours" : "En pause"}</div>
          <div class="anneau-temps" id="t-bloc">${hms(cible ? Math.max(0, cible - faitBloc) : faitBloc)}</div>
          <div class="anneau-sous">${cible ? `reste sur ${hm(cible)}` : "bloc libre"}</div>
        </div>
      </div>
      <div class="rangee" style="width:100%;margin-top:16px">
        ${enCours ? `<button class="btn ivoire" id="c-pause">Pause</button>` : `<button class="btn rouge" id="c-reprendre">Reprendre</button>`}
        <button class="btn" id="c-fin">Terminer</button>
      </div>
      <p class="tres-discret centre" style="margin:12px 0 0">« Toujours là ? » arrive au hasard toutes les ${E.groupe.verif_min} à ${E.groupe.verif_max} min. Sans réponse en ${E.groupe.reponse_min} min, le chrono se met en pause et le temps après la question ne compte pas.${window.matchMedia("(pointer:fine)").matches ? " Barre d'espace = pause / reprendre." : ""}</p>`;
  } else {
    const opts = [[30, "30 min"], [60, "1 h"], [120, "2 h"], [180, "3 h"], [240, "4 h"], [0, "Libre"]];
    anneau = `
      <div class="anneau-sous" style="margin-bottom:10px">Durée du bloc</div>
      <div class="durees">${opts.map(([v, l]) => `<button data-duree="${v}" class="${choixDuree === v ? "actif" : ""}">${l}</button>`).join("")}</div>
      <button class="btn rouge enorme" id="c-go" style="margin-top:14px">Démarrer</button>
      <p class="tres-discret centre" style="margin:12px 0 0">Seul le temps chronométré compte. Un seul chrono à la fois, sur le téléphone ou le PC.</p>`;
  }
  $v.innerHTML = `
    <h1 class="titre">Chrono</h1>
    <p class="sous-titre">${echap(jourLong(E.jour))} · la journée se ferme à minuit ${deux(E.groupe.delai_min)}.</p>
    <div class="section"><div class="carte">
      <div class="jour-total"><span class="discret">Aujourd'hui</span><b id="t-jour">${hm(faitJour)}</b><span class="discret">sur ${obj ? heuresTxt(moi.heures_obj) : "—"}</span></div>
      ${obj ? `<div class="barre ${faitJour >= obj ? "ok" : ""}"><i id="b-jour" style="width:${Math.min(100, (faitJour / obj) * 100)}%"></i></div>
      <p class="tres-discret" style="margin:8px 0 0" id="r-jour">${faitJour >= obj ? "Objectif du jour atteint ✔" : `Il manque ${hm(obj - faitJour)}.`}</p>` : `<p class="tres-discret" style="margin:0">Pas d'heures prévues aujourd'hui dans ton programme.</p>`}
    </div></div>
    <div class="section"><div class="carte chrono">${anneau}</div></div>`;
  $v.querySelectorAll("[data-duree]").forEach((el) => (el.onclick = () => { choixDuree = Number(el.dataset.duree); ecrireLocal("gd-duree", choixDuree); vueChrono($v); }));
  const act = (id, nom, args) => { const el = $v.querySelector("#" + id); if (el) el.onclick = () => actionChrono(nom, args, el); };
  act("c-go", "chrono_demarrer", { p_objectif_min: choixDuree || null });
  act("c-pause", "chrono_pause");
  act("c-reprendre", "chrono_reprendre");
  const fin = $v.querySelector("#c-fin");
  if (fin) fin.onclick = () => ouvrirModale(`<div class="boite pile"><h3>Terminer le bloc ?</h3><p class="discret" style="margin:0">Le temps déjà fait reste compté.</p><div class="rangee"><button class="btn" data-fermer>Non</button><button class="btn rouge" id="ok-fin">Terminer</button></div></div>`, null, (m) => {
    m.querySelector("#ok-fin").onclick = () => { fermerModale(); actionChrono("chrono_terminer"); };
  });
}

async function actionChrono(nom, args = {}, bouton) {
  if (bouton) bouton.disabled = true;
  try { bip.ctx || bip(false); await rpc(nom, args); await charger(); }
  catch (e) { toast(e.message, true); if (bouton) bouton.disabled = false; }
}

function clavier(ev) {
  if (vue !== "chrono" || !E || ev.code !== "Space" || /input|textarea|select/i.test(ev.target.tagName)) return;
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
  if (document.hidden && "serviceWorker" in navigator && Notification.permission === "granted") {
    navigator.serviceWorker.ready.then((r) => r.showNotification("Toujours là ?", { body: "Touche pour confirmer, sinon ton chrono se met en pause.", tag: "verif", renotify: true, requireInteraction: true, data: { url: "./#/chrono" } })).catch(() => null);
  }
  ouvrirModale(`<div class="boite urgence pile centre">
    <h3>Toujours là ?</h3>
    <p class="discret" style="margin:0">Confirme que tu travailles encore.</p>
    <div class="reveil-heure compte" id="v-reste">${hms(limite - maintenant())}</div>
    <button class="btn rouge enorme" id="v-oui">Oui, je suis là</button>
  </div>`, null, (m) => {
    m.querySelector("#v-oui").onclick = async () => {
      try {
        const r = await rpc("chrono_present");
        fermerModale();
        toast(r.ok ? "Confirmé. Continue." : "Trop tard : le chrono s'est mis en pause.", !r.ok);
        verifAffichee = null; await charger();
      } catch (e) { toast(e.message, true); }
    };
  }, "verif");
}

/* battement chaque seconde : compteurs vivants sans recharger */
function battre() {
  if (!E) return;
  const t = maintenant(), ecoule = t - E.maintenant;
  document.querySelectorAll("[data-compte]").forEach((el) => {
    const r = Number(el.dataset.compte) - t;
    el.textContent = r > 0 ? hms(r) : "00:00:00";
    if (r <= 0 && !battre.recharge) { battre.recharge = true; setTimeout(() => { battre.recharge = false; charger(); }, 1500); }
  });
  document.querySelectorAll("[data-vivant]").forEach((el) => {
    const obj = Number(el.dataset.obj);
    el.textContent = `${hm(Number(el.dataset.vivant) + ecoule)} / ${obj ? hm(obj) : "—"}`;
  });
  const vr = document.getElementById("v-reste");
  if (vr && verifAffichee) vr.textContent = hms(verifAffichee - t);
  if (vue === "groupe") {
    const b = E.moi.bouton_reveil;
    if (b && b.heure && !b.deja && b.ouvre_a && Math.abs(t - b.ouvre_a) < 1) dessiner();
  }
  if (vue === "chrono") {
    const b = E.moi.bloc, moi = E.membres.find((m) => m.id === E.moi.id);
    if (!b || !moi) return;
    const enCours = !b.en_pause;
    const faitBloc = b.fait_s + (enCours ? ecoule : 0);
    const cible = b.objectif_min ? b.objectif_min * 60 : 0;
    const tb = document.getElementById("t-bloc");
    if (tb) tb.textContent = hms(cible ? Math.max(0, cible - faitBloc) : faitBloc);
    const plein = document.getElementById("plein");
    if (plein) { const TOUR = 2 * Math.PI * 118, pct = cible ? Math.min(1, faitBloc / cible) : (faitBloc % 3600) / 3600; plein.setAttribute("stroke-dashoffset", TOUR * (1 - pct)); }
    const obj = Number(moi.heures_obj || 0) * 3600, faitJour = moi.fait_s + (enCours ? ecoule : 0);
    const tj = document.getElementById("t-jour"); if (tj) tj.textContent = hm(faitJour);
    const bj = document.getElementById("b-jour"); if (bj && obj) bj.style.width = Math.min(100, (faitJour / obj) * 100) + "%";
    const rj = document.getElementById("r-jour"); if (rj && obj) rj.textContent = faitJour >= obj ? "Objectif du jour atteint ✔" : `Il manque ${hm(obj - faitJour)}.`;
    if (cible && enCours && faitBloc >= cible && !battre.fini) {
      battre.fini = true; bip(true); toast("Bloc terminé ✔");
      actionChrono("chrono_terminer").finally(() => { battre.fini = false; });
    }
  }
}

/* ---------- PROGRAMME ---------- */
async function vueProgramme($v) {
  $v.dataset.prog = "1";
  const lundiCourant = E.lundi, lundiSuivant = ajouterJours(E.lundi, 7);
  if (!progSemaine) progSemaine = dateDe(E.jour) < dateDe(E.groupe.debut) && dateDe(E.groupe.debut) < dateDe(lundiSuivant) ? lundiCourant : lundiSuivant;
  $v.innerHTML = `<h1 class="titre">Programme</h1><div class="chargement" style="min-height:200px"><div class="anneau-attente"></div></div>`;
  let S;
  try { S = await rpc("ma_semaine", { p_lundi: progSemaine }); } catch (e) { $v.innerHTML = `<div class="carte">${echap(e.message)}</div>`; return; }
  if (vue !== "programme") return;
  const tousVerrou = S.jours.every((j) => j.etat === "verrouille" || j.etat === "loin");
  const retard = S.jours.some((j) => j.etat === "retard");
  const limiteTxt = new Date(S.limite * 1000 - 1000);
  $v.innerHTML = `
    <h1 class="titre">Programme</h1>
    <p class="sous-titre">Ton réveil et tes heures de travail, jour par jour.</p>
    <div class="section choix-semaine">
      <button class="btn ${progSemaine === lundiCourant ? "ivoire" : ""}" data-sem="${lundiCourant}">Cette semaine</button>
      <button class="btn ${progSemaine === lundiSuivant ? "ivoire" : ""}" data-sem="${lundiSuivant}">Semaine prochaine</button>
    </div>
    <div class="section carte bandeau">
      <p>${tousVerrou ? `<b>Verrouillé.</b> La limite était dimanche minuit. Seul l'admin peut corriger un point.`
        : retard ? `<b class="rouge-txt">En retard (−1 point).</b> Tu peux encore le déposer une fois, pour les jours à venir.`
        : `À déposer avant <b>${JOURS[limiteTxt.getDay()]} ${limiteTxt.getDate()}/${deux(limiteTxt.getMonth() + 1)} à minuit</b>. Ensuite, il est verrouillé.`}</p>
    </div>
    <form id="f-prog" class="section pile">
      ${S.jours.map((j, i) => {
        const bloque = !(j.etat === "ok" || j.etat === "retard");
        const repos = j.existe && !j.reveil && !Number(j.heures);
        return `<div class="carte jour-prog ${bloque ? "verrou" : ""}" data-i="${i}">
          <div class="jour-prog-tete"><b>${echap(jourLong(j.jour))}</b>${j.copie ? `<span class="pastille rouge">repris de la semaine d'avant</span>` : ""}<span class="espace"></span>
            <label class="interrupteur"><input type="checkbox" name="repos" ${repos ? "checked" : ""} ${bloque ? "disabled" : ""}> Repos</label></div>
          <div class="jour-prog-champs">
            <label class="champ"><span>Réveil</span><input type="time" name="reveil" value="${echap(j.reveil || "")}" ${bloque || repos ? "disabled" : ""}></label>
            <label class="champ"><span>Heures de travail</span><input type="number" name="heures" min="0" max="20" step="0.5" inputmode="decimal" value="${j.heures != null ? Number(j.heures) : ""}" ${bloque || repos ? "disabled" : ""}></label>
          </div>
          <label class="champ"><span>Tâches les plus importantes</span><textarea name="taches" rows="2" maxlength="2000" ${bloque ? "disabled" : ""} placeholder="Ex : finir la pub, 20 prospects…">${echap(j.taches)}</textarea></label>
        </div>`;
      }).join("")}
      ${tousVerrou ? "" : `
      <button type="button" class="btn large" id="p-copier">Mettre le premier jour modifiable sur tous les jours</button>
      <button type="submit" class="btn rouge enorme">Enregistrer le programme</button>`}
    </form>`;
  $v.querySelectorAll("[data-sem]").forEach((b) => (b.onclick = () => { progSemaine = b.dataset.sem; vueProgramme($v); }));
  const f = $v.querySelector("#f-prog");
  f.querySelectorAll(".jour-prog").forEach((c) => {
    const r = c.querySelector("[name=repos]");
    r.onchange = () => { c.querySelectorAll("[name=reveil],[name=heures]").forEach((el) => { el.disabled = r.checked; if (r.checked) el.value = ""; }); };
  });
  const cop = $v.querySelector("#p-copier");
  if (cop) cop.onclick = () => {
    const cartes = [...f.querySelectorAll(".jour-prog")].filter((c) => !c.classList.contains("verrou"));
    if (cartes.length < 2) return;
    const src = cartes[0], val = (n) => src.querySelector(`[name=${n}]`);
    cartes.slice(1).forEach((c) => {
      c.querySelector("[name=repos]").checked = val("repos").checked;
      ["reveil", "heures"].forEach((n) => { const el = c.querySelector(`[name=${n}]`); el.value = val(n).value; el.disabled = val("repos").checked; });
      c.querySelector("[name=taches]").value = val("taches").value;
    });
    toast("Copié sur tous les jours. Ajuste puis enregistre.");
  };
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const jours = [];
    let manque = null;
    f.querySelectorAll(".jour-prog").forEach((c) => {
      if (c.classList.contains("verrou")) return;
      const j = S.jours[Number(c.dataset.i)];
      const repos = c.querySelector("[name=repos]").checked;
      const reveil = repos ? "" : c.querySelector("[name=reveil]").value;
      const heures = repos ? 0 : Number(c.querySelector("[name=heures]").value || 0);
      if (!repos && (!reveil || !heures) && !manque) manque = j.jour;
      jours.push({ jour: j.jour, reveil, heures, taches: c.querySelector("[name=taches]").value });
    });
    if (manque) { toast(`${jourLong(manque)} : mets le réveil et les heures, ou coche « Repos ».`, true); return; }
    const bouton = f.querySelector("button[type=submit]"); bouton.disabled = true;
    try {
      const r = await rpc("enregistrer_programme", { p_jours: jours });
      toast(r.retard ? "Programme enregistré (en retard : −1 point)." : "Programme enregistré ✔", r.retard);
      await charger(); vueProgramme($v);
    } catch (e) { toast(e.message, true); bouton.disabled = false; }
  };
}

/* ---------- SEMAINE (compte rendu) ---------- */
async function vueSemaine($v) {
  $v.dataset.cr = "1";
  if (!semaineVue) semaineVue = E.lundi;
  $v.innerHTML = `<h1 class="titre">Semaine</h1><div class="chargement" style="min-height:200px"><div class="anneau-attente"></div></div>`;
  let C;
  try { C = await rpc("compte_rendu", { p_lundi: semaineVue }); } catch (e) { $v.innerHTML = `<div class="carte">${echap(e.message)}</div>`; return; }
  if (vue !== "semaine") return;
  const dim = ajouterJours(C.lundi, 6);
  const lib = `${jourCourt(C.lundi)} → ${jourCourt(dim)}`;
  $v.innerHTML = `
    <h1 class="titre">Compte rendu</h1>
    <p class="sous-titre">${C.seuil} points = ${C.montant} DH. Le reste passe à la semaine suivante. Calcul le lundi à 00 h ${deux(E.groupe.delai_min)}.</p>
    <div class="section semaine-nav">
      <button class="btn petit" id="s-prec" aria-label="Semaine précédente">◀</button>
      <div class="lib">${lib}</div>
      <button class="btn petit" id="s-suiv" aria-label="Semaine suivante" ${C.lundi >= E.lundi ? "disabled" : ""}>▶</button>
    </div>
    <div class="section pile">${C.membres.map((m) => carteCompteRendu(m, C)).join("") || `<div class="carte discret">Rien cette semaine.</div>`}</div>
    <div class="section"><button class="btn ivoire large" id="s-copier">Copier le compte rendu (pour WhatsApp)</button></div>`;
  $v.querySelector("#s-prec").onclick = () => { semaineVue = ajouterJours(semaineVue, -7); vueSemaine($v); };
  $v.querySelector("#s-suiv").onclick = () => { semaineVue = ajouterJours(semaineVue, 7); vueSemaine($v); };
  $v.querySelector("#s-copier").onclick = () => copier(texteCompteRendu(C, lib));
  $v.querySelectorAll("[data-grande]").forEach((el) => (el.onclick = () => photoGrande(el.dataset.grande, el.dataset.nom)));
}

function chiffres(m, C) {
  if (m.bilan) return { total: m.bilan.total, payer: m.bilan.a_payer_dh, reste: m.bilan.report_sortie, regle: true, paye: m.bilan.paye };
  const total = Math.max(0, m.report_entree + m.points_semaine);
  const payer = total >= C.seuil ? C.montant : 0;
  return { total, payer, reste: payer ? total - C.seuil : total, regle: false, paye: false };
}

function carteCompteRendu(m, C) {
  const c = chiffres(m, C);
  const lignes = m.jours.map((j) => {
    const rev = !j.reveil_prevu ? '<span class="tres-discret">—</span>'
      : j.reveil_clique ? `${echap(j.reveil_prevu)} → ${heureDe(j.reveil_clique)} ${j.a_l_heure === false ? '<span class="ko">✗</span>' : '<span class="ok">✔</span>'}${j.photo ? ` <a href="javascript:void 0" data-grande="${echap(j.photo)}" data-nom="${echap(m.nom)}" class="tres-discret">photo</a>` : ' <span class="tres-discret">sans photo</span>'}`
      : j.futur ? `${echap(j.reveil_prevu)}` : `${echap(j.reveil_prevu)} <span class="ko">✗</span>`;
    const obj = Number(j.heures_obj || 0) * 3600;
    const tr = !obj ? '<span class="tres-discret">repos</span>'
      : j.futur ? heuresTxt(j.heures_obj)
      : `${hm(j.fait_s || 0)} / ${heuresTxt(j.heures_obj)} ${j.bilan === true || (j.bilan == null && j.fait_s >= obj) ? '<span class="ok">✔</span>' : j.bilan === false ? '<span class="ko">✗</span>' : ""}`;
    return `<tr><td class="fort">${echap(jourCourt(j.jour))}</td><td>${rev}</td><td>${tr}</td></tr>`;
  }).join("");
  return `<div class="carte">
    <div class="membre-tete"><span class="membre-nom">${echap(m.nom)}</span>${c.regle ? (c.payer ? (c.paye ? '<span class="pastille vert">Payé</span>' : '<span class="pastille rouge">À payer</span>') : '<span class="pastille">Réglé</span>') : '<span class="pastille">En cours</span>'}</div>
    <table class="tableau"><thead><tr><th>Jour</th><th>Réveil</th><th>Travail</th></tr></thead><tbody>${lignes}</tbody></table>
    <div class="resume">
      <div><b>${m.report_entree}</b><small>Report</small></div>
      <div><b>${m.points_semaine}</b><small>Points semaine</small></div>
      <div class="${c.payer ? "paie" : ""}"><b>${c.payer ? c.payer + " DH" : "0 DH"}</b><small>${c.regle ? "À payer" : "Si ça s'arrête là"}</small></div>
    </div>
    <p class="discret" style="margin:8px 0 0">Total ${c.total} point${c.total > 1 ? "s" : ""} → ${c.reste} reporté${c.reste > 1 ? "s" : ""} sur la semaine suivante.</p>
    ${m.points.length ? `<ul class="liste-points">${m.points.map((p) => `<li><b>${p.valeur > 0 ? "−" + p.valeur : "+" + Math.abs(p.valeur)}</b><span>${echap(jourCourt(p.jour))} · ${echap(p.raison)}</span></li>`).join("")}</ul>` : `<p class="tres-discret" style="margin:8px 0 0">Aucun point perdu.</p>`}
  </div>`;
}

function texteCompteRendu(C, lib) {
  const l = [`*COMPTE RENDU · ${lib}*`, `${C.seuil} points = ${C.montant} DH`, ""];
  for (const m of C.membres) {
    const c = chiffres(m, C);
    const jours = m.jours.filter((j) => !j.futur);
    const rev = jours.filter((j) => j.reveil_prevu);
    const revOk = rev.filter((j) => j.reveil_clique && j.a_l_heure !== false).length;
    const trav = jours.filter((j) => Number(j.heures_obj) > 0);
    const travOk = trav.filter((j) => j.bilan === true || (j.bilan == null && j.fait_s >= Number(j.heures_obj) * 3600)).length;
    const heures = jours.reduce((s, j) => s + (j.fait_s || 0), 0);
    l.push(`*${m.nom.toUpperCase()}*`);
    l.push(`Réveils à l'heure : ${revOk}/${rev.length}`);
    l.push(`Jours d'heures tenus : ${travOk}/${trav.length} (${hm(heures)} au total)`);
    l.push(`Points : ${m.points_semaine} + ${m.report_entree} reporté(s) = ${c.total}`);
    l.push(c.payer ? `➡️ ${c.payer} DH à payer, ${c.reste} point(s) pour la semaine prochaine${c.paye ? " (payé ✔)" : ""}` : `➡️ Rien à payer, ${c.reste} point(s) reporté(s)`);
    l.push("");
  }
  return l.join("\n").trim();
}

async function copier(txt) {
  try { await navigator.clipboard.writeText(txt); toast("Copié. Colle-le dans le groupe."); }
  catch (_) {
    ouvrirModale(`<div class="boite pile"><h3>Compte rendu</h3><textarea class="saisie" rows="14" readonly>${echap(txt)}</textarea><button class="btn large" data-fermer>Fermer</button></div>`, null, (m) => m.querySelector("textarea").select());
  }
}

/* ---------- ADMIN ---------- */
async function vueAdmin($v) {
  $v.dataset.admin = "1";
  if (!E.moi.admin) { location.hash = "#/groupe"; return; }
  $v.innerHTML = `<h1 class="titre">Admin</h1><div class="chargement" style="min-height:200px"><div class="anneau-attente"></div></div>`;
  let A;
  try { A = await rpc("admin_lire"); } catch (e) { $v.innerHTML = `<div class="carte">${echap(e.message)}</div>`; return; }
  if (vue !== "admin") return;
  const R = A.reglages;
  $v.innerHTML = `
    <h1 class="titre">Admin</h1>
    <p class="sous-titre">Les règles tournent toutes seules. Ici : membres, paiements, corrections.</p>

    <div class="section"><h2>Inviter</h2><div class="carte pile">
      <p style="margin:0">Code du groupe : <b style="font-size:22px;letter-spacing:.12em">${echap(R.code_groupe)}</b></p>
      <button class="btn ivoire large" id="a-invit">Copier l'invitation (lien + code)</button>
      <p class="tres-discret" style="margin:0">Notifications : ${R.notifications ? '<span class="vert-txt">branchées</span>' : '<span class="rouge-txt">pas encore branchées</span>'}</p>
    </div></div>

    <div class="section"><h2>Paiements</h2><div class="carte">
      ${A.paiements.length ? `<table class="tableau"><thead><tr><th>Semaine</th><th>Membre</th><th>Montant</th><th>Payé</th></tr></thead><tbody>
        ${A.paiements.map((p) => `<tr><td>${echap(jourCourt(p.lundi))}</td><td class="fort">${echap(p.nom)}</td><td>${p.a_payer_dh} DH</td>
          <td><label class="interrupteur"><input type="checkbox" data-paye="${p.membre}|${p.lundi}" ${p.paye ? "checked" : ""}></label></td></tr>`).join("")}
      </tbody></table>` : `<p class="discret" style="margin:0">Aucun paiement pour l'instant.</p>`}
    </div></div>

    <div class="section"><h2>Corriger un point</h2><form class="carte pile" id="a-point">
      <label class="champ"><span>Membre</span><select name="membre">${A.membres.filter((m) => m.actif).map((m) => `<option value="${m.id}">${echap(m.nom)}</option>`).join("")}</select></label>
      <label class="champ"><span>Raison (visible par tous)</span><input name="raison" required maxlength="140" placeholder="Ex : coupure internet vérifiée"></label>
      <div class="rangee"><button class="btn" type="submit" data-v="-1">Retirer 1 point</button><button class="btn rouge" type="submit" data-v="1">Ajouter 1 point</button></div>
      <p class="tres-discret" style="margin:0">Compté sur la semaine en cours.</p>
    </form></div>

    <div class="section"><h2>Membres</h2><div class="carte">
      <table class="tableau"><thead><tr><th>Membre</th><th>Notifs</th><th>Actif</th><th>Admin</th></tr></thead><tbody>
      ${A.membres.map((m) => `<tr><td><span class="fort">${echap(m.nom)}</span><br><span class="tres-discret">${echap(m.pseudo)}</span></td>
        <td>${m.notifs ? '<span class="ok">✔</span>' : '<span class="ko">✗</span>'}</td>
        <td><label class="interrupteur"><input type="checkbox" data-actif="${m.id}" ${m.actif ? "checked" : ""}></label></td>
        <td><label class="interrupteur"><input type="checkbox" data-adm="${m.id}" ${m.admin ? "checked" : ""} ${m.id === E.moi.id ? "disabled" : ""}></label></td></tr>`).join("")}
      </tbody></table>
    </div></div>

    <div class="section"><h2>Réglages</h2><form class="carte pile" id="a-regl">
      <label class="champ"><span>Nom du groupe</span><input name="nom_groupe" value="${echap(E.groupe.nom)}" maxlength="40"></label>
      <label class="champ"><span>Date de début (aucun point avant)</span><input type="date" name="debut" value="${echap(R.debut)}"></label>
      <div class="jour-prog-champs">
        <label class="champ"><span>Points pour payer</span><input type="number" name="seuil_points" min="1" value="${R.seuil_points}"></label>
        <label class="champ"><span>Montant (DH)</span><input type="number" name="montant_dh" min="0" value="${R.montant_dh}"></label>
      </div>
      <label class="champ"><span>Code du groupe</span><input name="code_groupe" value="${echap(R.code_groupe)}" maxlength="12" autocapitalize="characters"></label>
      <button class="btn rouge large" type="submit">Enregistrer les réglages</button>
    </form></div>

    <div class="section"><button class="btn fantome large" id="a-deco">Se déconnecter</button></div>`;

  $v.querySelector("#a-invit").onclick = () => copier(`Rejoins le groupe sur l'appli : ${location.origin + location.pathname}\nTouche « Créer mon compte », code du groupe : ${R.code_groupe}`);
  $v.querySelectorAll("[data-paye]").forEach((el) => (el.onchange = async () => {
    const [m, l] = el.dataset.paye.split("|");
    try { await rpc("admin_payer", { p_membre: m, p_lundi: l, p_paye: el.checked }); toast(el.checked ? "Marqué payé." : "Marqué non payé."); }
    catch (e) { toast(e.message, true); el.checked = !el.checked; }
  }));
  $v.querySelectorAll("[data-actif]").forEach((el) => (el.onchange = async () => {
    try { await rpc("admin_membre", { p_membre: el.dataset.actif, p_actif: el.checked, p_admin: null }); toast("Enregistré."); await charger(); }
    catch (e) { toast(e.message, true); el.checked = !el.checked; }
  }));
  $v.querySelectorAll("[data-adm]").forEach((el) => (el.onchange = async () => {
    try { await rpc("admin_membre", { p_membre: el.dataset.adm, p_actif: null, p_admin: el.checked }); toast("Enregistré."); }
    catch (e) { toast(e.message, true); el.checked = !el.checked; }
  }));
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
    const p = Object.fromEntries(new FormData(fr).entries());
    try { await rpc("admin_reglages", { p }); toast("Réglages enregistrés."); await charger(); vueAdmin($v); }
    catch (e) { toast(e.message, true); }
  };
  $v.querySelector("#a-deco").onclick = async () => { await sb.auth.signOut(); location.hash = "#/groupe"; ecranConnexion(); };
}

/* ---------- modale ---------- */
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
