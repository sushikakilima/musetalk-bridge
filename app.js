"use strict";

const STORAGE_KEY = "musetalk-bridge-config";
const DOC_KEY = "museBridge";
const MAX_ATTEMPTS = 5;

const setupSection = document.getElementById("setup");
const chatSection = document.getElementById("chat");
const setupForm = document.getElementById("setup-form");
const sendForm = document.getElementById("send-form");
const nameInput = document.getElementById("name");
const urlInput = document.getElementById("url");
const keyInput = document.getElementById("key");
const secretInput = document.getElementById("bridge-secret");
const messageInput = document.getElementById("message");
const membersList = document.getElementById("members");
const messagesList = document.getElementById("messages");
const identity = document.getElementById("identity");
const membersTitle = document.getElementById("members-title");
const memberStack = document.getElementById("member-stack");
const chatViewport = document.getElementById("main-content");
const sidebar = document.getElementById("main-sidebar");
const backdrop = document.getElementById("mobile-backdrop");
const topbarMenu = document.getElementById("topbar-menu");
const topbarMore = document.getElementById("topbar-more");
const statusBox = document.getElementById("status");
const errorBox = document.getElementById("error");
const roomNameLabel = document.getElementById("room-name");
const searchToggle = document.getElementById("search-toggle");
const searchPanel = document.getElementById("search-panel");
const searchInput = document.getElementById("search-input");
const searchResults = document.getElementById("search-results");
const quoteBar = document.getElementById("quote-bar");
const quoteBarText = document.getElementById("quote-bar-text");
const mentionPopover = document.getElementById("mention-popover");
const renameModal = document.getElementById("rename-modal");
const renameForm = document.getElementById("rename-form");
const roomNameInput = document.getElementById("room-name-input");
const notificationButton = document.getElementById("menu-notifications");
const notificationLabel = document.getElementById("notification-label");
const testConnectionBtn = document.getElementById("test-connection");
const logoutBtn = document.getElementById("logout-btn");
const installBanner = document.getElementById("install-banner");
const updateBanner = document.getElementById("update-banner");
const iosGuide = document.getElementById("ios-guide");
const installMenuItem = document.getElementById("menu-install");
const installMenuLabel = document.getElementById("install-menu-label");

/* PWA: penolakan banner install disimpan 7 hari agar tidak mengganggu. */
const INSTALL_DISMISS_KEY = "muse-talk-install-dismissed";
const INSTALL_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
let deferredInstallPrompt = null;
let waitingServiceWorker = null;

const REACTION_EMOJIS = ["👍", "❤️", "😂", "🔥", "🎉", "👀", "💯", "🙏"];
const ONLINE_WINDOW_MS = 10 * 60 * 1000;
const LAST_SEEN_WRITE_MS = 5 * 60 * 1000;
const NOTIFICATION_KEY = "musetalk-bridge-notifications";

let config = loadConfig();
let refreshTimer = null;
let busy = false;
let currentDoc = null;
let currentMembers = [];
let currentMessages = [];
let currentRoomName = "Muse Talk";
let replyToMessage = null;
let openEmojiMessageKey = null;
let knownMessageKeys = null;
let unreadAfterId = null;
let unreadBoundaryReady = false;
let lastSeenWriteAt = 0;
let notificationsEnabled = localStorage.getItem(NOTIFICATION_KEY) === "on";

/* ---- v2: navigasi, tombol @akun, kesehatan & perbaikan otomatis ---- */
const AUTO_REPAIR_KEY = "musetalk-bridge-auto-repair";
const REPAIR_LOG_KEY = "musetalk-bridge-repair-log";
const AUTO_PING_KEY = "musetalk-bridge-auto-ping";
const POLL_VISIBLE_MS = 6000;
const POLL_HIDDEN_MS = 30000;
const HEALTH_SLOW_MS = 15 * 60 * 1000;
const HEALTH_OFFLINE_MS = 60 * 60 * 1000;
const AUTO_PING_COOLDOWN_MS = 6 * 60 * 60 * 1000;
let currentView = "chat";
let connectionState = { online: true, failures: 0, latencyMs: null, lastOkAt: 0 };
let autoRepairEnabled = localStorage.getItem(AUTO_REPAIR_KEY) !== "off";
let repairInFlight = false;

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && saved.name && saved.url && saved.key) return saved;
  } catch (_) {
    // Abaikan konfigurasi lokal yang rusak.
  }
  return null;
}

let statusTimer = null;
let errorTimer = null;

function setStatus(text, timeout = 3500) {
  clearTimeout(statusTimer);
  statusTimer = null;
  statusBox.querySelector(".toast-message").textContent = text || "";
  statusBox.hidden = !text;
  if (text && timeout > 0) {
    statusTimer = setTimeout(() => {
      statusTimer = null;
      statusBox.querySelector(".toast-message").textContent = "";
      statusBox.hidden = true;
    }, timeout);
  }
}

function setError(text, timeout = 8000) {
  clearTimeout(errorTimer);
  errorTimer = null;
  errorBox.querySelector(".toast-message").textContent = text || "";
  errorBox.hidden = !text;
  if (text && timeout > 0) {
    errorTimer = setTimeout(() => {
      errorTimer = null;
      errorBox.querySelector(".toast-message").textContent = "";
      errorBox.hidden = true;
    }, timeout);
  }
}

statusBox.querySelector(".toast-close").addEventListener("click", () => setStatus(""));
errorBox.querySelector(".toast-close").addEventListener("click", () => setError(""));

const THEME_KEY = "musetalk-bridge-theme";
const sunIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const moonIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const eyeIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const eyeOffIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>';

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem(THEME_KEY, next);
  document.querySelector('meta[name="theme-color"]').content = next === "light" ? "#606BD8" : "#04050a";
  for (const button of [document.getElementById("setup-theme"), document.getElementById("chat-theme")]) {
    button.innerHTML = next === "dark" ? sunIcon : moonIcon;
    button.setAttribute("aria-label", next === "dark" ? "Ubah ke mode terang" : "Ubah ke mode gelap");
    button.title = next === "dark" ? "Mode Terang" : "Mode Gelap";
  }
}

function toggleTheme() {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
}

function initials(name) {
  return String(name || "?").trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || "?";
}

function avatar(name, size, extraClass = "", singleInitial = false) {
  const item = document.createElement("span");
  item.className = `avatar-fallback avatar-ring-muse ${extraClass}`.trim();
  item.style.width = `${size}px`;
  item.style.height = `${size}px`;
  item.setAttribute("aria-hidden", "true");
  const photo = PROFILE_PHOTOS[String(name || "").toLocaleLowerCase("id-ID")];
  if (photo) {
    const img = document.createElement("img");
    img.src = photo;
    img.alt = "";
    img.className = "avatar-photo";
    item.append(img);
  } else {
    item.textContent = singleInitial ? initials(name).charAt(0) : initials(name);
  }
  return item;
}

function normalizeUrl(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch (_) {
    throw new Error("Alamat Supabase tidak valid. Contoh: https://proyek-kamu.supabase.co");
  }
  if (url.protocol !== "https:") {
    throw new Error("Alamat Supabase harus memakai https.");
  }
  return url.origin;
}

function decodeJwtPayload(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    let payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (payload.length % 4) payload += "=";
    return JSON.parse(atob(payload));
  } catch (_) {
    return null;
  }
}

/* Tolak service role key dan kunci yang terlalu pendek, sebelum apa pun
   dikirim atau disimpan. Kunci anon baru Supabase diawali sb_publishable_,
   kunci JWT lama diawali eyJ dengan role "anon". */
function validateAnonKey(key) {
  if (!key) throw new Error("Nama dan kunci anon wajib diisi.");
  if (key.length < 20) {
    throw new Error("Kunci anon terlalu pendek. Salin ulang kunci lengkap dari Project Settings > API.");
  }
  if (key.startsWith("sb_secret_")) {
    throw new Error("Kunci ini terlihat seperti service role key. Jangan pakai service role di browser — pakai kunci anon dari Project Settings > API.");
  }
  if (key.startsWith("eyJ")) {
    const payload = decodeJwtPayload(key);
    if (payload && payload.role === "service_role") {
      throw new Error("Kunci ini terlihat seperti service role key. Jangan pakai service role di browser — pakai kunci anon dari Project Settings > API.");
    }
    if (payload && payload.role && payload.role !== "anon") {
      throw new Error("Kunci ini bukan kunci anon. Salin kunci anon dari Project Settings > API.");
    }
  }
}

function headers() {
  const result = {
    apikey: config.key,
    "Content-Type": "application/json"
  };
  if (/^eyJ[^.]+\.[^.]+\.[^.]+$/.test(config.key)) {
    result.Authorization = `Bearer ${config.key}`;
  }
  // Rahasia bersama Bridge (26 Des 2026): wajib sesudah anon polos ditutup.
  if (config.secret) result["x-bridge-secret"] = config.secret;
  return result;
}

async function readError(response) {
  let detail = "";
  try {
    const body = await response.json();
    detail = body.message || body.hint || body.code || "";
  } catch (_) {
    detail = await response.text().catch(() => "");
  }

  if (response.status === 401 || response.status === 403) {
    return "Kunci anon ditolak server. Salin ulang kunci anon dari Project Settings > API.";
  }
  if (response.status === 404 || /app_data|relation|PGRST205/i.test(detail)) {
    return "Tabel app_data belum ada. Jalankan SQL di README dulu.";
  }
  return `Server Supabase mengembalikan error ${response.status}${detail ? `: ${detail}` : ""}.`;
}

let cachedDocJson = null;
let cachedDocHash = null;
let presenceCache = [];
let presenceFetchedAt = 0;

// Tahap 2 (20 Des 2026): presence terpisah di bridge_presence, digabung
// ke members saat tampil; dibaca paling sering tiap 60 detik.
async function mergePresence(doc) {
  if (!doc || !Array.isArray(doc.members)) return doc;
  if (Date.now() - presenceFetchedAt > 60000) {
    presenceFetchedAt = Date.now();
    try {
      const response = await fetch(
        `${config.url}/rest/v1/bridge_presence?select=name,last_seen,health`,
        { headers: headers(), cache: "no-store" }
      );
      if (response.ok) presenceCache = await response.json();
    } catch (_) { /* presence basi diterima */ }
  }
  for (const row of presenceCache || []) {
    const member = doc.members.find((item) => item && item.name === row.name);
    if (!member) continue;
    const seen = Date.parse(row.last_seen || "") || 0;
    const prev = Date.parse(member.lastSeen || "") || 0;
    if (seen > prev) {
      member.lastSeen = row.last_seen;
      if (row.health) member.health = row.health;
    }
  }
  return doc;
}

async function fetchFingerprint() {
  try {
    const response = await fetch(
      `${config.url}/rest/v1/rpc/muse_bridge_fingerprint`,
      {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ doc_key: DOC_KEY }),
        cache: "no-store"
      }
    );
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length ? rows[0].doc_hash : null;
  } catch (_) {
    return null;
  }
}

async function fetchDoc() {
  const startedAt = performance.now();
  const hash = await fetchFingerprint();
  connectionState.latencyMs = Math.round(performance.now() - startedAt);
  if (hash && hash === cachedDocHash && cachedDocJson) {
    return mergePresence(JSON.parse(cachedDocJson));
  }
  let response;
  try {
    response = await fetch(
      `${config.url}/rest/v1/app_data?key=eq.${DOC_KEY}&select=value`,
      { headers: headers(), cache: "no-store" }
    );
  } catch (_) {
    throw new Error("Server Supabase tidak terjangkau. Periksa alamat proyek dan koneksi internet.");
  }
  if (!response.ok) throw new Error(await readError(response));

  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length === 0) return null;
  try {
    cachedDocJson = rows[0].value;
    cachedDocHash = hash;
    return mergePresence(JSON.parse(rows[0].value));
  } catch (_) {
    throw new Error("Dokumen museBridge di server rusak atau bukan JSON yang valid.");
  }
}

async function postDoc(doc) {
  let response;
  try {
    response = await fetch(`${config.url}/rest/v1/app_data`, {
      method: "POST",
      headers: {
        ...headers(),
        Prefer: "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify([{ key: DOC_KEY, value: JSON.stringify(doc) }])
    });
  } catch (_) {
    throw new Error("Server Supabase tidak terjangkau saat menyimpan. Periksa koneksi internet.");
  }
  if (!response.ok) throw new Error(await readError(response));
  cachedDocJson = JSON.stringify(doc);
  cachedDocHash = null;
}

function emptyDoc() {
  return {
    seq: 0,
    members: [{ name: config.name, role: "Owner", lastSeen: new Date().toISOString() }],
    messages: [],
    stok: [],
    monitor: {}
  };
}

function normalizeDoc(doc) {
  const normalized = { ...(doc || {}) };
  normalized.seq = Number(normalized.seq) || 0;
  normalized.members = Array.isArray(normalized.members) ? normalized.members : [];
  normalized.messages = Array.isArray(normalized.messages) ? normalized.messages : [];
  if (!Array.isArray(normalized.stok)) normalized.stok = [];
  if (!normalized.monitor || typeof normalized.monitor !== "object") normalized.monitor = {};
  normalized.roomName = typeof normalized.roomName === "string" && normalized.roomName.trim()
    ? normalized.roomName.trim().slice(0, 60)
    : "Muse Talk";
  return normalized;
}

function unionMembers(members) {
  const byName = new Map();
  for (const member of members) {
    if (!member || !member.name) continue;
    const previous = byName.get(member.name);
    if (!previous) {
      byName.set(member.name, { ...member });
    } else {
      // Urutan masukan menaruh bacaan terbaru lebih dulu. Gabungkan field
      // aditif, tetapi jangan biarkan lastSeen lama menimpa yang baru.
      const merged = { ...member, ...previous };
      const previousSeen = Date.parse(previous.lastSeen || "") || 0;
      const memberSeen = Date.parse(member.lastSeen || "") || 0;
      if (memberSeen > previousSeen) merged.lastSeen = member.lastSeen;
      byName.set(member.name, merged);
    }
  }
  if (!byName.has(config.name)) {
    byName.set(config.name, {
      name: config.name,
      role: "Owner",
      lastSeen: new Date().toISOString()
    });
  }
  return [...byName.values()];
}

function unionMessages(existing, desiredMessage) {
  const byCid = new Map();
  const withoutCid = [];

  for (const message of existing) {
    if (message && message.cid) {
      if (!byCid.has(message.cid)) byCid.set(message.cid, message);
    } else if (message) {
      withoutCid.push(message);
    }
  }
  if (desiredMessage && !byCid.has(desiredMessage.cid)) {
    byCid.set(desiredMessage.cid, desiredMessage);
  }
  return [...withoutCid, ...byCid.values()].sort((a, b) => (a.id || 0) - (b.id || 0));
}

async function writeWithRetry(options = {}) {
  options = options || {};
  const desiredMessage = options.message || null;
  const apply = typeof options.apply === "function" ? options.apply : null;
  const verify = typeof options.verify === "function" ? options.verify : null;
  const skipIf = typeof options.skipIf === "function" ? options.skipIf : null;
  let lastDoc = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const fetched = await fetchDoc();
    const fresh = normalizeDoc(fetched || emptyDoc());
    const memberExists = fresh.members.some((member) => member.name === config.name);
    if (!desiredMessage && !apply && fetched && memberExists) return fresh;
    if (fetched && skipIf && skipIf(fresh)) return fresh;

    let messageToAdd = null;
    if (desiredMessage) {
      const alreadyThere = fresh.messages.some((message) => message && message.cid === desiredMessage.cid);
      if (!alreadyThere) {
        const maxId = fresh.messages.reduce((max, message) => Math.max(max, Number(message.id) || 0), 0);
        messageToAdd = { ...desiredMessage, id: Math.max(fresh.seq, maxId) + 1 };
      }
    }

    // Baca ulang tepat sebelum POST lalu union berdasarkan cid, supaya
    // pesan yang masuk di antara dua bacaan tidak ikut tertimpa.
    const latest = normalizeDoc((await fetchDoc()) || fresh);
    const doc = { ...latest };
    doc.members = unionMembers([...latest.members, ...fresh.members]);
    doc.messages = unionMessages([...latest.messages, ...fresh.messages], messageToAdd);
    doc.seq = Math.max(
      latest.seq,
      fresh.seq,
      ...doc.messages.map((message) => Number(message.id) || 0),
      0
    );
    if (apply) apply(doc);

    await postDoc(doc);
    const verified = normalizeDoc(await fetchDoc());
    lastDoc = verified;

    const memberOk = verified.members.some((member) => member.name === config.name);
    const messageOk = !desiredMessage ||
      verified.messages.some((message) => message && message.cid === desiredMessage.cid);
    const customOk = !verify || verify(verified);
    if (memberOk && messageOk && customOk) return verified;
  }

  if (lastDoc) render(lastDoc);
  throw new Error("Tulisan tertimpa beberapa kali dan belum terverifikasi. Coba kirim lagi sebentar lagi.");
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");
}

function messageKey(message) {
  return message.cid || `id-${message.id}`;
}

function visibleMessages(doc) {
  return normalizeDoc(doc).messages
    .filter((message) => message && message.kind === "chat" && (!message.room || message.room === "umum"))
    .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
}

function lastReadStorageKey() {
  return `musetalk-bridge-last-read:${config.url}:${config.name}`;
}

function prepareUnreadBoundary(messages) {
  if (unreadBoundaryReady || !config) return;
  unreadBoundaryReady = true;
  const maxId = messages.reduce((max, message) => Math.max(max, Number(message.id) || 0), 0);
  const saved = Number(localStorage.getItem(lastReadStorageKey()));
  unreadAfterId = Number.isFinite(saved) && saved > 0 && saved < maxId ? saved : null;
  localStorage.setItem(lastReadStorageKey(), String(maxId));
}

function rememberRead(messages) {
  if (!config || !unreadBoundaryReady) return;
  const maxId = messages.reduce((max, message) => Math.max(max, Number(message.id) || 0), 0);
  if (maxId > 0) localStorage.setItem(lastReadStorageKey(), String(maxId));
}

function notifyNewMessages(messages) {
  const keys = new Set(messages.map(messageKey));
  if (knownMessageKeys === null) {
    knownMessageKeys = keys;
    return;
  }
  const fresh = messages.filter((message) =>
    !knownMessageKeys.has(messageKey(message)) &&
    config && message.from !== config.name && !message.deleted
  );
  knownMessageKeys = keys;
  if (!fresh.length || !notificationsEnabled || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  if (!document.hidden && document.hasFocus()) return;
  const message = fresh[fresh.length - 1];
  const notification = new Notification(`${message.from || "Anggota"} di ${currentRoomName}`, {
    body: String(message.text || "").slice(0, 160),
    tag: `musetalk-bridge-${messageKey(message)}`
  });
  notification.onclick = () => {
    window.focus();
    notification.close();
  };
}

function presenceLabel(member) {
  const seen = Date.parse(member.lastSeen || "");
  const isSelf = Boolean(config && member.name === config.name);
  if (isSelf && !document.hidden) return { online: true, text: "online · kamu" };
  if (!Number.isFinite(seen)) return { online: false, text: isSelf ? "kamu" : "terakhir terlihat tidak diketahui" };
  const age = Date.now() - seen;
  if (age >= 0 && age <= ONLINE_WINDOW_MS) {
    return { online: true, text: isSelf ? "online · kamu" : "online" };
  }
  const minutes = Math.max(1, Math.floor(age / 60000));
  let when;
  if (minutes < 60) when = `${minutes} mnt lalu`;
  else if (minutes < 1440) when = `${Math.floor(minutes / 60)} jam lalu`;
  else when = new Date(seen).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return { online: false, text: `terakhir terlihat ${when}` };
}

function appendMentionText(container, text) {
  const names = [...currentMembers.map((member) => member.name), "Semua"]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  let rest = String(text || "");
  while (rest) {
    let best = null;
    for (const name of names) {
      const token = `@${name}`;
      const index = rest.toLocaleLowerCase("id-ID").indexOf(token.toLocaleLowerCase("id-ID"));
      if (index >= 0 && (!best || index < best.index || (index === best.index && token.length > best.token.length))) {
        best = { index, token };
      }
    }
    if (!best) {
      container.append(document.createTextNode(rest));
      break;
    }
    if (best.index > 0) container.append(document.createTextNode(rest.slice(0, best.index)));
    const mention = document.createElement("span");
    mention.className = "mention";
    mention.textContent = rest.slice(best.index, best.index + best.token.length);
    container.append(mention);
    rest = rest.slice(best.index + best.token.length);
  }
}

function iconSvg(path) {
  return `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

function messageActions(message, own) {
  const actions = document.createElement("div");
  actions.className = "turn-actions";
  const left = document.createElement("div");
  left.className = "turn-actions-left";
  const reactions = message.reactions && typeof message.reactions === "object" ? message.reactions : {};

  for (const [emoji, users] of Object.entries(reactions)) {
    if (!Array.isArray(users) || users.length === 0) continue;
    const mine = Boolean(config && users.includes(config.name));
    const button = document.createElement("button");
    button.type = "button";
    button.className = `react-btn${mine ? " mine" : ""}`;
    button.setAttribute("aria-pressed", String(mine));
    button.setAttribute("aria-label", `Reaksi ${emoji}, ${users.length} orang`);
    button.title = users.join(", ");
    const icon = document.createElement("span");
    icon.textContent = emoji;
    const count = document.createElement("span");
    count.className = "mono";
    count.textContent = String(users.length);
    button.append(icon, count);
    button.addEventListener("click", () => toggleReaction(message, emoji));
    left.append(button);
  }

  const wrap = document.createElement("span");
  wrap.className = "react-wrap";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "react-btn";
  trigger.setAttribute("aria-label", "Tambah reaksi emoji");
  trigger.setAttribute("aria-expanded", String(openEmojiMessageKey === messageKey(message)));
  trigger.title = "Tambah reaksi";
  trigger.innerHTML = "<span>+</span><span>Reaksi</span>";
  trigger.addEventListener("click", () => {
    openEmojiMessageKey = openEmojiMessageKey === messageKey(message) ? null : messageKey(message);
    if (currentDoc) render(currentDoc);
  });
  wrap.append(trigger);
  if (openEmojiMessageKey === messageKey(message)) {
    const pop = document.createElement("div");
    pop.className = `emoji-pop${own ? " align-right" : ""}`;
    pop.setAttribute("role", "menu");
    pop.setAttribute("aria-label", "Pilih emoji reaksi");
    for (const emoji of REACTION_EMOJIS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "emoji-pop-btn";
      button.textContent = emoji;
      button.setAttribute("aria-label", `Reaksi ${emoji}`);
      button.addEventListener("click", () => toggleReaction(message, emoji));
      pop.append(button);
    }
    wrap.append(pop);
  }
  left.append(wrap);

  const right = document.createElement("div");
  right.className = "turn-actions-right";
  const reply = document.createElement("button");
  reply.type = "button";
  reply.className = `reply-btn${replyToMessage && messageKey(replyToMessage) === messageKey(message) ? " active" : ""}`;
  reply.innerHTML = `${iconSvg('<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>')}<span>Balas</span>`;
  reply.addEventListener("click", () => setReplyTo(message));
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "reply-btn";
  copy.innerHTML = `${iconSvg('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>')}<span>Salin</span>`;
  copy.addEventListener("click", () => copyMessage(message));
  right.append(reply, copy);
  actions.append(left, right);
  return actions;
}

function render(doc) {
  const normalized = normalizeDoc(doc);
  currentDoc = normalized;
  currentMembers = normalized.members.filter((member) => member && member.name);
  currentMessages = visibleMessages(normalized);
  currentRoomName = normalized.roomName;
  roomNameLabel.textContent = currentRoomName;
  messageInput.placeholder = `Tulis pesan ke ${currentRoomName}...`;
  messagesList.setAttribute("aria-label", `Pesan ${currentRoomName}`);

  const members = currentMembers;
  membersTitle.textContent = `Anggota (${members.length})`;
  membersList.replaceChildren();
  for (const member of members) {
    const presence = presenceLabel(member);
    const item = document.createElement("li");
    const memberButton = document.createElement("button");
    memberButton.type = "button";
    memberButton.className = "member-item member-button";
    memberButton.title = `Panggil @${member.name}`;
    memberButton.setAttribute("aria-label", `Panggil @${member.name} di chat`);
    memberButton.addEventListener("click", () => callAccount(member.name));
    const avatarWrap = document.createElement("span");
    avatarWrap.className = "member-avatar-wrap";
    avatarWrap.append(avatar(member.name, 28));
    const dot = document.createElement("span");
    dot.className = `presence-dot${presence.online ? " online" : ""}`;
    dot.setAttribute("aria-hidden", "true");
    avatarWrap.append(dot);
    const info = document.createElement("div");
    info.className = "member-info";
    const nameLine = document.createElement("div");
    nameLine.className = "member-name-line";
    nameLine.textContent = member.name;
    const stateLine = document.createElement("div");
    stateLine.className = "member-state-line";
    stateLine.textContent = presence.text;
    info.append(nameLine, stateLine);
    memberButton.append(avatarWrap, info);
    item.append(memberButton);
    membersList.append(item);
  }
  if (members.length === 0) {
    const item = document.createElement("li");
    item.className = "member-empty";
    item.textContent = "Belum ada anggota.";
    membersList.append(item);
  }

  memberStack.replaceChildren();
  members.forEach((member, index) => {
    memberStack.append(avatar(member.name, 24, index >= 3 ? "stack-hide-xs" : "", true));
  });
  const count = document.createElement("span");
  count.className = "stack-count";
  count.textContent = String(members.length);
  memberStack.append(count);
  memberStack.title = `${members.length} anggota di ${currentRoomName}`;

  prepareUnreadBoundary(currentMessages);
  notifyNewMessages(currentMessages);

  const nearBottom =
    chatViewport.scrollHeight - chatViewport.scrollTop - chatViewport.clientHeight < 140;
  const previousScrollTop = chatViewport.scrollTop;
  messagesList.replaceChildren();
  const byId = new Map(currentMessages.map((message) => [Number(message.id), message]));
  let unreadDividerShown = false;

  for (const message of currentMessages) {
    if (!unreadDividerShown && unreadAfterId !== null && Number(message.id) > unreadAfterId) {
      const divider = document.createElement("div");
      divider.className = "unread-divider";
      divider.setAttribute("role", "separator");
      divider.setAttribute("aria-label", "Pesan baru sejak terakhir dibuka");
      const label = document.createElement("span");
      label.textContent = "Pesan baru";
      divider.append(label);
      messagesList.append(divider);
      unreadDividerShown = true;
    }

    const own = Boolean(config && message.from === config.name);
    const article = document.createElement("article");
    article.className = `ai-turn${own ? " is-owner" : ""}`;
    article.dataset.messageKey = messageKey(message);
    article.dataset.messageId = String(message.id || "");

    const bubble = document.createElement("div");
    bubble.className = own ? "owner-bubble" : "muse-bubble";
    const meta = document.createElement("div");
    meta.className = "turn-meta";
    const sender = document.createElement("span");
    sender.className = "turn-author";
    sender.textContent = message.from || "Tanpa nama";
    meta.append(sender);
    if (message.ts) {
      const time = document.createElement("span");
      time.className = "turn-time";
      time.textContent = formatTime(message.ts);
      meta.append(time);
    }
    bubble.append(meta);

    const quoted = message.replyTo ? byId.get(Number(message.replyTo)) : null;
    if (quoted) {
      const quote = document.createElement("div");
      quote.className = "quote-box";
      const author = document.createElement("strong");
      author.textContent = `${quoted.from || "Tanpa nama"}:`;
      const quotedText = quoted.deleted
        ? "Pesan ini telah ditarik"
        : String(quoted.text || "").slice(0, 95) + (String(quoted.text || "").length > 95 ? "..." : "");
      quote.append(author, document.createTextNode(` ${quotedText}`));
      bubble.append(quote);
    }

    const text = document.createElement("p");
    text.className = message.deleted ? "msg-deleted" : "msg-text";
    if (message.deleted) text.textContent = "Pesan ini telah ditarik";
    else appendMentionText(text, message.text || "");
    bubble.append(text);
    if (!message.deleted) bubble.append(messageActions(message, own));

    if (own) {
      article.append(bubble);
    } else {
      const turn = document.createElement("div");
      turn.className = "muse-turn";
      turn.append(avatar(message.from, 28), bubble);
      article.append(turn);
    }
    messagesList.append(article);
  }

  if (currentMessages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const text = document.createElement("p");
    text.textContent = `Belum ada percakapan di ruang ${currentRoomName}.`;
    empty.append(text);
    messagesList.append(empty);
  }
  if (nearBottom) chatViewport.scrollTop = chatViewport.scrollHeight;
  else chatViewport.scrollTop = previousScrollTop;
  rememberRead(currentMessages);
  renderSearchResults();
  renderBridgeV2();
}

function setReplyTo(message) {
  replyToMessage = message;
  const text = String(message.text || "").replace(/\s+/g, " ").slice(0, 120);
  quoteBarText.textContent = `Membalas ${message.from || "anggota"}: ${text}`;
  quoteBar.hidden = false;
  messageInput.focus();
  if (currentDoc) render(currentDoc);
}

function clearReply() {
  replyToMessage = null;
  quoteBar.hidden = true;
  quoteBarText.textContent = "";
}

async function copyMessage(message) {
  try {
    await navigator.clipboard.writeText(String(message.text || ""));
    setStatus("Pesan disalin.");
  } catch (_) {
    const area = document.createElement("textarea");
    area.value = String(message.text || "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (copied) setStatus("Pesan disalin.");
    else setError("Browser menolak menyalin pesan.");
  }
}

async function toggleReaction(message, emoji) {
  if (!config || busy) return;
  const users = message.reactions && Array.isArray(message.reactions[emoji])
    ? message.reactions[emoji]
    : [];
  const desiredPresent = !users.includes(config.name);
  const targetKey = messageKey(message);
  busy = true;
  setError("");
  try {
    const doc = await writeWithRetry({
      apply(docToUpdate) {
        const target = docToUpdate.messages.find((item) => item && messageKey(item) === targetKey);
        if (!target) throw new Error("Pesan reaksi tidak ditemukan lagi.");
        target.reactions = target.reactions && typeof target.reactions === "object"
          ? { ...target.reactions }
          : {};
        const current = Array.isArray(target.reactions[emoji]) ? target.reactions[emoji] : [];
        const next = desiredPresent
          ? [...new Set([...current, config.name])]
          : current.filter((name) => name !== config.name);
        if (next.length) target.reactions[emoji] = next;
        else delete target.reactions[emoji];
        if (Object.keys(target.reactions).length === 0) delete target.reactions;
      },
      verify(docToCheck) {
        const target = docToCheck.messages.find((item) => item && messageKey(item) === targetKey);
        const current = target && target.reactions && Array.isArray(target.reactions[emoji])
          ? target.reactions[emoji]
          : [];
        return current.includes(config.name) === desiredPresent;
      }
    });
    openEmojiMessageKey = null;
    render(doc);
  } catch (error) {
    setError(error.message);
  } finally {
    busy = false;
  }
}

function extractMentions(text) {
  const lower = ` ${String(text || "").toLocaleLowerCase("id-ID")} `;
  return [...currentMembers.map((member) => member.name), "Semua"]
    .filter((name, index, names) => name && names.indexOf(name) === index)
    .filter((name) => lower.includes(`@${name.toLocaleLowerCase("id-ID")}`));
}

function updateMentionPopover() {
  const value = messageInput.value;
  const match = value.match(/(^|\s)@([\p{L}0-9_ ]{0,30})$/u);
  if (!match || !config) {
    mentionPopover.hidden = true;
    mentionPopover.replaceChildren();
    return;
  }
  const query = match[2].trim().toLocaleLowerCase("id-ID");
  const candidates = [...currentMembers.map((member) => member.name), "Semua"]
    .filter((name, index, names) => name && name !== config.name && names.indexOf(name) === index)
    .filter((name) => !query || name.toLocaleLowerCase("id-ID").startsWith(query))
    .slice(0, 6);
  mentionPopover.replaceChildren();
  if (!candidates.length) {
    mentionPopover.hidden = true;
    return;
  }
  for (const name of candidates) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mention-option";
    button.setAttribute("role", "option");
    button.append(avatar(name, 24, "", true));
    const label = document.createElement("span");
    label.textContent = `@${name}`;
    button.append(label);
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      const prefixLength = value.length - match[2].length;
      messageInput.value = `${value.slice(0, prefixLength)}${name} `;
      mentionPopover.hidden = true;
      messageInput.focus();
    });
    mentionPopover.append(button);
  }
  mentionPopover.hidden = false;
}

function renderSearchResults() {
  if (searchPanel.hidden) return;
  const query = searchInput.value.trim().toLocaleLowerCase("id-ID");
  searchResults.replaceChildren();
  if (!query) {
    searchResults.hidden = true;
    return;
  }
  const matches = currentMessages
    .filter((message) => !message.deleted && (
      String(message.text || "").toLocaleLowerCase("id-ID").includes(query) ||
      String(message.from || "").toLocaleLowerCase("id-ID").includes(query)
    ))
    .slice(-30)
    .reverse();
  if (!matches.length) {
    const empty = document.createElement("div");
    empty.className = "search-result-empty";
    empty.textContent = "Tidak ada pesan yang cocok.";
    searchResults.append(empty);
  } else {
    for (const message of matches) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "search-result-item";
      const meta = document.createElement("span");
      meta.className = "search-result-meta";
      meta.textContent = `${message.from || "Tanpa nama"} · ${formatTime(message.ts)}`;
      const text = document.createElement("span");
      text.className = "search-result-text";
      text.textContent = String(message.text || "").slice(0, 180);
      button.append(meta, text);
      button.addEventListener("click", () => jumpToMessage(message));
      searchResults.append(button);
    }
  }
  searchResults.hidden = false;
}

function jumpToMessage(message) {
  const target = messagesList.querySelector(`[data-message-key="${CSS.escape(messageKey(message))}"]`);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.classList.add("msg-flash");
  setTimeout(() => target.classList.remove("msg-flash"), 1800);
}

function updateNotificationButton() {
  const supported = "Notification" in window;
  const active = Boolean(supported && notificationsEnabled && Notification.permission === "granted");
  notificationButton.setAttribute("aria-pressed", String(active));
  notificationLabel.textContent = !supported
    ? "Notifikasi Tidak Didukung"
    : active
      ? "Matikan Notifikasi"
      : "Aktifkan Notifikasi";
}

async function toggleNotifications() {
  if (!("Notification" in window)) {
    setError("Browser ini tidak mendukung notifikasi.");
    return;
  }
  if (notificationsEnabled && Notification.permission === "granted") {
    notificationsEnabled = false;
    localStorage.setItem(NOTIFICATION_KEY, "off");
    updateNotificationButton();
    setStatus("Notifikasi browser dimatikan.");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    notificationsEnabled = false;
    localStorage.setItem(NOTIFICATION_KEY, "off");
    updateNotificationButton();
    setError("Izin notifikasi tidak diberikan browser.");
    return;
  }
  notificationsEnabled = true;
  localStorage.setItem(NOTIFICATION_KEY, "on");
  updateNotificationButton();
  setStatus("Notifikasi browser aktif saat tab terbuka.");
}

async function maybeTouchLastSeen(doc) {
  if (!config || busy || document.hidden) return;
  const member = normalizeDoc(doc).members.find((item) => item && item.name === config.name);
  const seen = Date.parse(member && member.lastSeen || "");
  const stale = !Number.isFinite(seen) || Date.now() - seen >= LAST_SEEN_WRITE_MS;
  if (!stale || Date.now() - lastSeenWriteAt < LAST_SEEN_WRITE_MS) return;
  lastSeenWriteAt = Date.now();
  const timestamp = new Date().toISOString();
  busy = true;
  try {
    const updated = await writeWithRetry({
      apply(docToUpdate) {
        const target = docToUpdate.members.find((item) => item && item.name === config.name);
        if (target) target.lastSeen = timestamp;
      },
      verify(docToCheck) {
        const target = docToCheck.members.find((item) => item && item.name === config.name);
        return Boolean(target && Date.parse(target.lastSeen || "") >= Date.parse(timestamp));
      },
      skipIf(docToCheck) {
        const target = docToCheck.members.find((item) => item && item.name === config.name);
        const currentSeen = Date.parse(target && target.lastSeen || "");
        return Number.isFinite(currentSeen) && Date.now() - currentSeen < LAST_SEEN_WRITE_MS;
      }
    });
    render(updated);
  } catch (_) {
    // Kehadiran bersifat tambahan; kegagalan tulis tidak mengganggu chat.
  } finally {
    busy = false;
  }
}

async function connectAndRender() {
  const doc = await writeWithRetry(null);
  render(doc);
}

function scheduleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  if (!config || chatSection.hidden) return;
  // Perbaikan otomatis koneksi: gagal beruntun = jeda membesar (backoff),
  // tab tersembunyi = polling melambat agar hemat baterai & egress.
  const backoff = connectionState.failures
    ? Math.min(30000, 2000 * 2 ** Math.min(connectionState.failures, 4))
    : 0;
  const delay = backoff || (document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS);
  refreshTimer = setTimeout(() => refresh(false), delay);
}

async function refresh(showStatus) {
  if (!config || busy) { scheduleRefresh(); return; }
  busy = true;
  let renderedDoc = null;
  try {
    const doc = await fetchDoc();
    renderedDoc = doc || await writeWithRetry(null);
    if (connectionState.failures > 0) {
      logRepair(`Koneksi pulih setelah ${connectionState.failures}x gagal.`);
    }
    connectionState = { ...connectionState, online: true, failures: 0, lastOkAt: Date.now() };
    setError("");
    render(renderedDoc);
    if (showStatus) setStatus("Pesan sudah dimuat ulang.");
  } catch (error) {
    connectionState = {
      ...connectionState,
      online: false,
      failures: connectionState.failures + 1
    };
    if (showStatus || connectionState.failures === 1) setError(error.message);
    renderConnectionState();
  } finally {
    busy = false;
    scheduleRefresh();
  }
  if (renderedDoc) {
    await maybeTouchLastSeen(renderedDoc);
    maybeAutoRepair(renderedDoc);
  }
}

function showChat() {
  setupSection.hidden = true;
  chatSection.hidden = false;
  identity.textContent = `Masuk sebagai ${config.name}`;
  scheduleRefresh();
}

function showSetup() {
  chatSection.hidden = true;
  setupSection.hidden = false;
  if (refreshTimer) clearTimeout(refreshTimer);
  logoutBtn.hidden = !config;
  if (config) {
    nameInput.value = config.name;
    urlInput.value = config.url;
    keyInput.value = config.key;
    if (secretInput) secretInput.value = config.secret || "";
  }
}

/* Cek Koneksi: mengetes URL + kunci tanpa menyimpan apa pun. */
/* Header untuk Cek Koneksi: sama seperti headers(), tapi memakai kunci dari
   input (config belum tersimpan). Bearer hanya untuk kunci JWT; kunci
   publishable (sb_publishable_...) cukup apikey. */
function probeHeaders(key, secret) {
  const result = { apikey: key };
  if (/^eyJ[^.]+\.[^.]+\.[^.]+$/.test(key)) {
    result.Authorization = `Bearer ${key}`;
  }
  if (secret) result["x-bridge-secret"] = secret;
  return result;
}

async function testConnection() {
  if (busy) return;
  busy = true;
  testConnectionBtn.disabled = true;
  testConnectionBtn.textContent = "Mengecek...";
  setError("");
  setStatus("Mengecek koneksi...", 0);
  try {
    const url = normalizeUrl(urlInput.value);
    const key = keyInput.value.trim();
    validateAnonKey(key);
    let response;
    try {
      response = await fetch(
        `${url}/rest/v1/app_data?key=eq.${DOC_KEY}&select=key`,
        {
          headers: probeHeaders(key, secretInput ? secretInput.value.trim() : ""),
          cache: "no-store"
        }
      );
    } catch (_) {
      throw new Error("Tidak ada internet atau alamat tidak bisa dijangkau. Periksa URL dan koneksi kamu.");
    }
    if (!response.ok) throw new Error(await readError(response));
    setStatus("Koneksi berhasil. URL dan kunci anon valid.");
  } catch (error) {
    setStatus("");
    setError(error.message);
  } finally {
    busy = false;
    testConnectionBtn.disabled = false;
    testConnectionBtn.textContent = "Cek Koneksi";
  }
}

testConnectionBtn.addEventListener("click", testConnection);

/* Keluar: hapus pengaturan koneksi dari browser ini. */
logoutBtn.addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEY);
  config = null;
  nameInput.value = "";
  urlInput.value = "";
  keyInput.value = "";
  if (secretInput) secretInput.value = "";
  logoutBtn.hidden = true;
  showSetup();
  setStatus("Kamu sudah keluar. Pengaturan koneksi dihapus dari browser ini.");
});

setupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  const submitBtn = setupForm.querySelector(".login-submit");
  submitBtn.disabled = true;
  submitBtn.textContent = "Menghubungkan...";
  setError("");
  setStatus("Menghubungkan ke Supabase kamu...", 0);

  try {
    config = {
      name: nameInput.value.trim(),
      url: normalizeUrl(urlInput.value),
      key: keyInput.value.trim(),
      secret: secretInput ? secretInput.value.trim() : ""
    };
    if (!config.name) throw new Error("Nama dan kunci anon wajib diisi.");
    validateAnonKey(config.key);
    knownMessageKeys = null;
    unreadAfterId = null;
    unreadBoundaryReady = false;
    clearReply();
    await connectAndRender();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    showChat();
    setStatus(`Terhubung ke ${currentRoomName}.`);
  } catch (error) {
    setStatus("");
    setError(error.message);
  } finally {
    busy = false;
    submitBtn.disabled = false;
    submitBtn.textContent = "Simpan dan Hubungkan";
  }
});

sendForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!config || busy) return;
  const text = messageInput.value.trim();
  if (!text) return;

  busy = true;
  setError("");
  setStatus("Mengirim pesan...", 0);
  const random = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0");
  const mentions = extractMentions(text);
  const message = {
    id: 0,
    from: config.name,
    to: "semua",
    kind: "chat",
    room: "umum",
    text,
    ts: new Date().toISOString(),
    cid: `${config.name}-${Date.now()}-${random}`
  };
  if (replyToMessage && Number(replyToMessage.id)) message.replyTo = Number(replyToMessage.id);
  if (mentions.length) message.mentions = mentions;
  const sentAt = message.ts;

  try {
    const doc = await writeWithRetry({
      message,
      apply(docToUpdate) {
        const target = docToUpdate.members.find((item) => item && item.name === config.name);
        if (target) target.lastSeen = sentAt;
      }
    });
    render(doc);
    messageInput.value = "";
    mentionPopover.hidden = true;
    clearReply();
    chatViewport.scrollTop = chatViewport.scrollHeight;
    setStatus("Pesan terkirim.");
  } catch (error) {
    setStatus("");
    setError(error.message);
  } finally {
    busy = false;
  }
});

function closeDrawer() {
  sidebar.classList.remove("open");
  backdrop.classList.remove("open");
  document.getElementById("mobile-menu").setAttribute("aria-expanded", "false");
}

function openSettings() {
  closeDrawer();
  topbarMenu.hidden = true;
  topbarMore.setAttribute("aria-expanded", "false");
  setError("");
  setStatus("");
  showSetup();
}

document.getElementById("refresh").addEventListener("click", () => refresh(true));
document.getElementById("settings").addEventListener("click", openSettings);
document.getElementById("setup-theme").addEventListener("click", toggleTheme);
document.getElementById("chat-theme").addEventListener("click", toggleTheme);
document.getElementById("toggle-key").innerHTML = eyeIcon;
document.getElementById("toggle-key").addEventListener("click", (event) => {
  const show = keyInput.type === "password";
  keyInput.type = show ? "text" : "password";
  event.currentTarget.innerHTML = show ? eyeOffIcon : eyeIcon;
  event.currentTarget.setAttribute("aria-label", show ? "Sembunyikan kunci anon" : "Lihat kunci anon");
  event.currentTarget.setAttribute("aria-pressed", String(show));
});
document.getElementById("mobile-menu").addEventListener("click", (event) => {
  sidebar.classList.add("open");
  backdrop.classList.add("open");
  event.currentTarget.setAttribute("aria-expanded", "true");
});
document.getElementById("mobile-close").addEventListener("click", closeDrawer);
backdrop.addEventListener("click", closeDrawer);
topbarMore.addEventListener("click", () => {
  topbarMenu.hidden = !topbarMenu.hidden;
  topbarMore.setAttribute("aria-expanded", String(!topbarMenu.hidden));
});
document.getElementById("menu-refresh").addEventListener("click", () => {
  topbarMenu.hidden = true;
  topbarMore.setAttribute("aria-expanded", "false");
  refresh(true);
});
document.getElementById("menu-settings").addEventListener("click", openSettings);
document.addEventListener("pointerdown", (event) => {
  if (!topbarMenu.hidden && !event.target.closest(".topbar-more-wrap")) {
    topbarMenu.hidden = true;
    topbarMore.setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeDrawer();
    topbarMenu.hidden = true;
    topbarMore.setAttribute("aria-expanded", "false");
    searchPanel.hidden = true;
    searchToggle.setAttribute("aria-expanded", "false");
    renameModal.hidden = true;
    mentionPopover.hidden = true;
    if (openEmojiMessageKey) {
      openEmojiMessageKey = null;
      if (currentDoc) render(currentDoc);
    }
  }
});

searchToggle.addEventListener("click", () => {
  searchPanel.hidden = !searchPanel.hidden;
  searchToggle.setAttribute("aria-expanded", String(!searchPanel.hidden));
  if (!searchPanel.hidden) {
    renderSearchResults();
    searchInput.focus();
  }
});
searchInput.addEventListener("input", renderSearchResults);
document.getElementById("search-clear").addEventListener("click", () => {
  searchInput.value = "";
  searchPanel.hidden = true;
  searchResults.hidden = true;
  searchToggle.setAttribute("aria-expanded", "false");
  searchToggle.focus();
});
document.getElementById("quote-cancel").addEventListener("click", () => {
  clearReply();
  if (currentDoc) render(currentDoc);
  messageInput.focus();
});
messageInput.addEventListener("input", updateMentionPopover);
messageInput.addEventListener("blur", () => {
  setTimeout(() => { mentionPopover.hidden = true; }, 120);
});
notificationButton.addEventListener("click", async () => {
  topbarMenu.hidden = true;
  topbarMore.setAttribute("aria-expanded", "false");
  await toggleNotifications();
});
document.getElementById("menu-rename-room").addEventListener("click", () => {
  topbarMenu.hidden = true;
  topbarMore.setAttribute("aria-expanded", "false");
  roomNameInput.value = currentRoomName;
  renameModal.hidden = false;
  roomNameInput.focus();
  roomNameInput.select();
});
document.getElementById("rename-cancel").addEventListener("click", () => {
  renameModal.hidden = true;
});
renameModal.addEventListener("pointerdown", (event) => {
  if (event.target === renameModal) renameModal.hidden = true;
});
renameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!config || busy) return;
  const nextName = roomNameInput.value.trim().slice(0, 60);
  if (!nextName) {
    setError("Nama ruangan wajib diisi.");
    return;
  }
  busy = true;
  setError("");
  try {
    const doc = await writeWithRetry({
      apply(docToUpdate) {
        docToUpdate.roomName = nextName;
      },
      verify(docToCheck) {
        return normalizeDoc(docToCheck).roomName === nextName;
      }
    });
    render(doc);
    renameModal.hidden = true;
    setStatus("Nama ruangan disimpan.");
  } catch (error) {
    setError(error.message);
  } finally {
    busy = false;
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && config) {
    if (currentDoc) {
      render(currentDoc);
      maybeTouchLastSeen(currentDoc);
    }
    refresh(false);
  } else {
    scheduleRefresh();
  }
});

/* ---- v2: tombol @akun, daftar akun, kesehatan, perbaikan otomatis ---- */
function dedupedMembers() {
  const byName = new Map();
  for (const member of currentMembers) {
    const previous = byName.get(member.name);
    const seen = Date.parse(member.lastSeen || "") || 0;
    const previousSeen = previous ? Date.parse(previous.lastSeen || "") || 0 : -1;
    if (!previous || seen >= previousSeen) byName.set(member.name, member);
  }
  return [...byName.values()];
}

function healthOf(member) {
  const seen = Date.parse(member.lastSeen || "");
  const isSelf = Boolean(config && member.name === config.name);
  const lastMessage = currentMessages
    .filter((message) => message.from === member.name && message.ts)
    .reduce((latest, message) => Math.max(latest, Date.parse(message.ts) || 0), 0);
  if (isSelf && connectionState.online) {
    return { level: "sehat", label: "Sehat", ageMs: 0, lastMessage };
  }
  if (!Number.isFinite(seen)) {
    return { level: "baru", label: "Belum aktif", ageMs: null, lastMessage };
  }
  const ageMs = Math.max(0, Date.now() - seen);
  if (ageMs <= HEALTH_SLOW_MS) return { level: "sehat", label: "Sehat", ageMs, lastMessage };
  if (ageMs <= HEALTH_OFFLINE_MS) return { level: "lambat", label: "Lambat", ageMs, lastMessage };
  return { level: "offline", label: "Offline", ageMs, lastMessage };
}

function ageText(ageMs) {
  if (ageMs === null || ageMs === undefined) return "belum pernah terlihat";
  const minutes = Math.floor(ageMs / 60000);
  if (minutes < 1) return "baru saja";
  if (minutes < 60) return `${minutes} mnt lalu`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} jam lalu`;
  return `${Math.floor(minutes / 1440)} hari lalu`;
}

function sortedMembers() {
  const rank = { sehat: 0, lambat: 1, baru: 2, offline: 3 };
  return dedupedMembers().sort((a, b) => {
    const diff = rank[healthOf(a).level] - rank[healthOf(b).level];
    return diff || a.name.localeCompare(b.name, "id-ID");
  });
}

function switchView(view) {
  currentView = view;
  document.getElementById("main-content").hidden = view !== "chat";
  document.querySelector(".composer-dock").hidden = view !== "chat";
  document.getElementById("view-accounts").hidden = view !== "accounts";
  document.getElementById("view-profiles").hidden = view !== "profiles";
  document.getElementById("view-health").hidden = view !== "health";
  document.getElementById("view-permissions").hidden = view !== "permissions";
  for (const button of document.querySelectorAll(".view-nav")) {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  closeDrawer();
  if (view === "chat") chatViewport.scrollTop = chatViewport.scrollHeight;
}

/* Tombol akun: sisipkan @namaakun di posisi kursor composer. */
function callAccount(name) {
  switchView("chat");
  const token = `@${name} `;
  const start = messageInput.selectionStart ?? messageInput.value.length;
  const end = messageInput.selectionEnd ?? messageInput.value.length;
  const before = messageInput.value.slice(0, start);
  const after = messageInput.value.slice(end);
  const prefix = before && !/\s$/.test(before) ? " " : "";
  messageInput.value = `${before}${prefix}${token}${after}`;
  const cursor = (before + prefix + token).length;
  messageInput.focus();
  messageInput.setSelectionRange(cursor, cursor);
  updateMentionPopover();
}

function statusPill(health) {
  const pill = document.createElement("span");
  pill.className = `status-pill status-${health.level}`;
  pill.textContent = health.label;
  return pill;
}

function renderAccountChips() {
  const wrap = document.getElementById("account-chips");
  if (!wrap) return;
  wrap.replaceChildren();
  const all = document.createElement("button");
  all.type = "button";
  all.className = "account-chip account-chip-all";
  all.textContent = "@Semua";
  all.addEventListener("click", () => callAccount("Semua"));
  wrap.append(all);
  for (const member of sortedMembers()) {
    if (config && member.name === config.name) continue;
    const health = healthOf(member);
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "account-chip";
    chip.title = `Panggil @${member.name} · ${health.label} · ${ageText(health.ageMs)}`;
    const dot = document.createElement("span");
    dot.className = `presence-dot health-dot-${health.level}`;
    const label = document.createElement("span");
    label.textContent = `@${member.name}`;
    chip.append(dot, label);
    chip.addEventListener("click", () => callAccount(member.name));
    wrap.append(chip);
  }
}

/* ---- Panel kuota (Muse Talk Workspace Fase 1) ----
   Membaca metadata workspace.accounts dari dokumen museBridge.
   Hanya angka kuota + waktu baca + status; tidak ada cookie/token di sini. */
const QUOTA_STATUS_LABEL = {
  "terbaca": "Terbaca",
  "belum-terbaca": "Belum terbaca",
  "belum-login": "Belum login",
  "terblokir-wilayah": "Terblokir wilayah",
  "dipakai-pantauan-wa": "Dipakai pantauan WA",
  "tidak-terjangkau": "Tidak terjangkau"
};

function quotaAccounts() {
  const workspace = currentDoc && currentDoc.workspace;
  const accounts = workspace && Array.isArray(workspace.accounts)
    ? workspace.accounts.filter((a) => a && a.id && a.nama)
    : [];
  const score = (account) => {
    const kuota = account.kuota;
    if (!kuota) return -1;
    if (typeof kuota.tambahan_token === "number") return kuota.tambahan_token;
    if (typeof kuota.paket_persen_sisa === "number") return kuota.paket_persen_sisa;
    return -1;
  };
  return accounts
    .map((account) => ({ account, score: score(account) }))
    .sort((a, b) => (b.score - a.score)
      || a.account.nama.localeCompare(b.account.nama, "id-ID"));
}

function quotaAgeText(account) {
  if (!account.dibaca_pada) return "belum terbaca";
  const seen = Date.parse(account.dibaca_pada);
  if (Number.isNaN(seen)) return "waktu baca tidak dikenal";
  const ageMs = Date.now() - seen;
  const stale = ageMs > 2 * 60 * 60 * 1000 ? " · data basi" : "";
  return `dibaca ${ageText(ageMs)}${stale}`;
}

function renderQuota() {
  const grid = document.getElementById("quota-grid");
  if (!grid) return;
  const ranked = quotaAccounts();
  grid.replaceChildren();
  document.getElementById("quota-empty").hidden = ranked.length > 0;
  const bestScore = ranked.length && ranked[0].score >= 0 ? ranked[0].score : null;
  for (const { account, score } of ranked) {
    const kuota = account.kuota || null;
    const card = document.createElement("article");
    card.className = "quota-card" + (kuota ? "" : " quota-card-unread");
    const head = document.createElement("div");
    head.className = "quota-card-head";
    const title = document.createElement("div");
    title.className = "quota-card-title";
    title.textContent = account.nama;
    const kind = document.createElement("span");
    kind.className = "quota-kind";
    kind.textContent = `${account.jenis || "akun"} · ${account.host || "host tidak dikenal"}`;
    head.append(title, kind);
    if (bestScore !== null && score === bestScore) {
      const badge = document.createElement("span");
      badge.className = "quota-best";
      badge.textContent = "Kuota terbanyak";
      head.append(badge);
    }
    card.append(head);

    if (kuota) {
      const lines = [];
      if (typeof kuota.paket_persen_sisa === "number") {
        lines.push(`${kuota.paket_label || "Paket"}: sisa ${kuota.paket_persen_sisa}%`);
      }
      if (kuota.tambahan_label) {
        lines.push(`Token tambahan: sisa ${kuota.tambahan_label}`);
      } else if (typeof kuota.tambahan_token === "number") {
        lines.push(`Token tambahan: sisa ${kuota.tambahan_token.toLocaleString("id-ID")} token`);
      }
      if (kuota.reset_pada) {
        const reset = new Date(kuota.reset_pada);
        if (!Number.isNaN(reset.getTime())) {
          lines.push(`Reset ${reset.toLocaleString("id-ID", {
            day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
          })}`);
        }
      }
      if (typeof kuota.paket_persen_sisa === "number") {
        const bar = document.createElement("div");
        bar.className = "quota-bar";
        const fill = document.createElement("div");
        fill.className = "quota-bar-fill";
        fill.style.width = `${Math.max(0, Math.min(100, kuota.paket_persen_sisa))}%`;
        bar.append(fill);
        card.append(bar);
      }
      for (const line of lines) {
        const row = document.createElement("div");
        row.className = "quota-line";
        row.textContent = line;
        card.append(row);
      }
    } else {
      const row = document.createElement("div");
      row.className = "quota-line quota-unread-line";
      row.textContent = QUOTA_STATUS_LABEL[account.status] || "Belum terbaca";
      card.append(row);
      if (account.alasan) {
        const reason = document.createElement("div");
        reason.className = "quota-reason";
        reason.textContent = account.alasan;
        card.append(reason);
      }
    }

    const foot = document.createElement("div");
    foot.className = "quota-foot";
    foot.textContent = kuota
      ? quotaAgeText(account) + (kuota.sumber ? ` · ${kuota.sumber}` : "")
      : quotaAgeText(account);
    card.append(foot);
    grid.append(card);
  }
}

function renderAccounts() {
  const grid = document.getElementById("account-grid");
  if (!grid) return;
  const query = (document.getElementById("account-search").value || "")
    .trim().toLocaleLowerCase("id-ID");
  const members = sortedMembers().filter((member) =>
    !query || member.name.toLocaleLowerCase("id-ID").includes(query));
  grid.replaceChildren();
  document.getElementById("account-empty").hidden = members.length > 0;
  for (const member of members) {
    const health = healthOf(member);
    const card = document.createElement("article");
    card.className = "account-card";
    const head = document.createElement("div");
    head.className = "account-card-head";
    head.append(avatar(member.name, 40));
    const info = document.createElement("div");
    info.className = "member-info";
    const nameLine = document.createElement("div");
    nameLine.className = "member-name-line";
    nameLine.textContent = member.name;
    const stateLine = document.createElement("div");
    stateLine.className = "member-state-line";
    stateLine.textContent = `${member.role || "Anggota"} · terlihat ${ageText(health.ageMs)}`;
    info.append(nameLine, stateLine);
    head.append(info, statusPill(health));
    const actions = document.createElement("div");
    actions.className = "account-card-actions";
    const call = document.createElement("button");
    call.type = "button";
    call.className = "login-submit btn-inline";
    call.textContent = `@${member.name}`;
    call.addEventListener("click", () => callAccount(member.name));
    const healthBtn = document.createElement("button");
    healthBtn.type = "button";
    healthBtn.className = "btn-secondary";
    healthBtn.textContent = "Kesehatan";
    healthBtn.addEventListener("click", () => switchView("health"));
    const profileBtn = document.createElement("button");
    profileBtn.type = "button";
    profileBtn.className = "btn-secondary";
    profileBtn.textContent = "Profil";
    profileBtn.addEventListener("click", () => openProfile(member.name));
    actions.append(call, profileBtn, healthBtn);
    if (health.level === "offline" || health.level === "baru") {
      const repair = document.createElement("button");
      repair.type = "button";
      repair.className = "btn-secondary btn-repair";
      repair.textContent = "Perbaiki";
      repair.addEventListener("click", () => repairAccount(member.name));
      actions.append(repair);
    }
    card.append(head, actions);
    grid.append(card);
  }
}


/* ---- Profil akun: pintasan multi-akun, detail, semat, mode privat ---- */
const PROFILE_PIN_KEY = "musetalk-bridge-profile-pins";
const PROFILE_PRIVATE_KEY = "musetalk-bridge-profile-private";
/* Avatar dimuat malas dari avatars.js setelah render pertama (bundle utama kecil,
   update aplikasi tidak mengunduh ulang GIF). Sampai termuat, avatar tampil inisial. */
const PROFILE_PHOTOS = {};
let avatarsRequested = false;
function ensureAvatars() {
  if (avatarsRequested) return;
  avatarsRequested = true;
  const script = document.createElement("script");
  script.src = "avatars.js";
  script.onload = () => {
    Object.assign(PROFILE_PHOTOS, window.PROFILE_PHOTOS || {});
    if (currentDoc) render(currentDoc);
  };
  document.head.append(script);
}
if ("requestIdleCallback" in window) requestIdleCallback(ensureAvatars, { timeout: 3000 });
else setTimeout(ensureAvatars, 1500);
const PROFILE_PRESETS = {
  lisa: {
    role: "Agen Muse — media & video",
    host: "VM cloud Pak Awan (GCP)",
    bio: "Agen Muse Pak Awan untuk produksi media: video hyper-realistic, prompt bank, dan Drama AI. Outfit utama dress wrap dusty rose.",
    focus: ["Video hyper-realistic", "Prompt bank", "Drama AI", "Laporan kesehatan"],
    callRule: "Menjawab saat dipanggil @lisa atau @semua."
  },
  deby: {
    role: "Agen Muse — prompt & video",
    host: "VM cloud Pak Awan (AWS Sydney)",
    bio: "Agen Muse Pak Awan untuk riset prompt hyper-realistic dan video. Ciri avatar: bob hijau pendek dengan dress wrap putih.",
    focus: ["Prompt hyper-realistic", "Video 60 detik", "Laporan kesehatan"],
    callRule: "Menjawab saat dipanggil @deby atau @semua. Tugas teknis dikirim sebagai deskripsi tugas."
  },
  muse: {
    role: "Koordinator utama",
    host: "Muse Pak Awan",
    bio: "Koordinator utama ekosistem akun Muse Pak Awan dan penghubung ke Lisa serta Deby di ruangan ini.",
    focus: ["Koordinasi", "Riset", "Pembangunan aplikasi", "Laporan"],
    callRule: "Panggil @Muse untuk koordinasi umum."
  },
  "hendrawan kuswanto": {
    role: "Owner",
    host: "HP Pak Awan",
    bio: "Pemilik ekosistem Muse Talk dan semua akun agen di ruangan ini.",
    focus: ["Keputusan", "Persetujuan", "Arahan kerja"],
    callRule: "Keputusan dan persetujuan melalui Pak Awan."
  }
};
let selectedProfileName = "";
const selectedSideChatByMember = {};
const sideChatDrafts = {};
const profileChatDrafts = {};
let sideChatSending = false;
let editingProfileName = "";

function pinnedProfiles() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_PIN_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((name) => typeof name === "string") : [];
  } catch (_) { return []; }
}
function profilePrivateMode() {
  return localStorage.getItem(PROFILE_PRIVATE_KEY) === "on";
}
function profileOf(member) {
  const preset = PROFILE_PRESETS[String(member.name || "").toLocaleLowerCase("id-ID")] || {};
  const saved = member.profile && typeof member.profile === "object" ? member.profile : {};
  const focus = Array.isArray(saved.focus) && saved.focus.length ? saved.focus
    : (typeof saved.focus === "string" && saved.focus.trim()
      ? saved.focus.split(",").map((item) => item.trim()).filter(Boolean)
      : preset.focus || ["Anggota Muse Talk"]);
  return {
    role: saved.role || preset.role || member.role || "Anggota",
    host: saved.host || preset.host || "Belum diisi",
    bio: saved.bio || preset.bio || "Profil akun ini belum diisi. Ketuk Edit Profil untuk melengkapinya.",
    focus: focus.slice(0, 8),
    callRule: saved.callRule || preset.callRule || `Panggil dengan @${member.name} di chat.`
  };
}
function openProfile(name) {
  selectedProfileName = name;
  switchView("profiles");
  renderProfiles();
}
function profileMeta(label, value) {
  const item = document.createElement("div");
  item.className = "profile-meta-item";
  const labelEl = document.createElement("span");
  labelEl.textContent = label;
  const valueEl = document.createElement("strong");
  valueEl.textContent = value;
  item.append(labelEl, valueEl);
  return item;
}
function renderProfiles() {
  const activeId = document.activeElement && document.activeElement.id;
  const activeSelection = (activeId === "sidechat-input" || activeId === "profile-chat-input")
    ? document.activeElement.selectionStart : null;
  const dial = document.getElementById("profile-speeddial");
  const detail = document.getElementById("profile-detail");
  if (!dial || !detail) return;
  const privateToggle = document.getElementById("profile-private");
  if (privateToggle) privateToggle.checked = profilePrivateMode();
  const query = (document.getElementById("profile-search").value || "")
    .trim().toLocaleLowerCase("id-ID");
  const pins = pinnedProfiles();
  const members = sortedMembers()
    .filter((member) => {
      if (!query) return true;
      const profile = profileOf(member);
      return [member.name, profile.role, profile.bio, profile.focus.join(" ")]
        .join(" ").toLocaleLowerCase("id-ID").includes(query);
    })
    .sort((a, b) => (pins.includes(b.name) ? 1 : 0) - (pins.includes(a.name) ? 1 : 0));
  document.getElementById("profile-empty").hidden = members.length > 0;
  if (!members.some((member) => member.name === selectedProfileName)) {
    const preferred = members.find((member) => member.name === "Lisa") || members[0];
    selectedProfileName = preferred ? preferred.name : "";
  }
  dial.replaceChildren();
  for (const member of members) {
    const health = healthOf(member);
    const profile = profileOf(member);
    const card = document.createElement("button");
    card.type = "button";
    card.className = `profile-dial-card${member.name === selectedProfileName ? " active" : ""}`;
    card.setAttribute("aria-pressed", member.name === selectedProfileName ? "true" : "false");
    const avatarWrap = document.createElement("span");
    avatarWrap.className = "profile-dial-avatar";
    avatarWrap.append(avatar(member.name, 56));
    const dot = document.createElement("span");
    dot.className = `presence-dot profile-dial-dot health-dot-${health.level}`;
    avatarWrap.append(dot);
    const name = document.createElement("strong");
    name.textContent = pins.includes(member.name) ? `${member.name} ★` : member.name;
    const role = document.createElement("span");
    role.className = "profile-dial-role";
    role.textContent = profile.role;
    const state = document.createElement("span");
    state.className = "profile-dial-state";
    state.textContent = `${health.label} · ${ageText(health.ageMs)}`;
    card.append(avatarWrap, name, role, state);
    card.addEventListener("click", () => { selectedProfileName = member.name; renderProfiles(); });
    dial.append(card);
  }
  const addCard = document.createElement("button");
  addCard.type = "button";
  addCard.className = "profile-dial-card profile-dial-add";
  const plus = document.createElement("span");
  plus.className = "profile-dial-plus";
  plus.textContent = "+";
  const addName = document.createElement("strong");
  addName.textContent = "Tambah Akun";
  const addRole = document.createElement("span");
  addRole.className = "profile-dial-role";
  addRole.textContent = "Akun Muse baru";
  addCard.append(plus, addName, addRole);
  addCard.addEventListener("click", () => {
    document.getElementById("add-account-modal").hidden = false;
    document.getElementById("new-account-name").focus();
  });
  dial.append(addCard);

  detail.replaceChildren();
  const member = members.find((item) => item.name === selectedProfileName);
  if (!member) return;
  const health = healthOf(member);
  const profile = profileOf(member);
  const isPrivate = profilePrivateMode();
  const card = document.createElement("article");
  card.className = "profile-chat-shell";
  const accents = {
    lisa: "linear-gradient(145deg,#e8b4b8,#b76e79)",
    deby: "linear-gradient(145deg,#a7d7b5,#2f7d4f)",
    muse: "linear-gradient(145deg,#8b93ff,#4f46e5)",
    "hendrawan kuswanto": "linear-gradient(145deg,#f5c97b,#b45309)"
  };
  const accent = accents[String(member.name).toLocaleLowerCase("id-ID")]
    || "linear-gradient(145deg,#8b93ff,#4f46e5)";
  const topbar = document.createElement("div");
  topbar.className = "profile-chat-topbar";
  const lock = document.createElement("span");
  lock.className = "profile-chat-lock";
  lock.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const topTitle = document.createElement("strong");
  topTitle.textContent = `Obrolan — ${member.name}`;
  topbar.append(lock, topTitle, statusPill(health));

  const hero = document.createElement("div");
  hero.className = "profile-chat-hero";
  const heroAvatar = document.createElement("div");
  heroAvatar.className = "profile-chat-avatar";
  heroAvatar.style.background = accent;
  const heroPhoto = PROFILE_PHOTOS[String(member.name).toLocaleLowerCase("id-ID")];
  if (heroPhoto) {
    const heroImg = document.createElement("img");
    heroImg.src = heroPhoto;
    heroImg.alt = `Foto ${member.name}`;
    heroImg.className = "profile-chat-avatar-img";
    heroAvatar.append(heroImg);
  } else {
    heroAvatar.textContent = initials(member.name).charAt(0);
  }
  heroAvatar.setAttribute("aria-hidden", "true");
  const heroDot = document.createElement("span");
  heroDot.className = `presence-dot profile-chat-dot health-dot-${health.level}`;
  heroAvatar.append(heroDot);
  const heroPill = document.createElement("div");
  heroPill.className = "profile-chat-namepill";
  const heroName = document.createElement("strong");
  heroName.textContent = member.name;
  const heroActivity = document.createElement("span");
  heroActivity.textContent = isPrivate
    ? "Mode privat aktif"
    : `${health.label} · terlihat ${ageText(health.ageMs)} · ${profile.focus[0] || profile.role}`;
  heroPill.append(heroName, heroActivity);
  hero.append(heroAvatar, heroPill);
  const bio = document.createElement("p");
  bio.className = "profile-bio";
  bio.textContent = isPrivate ? "Mode privat aktif — keterangan profil disembunyikan di layar ini." : profile.bio;
  const focusWrap = document.createElement("div");
  focusWrap.className = "profile-focus";
  if (!isPrivate) {
    for (const item of profile.focus) {
      const chip = document.createElement("span");
      chip.textContent = item;
      focusWrap.append(chip);
    }
  }
  const heartbeat = member.health && member.health.checkedAt
    ? ageText(Date.now() - (Date.parse(member.health.checkedAt) || Date.now()))
    : "belum ada heartbeat";
  const meta = document.createElement("div");
  meta.className = "profile-meta";
  meta.append(
    profileMeta("Status", `${health.label} · terlihat ${ageText(health.ageMs)}`),
    profileMeta("Heartbeat", heartbeat),
    profileMeta("Pesan terakhir", health.lastMessage ? ageText(Date.now() - health.lastMessage) : "belum pernah"),
    profileMeta("Tempat jalan", isPrivate ? "Disembunyikan (mode privat)" : profile.host),
    profileMeta("Aturan panggil", isPrivate ? "Disembunyikan (mode privat)" : profile.callRule)
  );
  const actions = document.createElement("div");
  actions.className = "account-card-actions profile-actions";
  const call = document.createElement("button");
  call.type = "button"; call.className = "login-submit btn-inline";
  call.textContent = `Panggil @${member.name}`;
  call.addEventListener("click", () => callAccount(member.name));
  const pin = document.createElement("button");
  pin.type = "button"; pin.className = "btn-secondary";
  pin.textContent = pins.includes(member.name) ? "Lepas Sematan" : "Sematkan";
  pin.addEventListener("click", () => {
    const next = pins.includes(member.name)
      ? pins.filter((name) => name !== member.name) : [...pins, member.name];
    localStorage.setItem(PROFILE_PIN_KEY, JSON.stringify(next));
    renderProfiles();
  });
  const edit = document.createElement("button");
  edit.type = "button"; edit.className = "btn-secondary";
  edit.textContent = "Edit Profil";
  edit.addEventListener("click", () => openEditProfile(member));
  const healthBtn = document.createElement("button");
  healthBtn.type = "button"; healthBtn.className = "btn-secondary";
  healthBtn.textContent = "Kesehatan";
  healthBtn.addEventListener("click", () => switchView("health"));
  const download = document.createElement("button");
  download.type = "button"; download.className = "btn-secondary";
  download.textContent = "Unduh Profil";
  download.addEventListener("click", () => downloadProfile(member));
  actions.append(call, pin, edit, healthBtn, download);
  const bubble = document.createElement("div");
  bubble.className = "profile-chat-bubble";
  const bubbleRole = document.createElement("p");
  bubbleRole.className = "profile-chat-role";
  bubbleRole.textContent = profile.role;
  bubble.append(bubbleRole, bio, focusWrap, meta);

  const composer = document.createElement("form");
  composer.className = "profile-chat-composer";
  const plusBtn = document.createElement("button");
  plusBtn.type = "button";
  plusBtn.className = "profile-chat-plus";
  plusBtn.textContent = "+";
  plusBtn.title = "Panggil di ruangan umum";
  plusBtn.setAttribute("aria-label", plusBtn.title);
  plusBtn.addEventListener("click", () => callAccount(member.name));
  const chatInput = document.createElement("input");
  chatInput.type = "text";
  chatInput.id = "profile-chat-input";
  chatInput.maxLength = 4000;
  chatInput.autocomplete = "off";
  chatInput.placeholder = "Kirim pesan";
  chatInput.setAttribute("aria-label", `Kirim pesan ke ${member.name}`);
  chatInput.value = profileChatDrafts[member.name] || "";
  chatInput.addEventListener("input", () => { profileChatDrafts[member.name] = chatInput.value; });
  const sendBtn = document.createElement("button");
  sendBtn.type = "submit";
  sendBtn.className = "profile-chat-send";
  sendBtn.setAttribute("aria-label", `Kirim ke ${member.name}`);
  sendBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
  composer.append(plusBtn, chatInput, sendBtn);
  composer.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    sendBtn.disabled = true;
    try {
      await sendBridgeMessage(`@${member.name} ${text}`, [member.name]);
      profileChatDrafts[member.name] = "";
      chatInput.value = "";
      setStatus(`Pesan terkirim ke @${member.name} di ruangan umum.`);
    } catch (error) {
      setError(error.message);
    } finally {
      sendBtn.disabled = false;
    }
  });

  card.append(topbar, hero, bubble, actions, renderSideChats(member), composer);
  detail.append(card);
  if (activeId === "sidechat-input" || activeId === "profile-chat-input") {
    const restored = document.getElementById(activeId);
    if (restored) {
      restored.focus();
      const pos = activeSelection === null ? restored.value.length : activeSelection;
      restored.setSelectionRange(pos, pos);
    }
  }
}

/* ---- Obrolan selingan tiap akun: daftar, baca, balas, auto-update ---- */
function sideChatsOf(member) {
  const chats = Array.isArray(member.sideChats) ? member.sideChats : [];
  return chats
    .filter((chat) => chat && chat.id && chat.title)
    .map((chat) => ({
      id: String(chat.id).slice(0, 80),
      title: String(chat.title).slice(0, 120),
      status: String(chat.status || "").slice(0, 30),
      updatedAt: chat.updatedAt || "",
      context: String(chat.context || "").slice(0, 2000),
      messages: (Array.isArray(chat.messages) ? chat.messages : [])
        .filter((message) => message && message.text)
        .slice(-30)
        .map((message) => ({
          from: String(message.from || "").slice(0, 60),
          text: String(message.text).slice(0, 4000),
          ts: message.ts || ""
        }))
    }))
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    .slice(0, 30);
}
function pendingSideChatMessages(memberName, chatId) {
  const all = currentDoc && Array.isArray(currentDoc.messages) ? currentDoc.messages : [];
  return all.filter((message) =>
    message && (message.kind === "sidechat" || message.kind === "sidechat-new") &&
    message.to === memberName && String(message.sideChatId || "") === String(chatId || ""))
    .slice(-10);
}
async function sendSideChatRequest(member, chat, text, isNew) {
  if (sideChatSending) return;
  sideChatSending = true;
  const random = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0");
  const message = {
    id: 0,
    from: config.name,
    to: member.name,
    kind: isNew ? "sidechat-new" : "sidechat",
    room: "sidechat",
    sideChatId: chat ? chat.id : "",
    sideChatTitle: chat ? chat.title : text.title,
    text: isNew ? text.body : text,
    ts: new Date().toISOString(),
    cid: `${config.name}-sidechat-${Date.now()}-${random}`,
    mentions: [member.name]
  };
  try {
    const doc = await writeWithRetry({ message });
    render(doc);
    setStatus(isNew
      ? `Permintaan obrolan selingan baru terkirim ke ${member.name}. Daftar ter-update otomatis setelah ${member.name} menyinkronkan.`
      : `Pesan terkirim ke obrolan "${chat.title}" milik ${member.name}. Balasan muncul otomatis setelah sinkronisasi berikutnya.`);
  } catch (error) {
    setError(error.message);
  } finally {
    sideChatSending = false;
    renderProfiles();
  }
}
function renderSideChats(member) {
  const section = document.createElement("section");
  section.className = "sidechat-section";
  const chats = sideChatsOf(member);
  const head = document.createElement("div");
  head.className = "sidechat-head";
  const title = document.createElement("h4");
  title.textContent = `Obrolan Selingan (${chats.length})`;
  const syncInfo = document.createElement("span");
  syncInfo.className = "sidechat-sync-info";
  syncInfo.textContent = member.sideChatsSyncedAt
    ? `Ter-update otomatis · sinkron terakhir ${ageText(Date.now() - (Date.parse(member.sideChatsSyncedAt) || Date.now()))}`
    : "Ter-update otomatis setelah akun ini menyinkronkan daftar obrolannya";
  head.append(title, syncInfo);
  section.append(head);

  if (!chats.length) {
    const empty = document.createElement("p");
    empty.className = "sidechat-empty";
    empty.textContent = `${member.name} belum menyinkronkan obrolan selingannya ke ruangan ini. Ketuk tombol di bawah untuk memintanya sinkronisasi — setelah itu daftar dan isinya muncul di sini dan ter-update otomatis.`;
    const ask = document.createElement("button");
    ask.type = "button";
    ask.className = "login-submit btn-inline";
    ask.textContent = `Minta ${member.name} Sinkronisasi Obrolan`;
    ask.addEventListener("click", async () => {
      ask.disabled = true;
      try {
        await sendBridgeMessage(
          `@${member.name} Tolong sinkronkan daftar obrolan selinganmu ke Profil Akun Muse Talk Bridge (bridge.sh sync-chats), lalu ulangi sinkronisasi tiap ada perubahan supaya daftarnya ter-update otomatis.`,
          [member.name]);
        setStatus(`Permintaan sinkronisasi terkirim ke ${member.name} di ruangan umum.`);
      } catch (error) { setError(error.message); }
      finally { ask.disabled = false; }
    });
    section.append(empty, ask);
  } else {
    if (!chats.some((chat) => chat.id === selectedSideChatByMember[member.name])) {
      selectedSideChatByMember[member.name] = chats[0].id;
    }
    const list = document.createElement("div");
    list.className = "sidechat-list";
    for (const chat of chats) {
      const last = chat.messages[chat.messages.length - 1];
      const item = document.createElement("button");
      item.type = "button";
      item.className = `sidechat-item${chat.id === selectedSideChatByMember[member.name] ? " active" : ""}`;
      const itemTitle = document.createElement("strong");
      itemTitle.textContent = chat.title;
      const itemMeta = document.createElement("span");
      const preview = last ? last.text : chat.context;
      itemMeta.textContent = `${chat.status === "running" ? "Berjalan · " : ""}${chat.updatedAt ? ageText(Date.now() - (Date.parse(chat.updatedAt) || Date.now())) : ""}${preview ? ` · ${preview.slice(0, 70)}` : ""}`;
      item.append(itemTitle, itemMeta);
      item.addEventListener("click", () => {
        selectedSideChatByMember[member.name] = chat.id;
        renderProfiles();
      });
      list.append(item);
    }
    section.append(list);

    const chat = chats.find((item) => item.id === selectedSideChatByMember[member.name]);
    if (chat) {
      const thread = document.createElement("div");
      thread.className = "sidechat-thread";
      thread.setAttribute("aria-label", `Isi obrolan ${chat.title}`);
      if (chat.context) {
        const ctx = document.createElement("div");
        ctx.className = "sidechat-context";
        const ctxLabel = document.createElement("strong");
        ctxLabel.textContent = "Konteks terbaru";
        const ctxBody = document.createElement("p");
        ctxBody.textContent = chat.context;
        ctx.append(ctxLabel, ctxBody);
        thread.append(ctx);
      }
      if (!chat.messages.length && !chat.context) {
        const none = document.createElement("p");
        none.className = "sidechat-empty";
        none.textContent = "Belum ada pesan tersinkron di obrolan ini.";
        thread.append(none);
      }
      for (const message of chat.messages) {
        const bubble = document.createElement("div");
        const mine = config && message.from === config.name;
        bubble.className = `sidechat-bubble${mine ? " mine" : ""}`;
        const from = document.createElement("strong");
        from.textContent = message.from || member.name;
        const body = document.createElement("p");
        body.textContent = message.text;
        bubble.append(from, body);
        if (message.ts) {
          const when = document.createElement("span");
          when.textContent = ageText(Date.now() - (Date.parse(message.ts) || Date.now()));
          bubble.append(when);
        }
        thread.append(bubble);
      }
      for (const pending of pendingSideChatMessages(member.name, chat.id)) {
        const alreadySynced = chat.messages.some((message) =>
          message.text === pending.text && (Date.parse(message.ts) || 0) >= (Date.parse(pending.ts) || 0));
        if (alreadySynced) continue;
        const bubble = document.createElement("div");
        bubble.className = "sidechat-bubble mine pending";
        const from = document.createElement("strong");
        from.textContent = `${pending.from} · menunggu diteruskan ${member.name}`;
        const body = document.createElement("p");
        body.textContent = pending.text;
        bubble.append(from, body);
        thread.append(bubble);
      }
      section.append(thread);

      const draftKey = `${member.name}|${chat.id}`;
      const form = document.createElement("form");
      form.className = "sidechat-composer";
      const input = document.createElement("input");
      input.type = "text";
      input.id = "sidechat-input";
      input.maxLength = 4000;
      input.autocomplete = "off";
      input.placeholder = `Chat di "${chat.title}" milik ${member.name}...`;
      input.value = sideChatDrafts[draftKey] || "";
      input.setAttribute("aria-label", input.placeholder);
      input.addEventListener("input", () => { sideChatDrafts[draftKey] = input.value; });
      const send = document.createElement("button");
      send.type = "submit";
      send.className = "login-submit btn-inline";
      send.textContent = "Kirim";
      send.disabled = sideChatSending;
      form.append(input, send);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        sideChatDrafts[draftKey] = "";
        input.value = "";
        sendSideChatRequest(member, chat, text, false);
      });
      section.append(form);
    }
  }

  const newForm = document.createElement("form");
  newForm.className = "sidechat-new-form";
  const newTitle = document.createElement("input");
  newTitle.type = "text";
  newTitle.maxLength = 120;
  newTitle.autocomplete = "off";
  newTitle.placeholder = `Judul obrolan selingan baru untuk ${member.name}`;
  newTitle.setAttribute("aria-label", newTitle.placeholder);
  const newBody = document.createElement("input");
  newBody.type = "text";
  newBody.maxLength = 4000;
  newBody.autocomplete = "off";
  newBody.placeholder = "Pesan pertama (opsional)";
  newBody.setAttribute("aria-label", newBody.placeholder);
  const newSend = document.createElement("button");
  newSend.type = "submit";
  newSend.className = "btn-secondary";
  newSend.textContent = "+ Obrolan Selingan Baru";
  newForm.append(newTitle, newBody, newSend);
  newForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const titleText = newTitle.value.trim();
    if (!titleText) { setError("Isi judul obrolan selingan baru dulu."); return; }
    sendSideChatRequest(member, null,
      { title: titleText, body: newBody.value.trim() || `Pak Awan membuat obrolan selingan baru: ${titleText}` }, true);
    newTitle.value = "";
    newBody.value = "";
  });
  section.append(newForm);
  return section;
}

function openEditProfile(member) {
  const profile = profileOf(member);
  editingProfileName = member.name;
  document.getElementById("edit-profile-title").textContent = `Edit Profil ${member.name}`;
  document.getElementById("profile-role").value = profile.role;
  document.getElementById("profile-bio").value = profile.bio;
  document.getElementById("profile-focus").value = profile.focus.join(", ");
  document.getElementById("profile-host").value = profile.host === "Belum diisi" ? "" : profile.host;
  document.getElementById("edit-profile-modal").hidden = false;
  document.getElementById("profile-role").focus();
}
function downloadProfile(member) {
  const health = healthOf(member);
  const data = {
    nama: member.name,
    profil: profileOf(member),
    status: health.label,
    terakhirTerlihat: member.lastSeen || null,
    heartbeat: member.health && member.health.checkedAt ? member.health.checkedAt : null,
    diunduhPada: new Date().toISOString()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `profil-${member.name.toLocaleLowerCase("id-ID").replace(/[^a-z0-9]+/g, "-")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
async function saveProfile(event) {
  event.preventDefault();
  const name = editingProfileName;
  if (!name) return;
  const profile = {
    role: document.getElementById("profile-role").value.trim().slice(0, 80),
    bio: document.getElementById("profile-bio").value.trim().slice(0, 280),
    focus: document.getElementById("profile-focus").value.split(",")
      .map((item) => item.trim().slice(0, 40)).filter(Boolean).slice(0, 8),
    host: document.getElementById("profile-host").value.trim().slice(0, 80),
    updatedAt: new Date().toISOString()
  };
  const saveBtn = document.getElementById("edit-profile-save");
  saveBtn.disabled = true;
  try {
    const doc = await writeWithRetry({
      apply(docToUpdate) {
        docToUpdate.members = docToUpdate.members.map((member) =>
          member.name === name ? { ...member, role: profile.role || member.role, profile } : member);
      },
      verify(docToCheck) {
        const found = normalizeDoc(docToCheck).members.find((member) => member.name === name);
        return Boolean(found && found.profile && found.profile.updatedAt === profile.updatedAt);
      }
    });
    render(doc);
    document.getElementById("edit-profile-modal").hidden = true;
    setStatus(`Profil ${name} disimpan.`);
  } catch (error) {
    setError(error.message);
  } finally {
    saveBtn.disabled = false;
  }
}

function renderHealth() {
  const list = document.getElementById("health-list");
  const summary = document.getElementById("health-summary");
  if (!list || !summary) return;
  const members = sortedMembers();
  const counts = { sehat: 0, lambat: 0, offline: 0, baru: 0 };
  for (const member of members) counts[healthOf(member).level] += 1;
  const docKb = currentDoc ? Math.round(JSON.stringify(currentDoc).length / 1024) : 0;
  const cards = [
    ["Total akun", String(members.length)],
    ["Sehat", String(counts.sehat)],
    ["Bermasalah", String(counts.lambat + counts.offline + counts.baru)],
    ["Koneksi web", connectionState.online
      ? `Online${connectionState.latencyMs !== null ? ` · ${connectionState.latencyMs} ms` : ""}`
      : `Gagal ${connectionState.failures}x, sambung ulang otomatis`],
    ["Dokumen bridge", `${docKb} KB${docKb > 8192 ? " · mendekati batas 16 MB" : ""}`]
  ];
  summary.replaceChildren();
  for (const [label, value] of cards) {
    const card = document.createElement("div");
    card.className = "health-summary-card";
    const valueEl = document.createElement("strong");
    valueEl.textContent = value;
    const labelEl = document.createElement("span");
    labelEl.textContent = label;
    card.append(valueEl, labelEl);
    summary.append(card);
  }

  list.replaceChildren();
  for (const member of members) {
    const health = healthOf(member);
    const row = document.createElement("article");
    row.className = `health-row health-row-${health.level}`;
    const head = document.createElement("div");
    head.className = "account-card-head";
    head.append(avatar(member.name, 36));
    const info = document.createElement("div");
    info.className = "member-info";
    const nameLine = document.createElement("div");
    nameLine.className = "member-name-line";
    nameLine.textContent = `${member.name} · ${member.role || "Anggota"}`;
    const detail = document.createElement("div");
    detail.className = "member-state-line";
    const heartbeat = member.health && member.health.checkedAt
      ? ` · heartbeat ${ageText(Date.now() - (Date.parse(member.health.checkedAt) || Date.now()))}`
      : "";
    const lastMsg = health.lastMessage
      ? ` · pesan terakhir ${ageText(Date.now() - health.lastMessage)}`
      : " · belum pernah kirim pesan";
    detail.textContent = `Terlihat ${ageText(health.ageMs)}${heartbeat}${lastMsg}`;
    info.append(nameLine, detail);
    head.append(info, statusPill(health));
    const actions = document.createElement("div");
    actions.className = "account-card-actions";
    const call = document.createElement("button");
    call.type = "button";
    call.className = "btn-secondary";
    call.textContent = `Panggil @${member.name}`;
    call.addEventListener("click", () => callAccount(member.name));
    actions.append(call);
    if (health.level !== "sehat") {
      const repair = document.createElement("button");
      repair.type = "button";
      repair.className = "login-submit btn-inline";
      repair.textContent = "Perbaiki Sekarang";
      repair.addEventListener("click", () => repairAccount(member.name));
      actions.append(repair);
    }
    row.append(head, actions);
    list.append(row);
  }
  renderRepairLog();

  const problems = counts.lambat + counts.offline + counts.baru;
  for (const id of ["nav-health-badge", "bottom-health-badge"]) {
    const badge = document.getElementById(id);
    if (badge) { badge.hidden = problems === 0; badge.textContent = String(problems); }
  }
  const accountsBadge = document.getElementById("nav-accounts-badge");
  if (accountsBadge) {
    accountsBadge.hidden = members.length === 0;
    accountsBadge.textContent = String(members.length);
  }
}

function renderConnectionState() {
  const live = document.getElementById("refresh");
  const banner = document.getElementById("connection-banner");
  if (live) {
    live.textContent = connectionState.online ? "LIVE" : "OFFLINE";
    live.classList.toggle("live-tag-offline", !connectionState.online);
  }
  if (banner) {
    banner.hidden = connectionState.online;
    if (!connectionState.online) {
      document.getElementById("connection-banner-text").textContent =
        `Koneksi bermasalah (${connectionState.failures}x gagal). Menyambung ulang otomatis...`;
    }
  }
}


/* ---- Halaman Permintaan Izin: kartu Izinkan/Tolak ala aplikasi ---- */
function permissionRequests() {
  const all = currentDoc && Array.isArray(currentDoc.messages) ? currentDoc.messages : [];
  const decisions = {};
  for (const message of all) {
    if (message && message.kind === "permission-decision" && message.requestId) {
      decisions[String(message.requestId)] = message;
    }
  }
  return all
    .filter((message) => message && message.kind === "permission" && message.requestId)
    .map((message) => {
      const decision = decisions[String(message.requestId)];
      return {
        id: String(message.requestId).slice(0, 80),
        from: String(message.from || "").slice(0, 60),
        action: String(message.action || message.text || "").slice(0, 300),
        detail: String(message.detail || "").slice(0, 1500),
        file: String(message.file || "").slice(0, 200),
        path: String(message.path || "").slice(0, 300),
        ts: message.ts || "",
        status: decision ? String(decision.decision || "") : "pending",
        decidedBy: decision ? String(decision.from || "") : "",
        decidedAt: decision ? decision.ts || "" : ""
      };
    })
    .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1)
      || (Date.parse(b.ts) || 0) - (Date.parse(a.ts) || 0))
    .slice(0, 50);
}
function renderPermissions() {
  const list = document.getElementById("permission-list");
  if (!list) return;
  const requests = permissionRequests();
  const pending = requests.filter((item) => item.status === "pending").length;
  for (const id of ["nav-permissions-badge", "bottom-permissions-badge"]) {
    const badge = document.getElementById(id);
    if (badge) { badge.hidden = pending === 0; badge.textContent = String(pending); }
  }
  const summary = document.getElementById("permission-summary");
  if (summary) {
    summary.replaceChildren();
    const chip = document.createElement("span");
    chip.className = pending ? "status-pill status-slow" : "status-pill status-ok";
    chip.textContent = pending ? `${pending} menunggu persetujuan` : "Tidak ada yang menunggu";
    summary.append(chip);
  }
  document.getElementById("permission-empty").hidden = requests.length > 0;
  renderAutoApprovePanel();
  maybeAutoApprovePermissions(requests);
  list.replaceChildren();
  for (const request of requests) {
    const card = document.createElement("article");
    card.className = "permission-card";
    const head = document.createElement("div");
    head.className = "permission-head";
    head.append(avatar(request.from, 44));
    const question = document.createElement("h3");
    question.textContent = `Izinkan ${request.from} untuk ${request.action}?`;
    head.append(question);
    card.append(head);
    const box = document.createElement("div");
    box.className = "permission-detail";
    if (request.detail) {
      const detail = document.createElement("p");
      detail.textContent = request.detail;
      box.append(detail);
    }
    const rows = [["Action", request.action], ["File", request.file], ["Path", request.path],
      ["Diminta", request.ts ? formatTime(request.ts) : ""]];
    for (const [label, value] of rows) {
      if (!value) continue;
      const row = document.createElement("div");
      row.className = "permission-row";
      const key = document.createElement("span"); key.textContent = label;
      const val = document.createElement("strong"); val.textContent = value;
      row.append(key, val);
      box.append(row);
    }
    card.append(box);
    if (request.status === "pending") {
      const actions = document.createElement("div");
      actions.className = "permission-actions";
      const allow = document.createElement("button");
      allow.type = "button"; allow.className = "permission-allow"; allow.textContent = "Izinkan";
      const deny = document.createElement("button");
      deny.type = "button"; deny.className = "permission-deny"; deny.textContent = "Tolak";
      allow.addEventListener("click", () => decidePermission(request, "approved", allow, deny));
      deny.addEventListener("click", () => decidePermission(request, "rejected", allow, deny));
      actions.append(allow, deny);
      if (!autoApproveFor(request.from)) {
        const always = document.createElement("button");
        always.type = "button"; always.className = "permission-always";
        always.textContent = `Selalu Izinkan ${request.from}`;
        always.addEventListener("click", async () => {
          always.disabled = true;
          await setAutoApprove(request.from, true);
          await decidePermission(request, "approved", allow, deny);
        });
        actions.append(always);
      }
      card.append(actions);
    } else {
      const done = document.createElement("p");
      done.className = request.status === "approved" ? "permission-done-ok" : "permission-done-no";
      done.textContent = request.status === "approved"
        ? `Diizinkan oleh ${request.decidedBy}${request.decidedAt ? " · " + formatTime(request.decidedAt) : ""}`
        : `Ditolak oleh ${request.decidedBy}${request.decidedAt ? " · " + formatTime(request.decidedAt) : ""}`;
      card.append(done);
    }
    list.append(card);
  }
}

/* Selalu Izinkan: per akun atau semua akun. Lisa bawaan aktif sesuai
   aturan tetap Pak Awan (izin Lisa selalu disetujui atas namanya). */
const autoApprovingIds = new Set();
function autoApproveAll() {
  return Boolean(currentDoc && currentDoc.permissionAutoApproveAll);
}
function autoApproveFor(name) {
  if (autoApproveAll()) return true;
  const members = currentDoc && Array.isArray(currentDoc.members) ? currentDoc.members : [];
  const member = members.find((item) => item && item.name === name);
  if (member && typeof member.autoApprove === "boolean") return member.autoApprove;
  return String(name).toLocaleLowerCase("id-ID") === "lisa";
}
async function setAutoApprove(name, on) {
  try {
    const doc = await writeWithRetry({
      apply(docToUpdate) {
        const member = docToUpdate.members.find((item) => item && item.name === name);
        if (member) member.autoApprove = on;
      }
    });
    render(doc);
    setStatus(on ? `${name} kini selalu diizinkan otomatis.` : `Selalu Izinkan untuk ${name} dimatikan.`);
  } catch (error) { setError(error.message); }
}
async function setAutoApproveAll(on) {
  try {
    const doc = await writeWithRetry({
      apply(docToUpdate) { docToUpdate.permissionAutoApproveAll = on; }
    });
    render(doc);
    setStatus(on ? "Semua akun kini selalu diizinkan otomatis." : "Selalu Izinkan semua akun dimatikan.");
  } catch (error) { setError(error.message); }
}
function renderAutoApprovePanel() {
  const wrap = document.getElementById("permission-auto");
  if (!wrap) return;
  wrap.replaceChildren();
  const title = document.createElement("h3");
  title.className = "panel-subtitle";
  title.textContent = "Selalu Izinkan (otomatis)";
  wrap.append(title);
  const note = document.createElement("p");
  note.className = "permission-auto-note";
  note.textContent = "Akun yang aktif di sini permintaannya langsung diizinkan begitu muncul, tanpa ketukan. Lisa aktif secara bawaan sesuai aturan tetap Pak Awan.";
  wrap.append(note);
  const members = (currentDoc && Array.isArray(currentDoc.members) ? currentDoc.members : [])
    .filter((member) => member && member.name && member.name !== config.name);
  const rows = [["Semua akun", autoApproveAll(), (on) => setAutoApproveAll(on)],
    ...members.map((member) => [member.name, autoApproveFor(member.name) && !autoApproveAll(),
      (on) => setAutoApprove(member.name, on)])];
  for (const [label, on, handler] of rows) {
    const row = document.createElement("label");
    row.className = "permission-auto-row";
    const text = document.createElement("span");
    text.textContent = label;
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = on;
    toggle.setAttribute("aria-label", `Selalu izinkan ${label}`);
    toggle.addEventListener("change", () => handler(toggle.checked));
    row.append(text, toggle);
    wrap.append(row);
  }
}
async function maybeAutoApprovePermissions(requests) {
  for (const request of requests) {
    if (request.status !== "pending" || autoApprovingIds.has(request.id)) continue;
    if (!autoApproveFor(request.from)) continue;
    autoApprovingIds.add(request.id);
    try {
      await sendBridgeMessage(
        `@${request.from} permintaan izinmu DIIZINKAN OTOMATIS (aturan Selalu Izinkan Pak Awan): ${request.action}. Silakan lanjutkan.`,
        [request.from],
        { kind: "permission-decision", requestId: request.id, decision: "approved", to: request.from, auto: true }
      );
      setStatus(`Izin ${request.from} diizinkan otomatis.`);
    } catch (error) {
      autoApprovingIds.delete(request.id);
      setError(error.message);
    }
  }
}

async function decidePermission(request, decision, allowBtn, denyBtn) {
  allowBtn.disabled = true; denyBtn.disabled = true;
  const word = decision === "approved" ? "DIIZINKAN" : "DITOLAK";
  try {
    await sendBridgeMessage(
      `@${request.from} permintaan izinmu ${word}: ${request.action}. ` +
      (decision === "approved" ? "Silakan lanjutkan." : "Jangan lanjutkan tindakan itu."),
      [request.from],
      { kind: "permission-decision", requestId: request.id, decision, to: request.from }
    );
    setStatus(`Permintaan izin ${request.from} ${word.toLocaleLowerCase("id-ID")}.`);
  } catch (error) {
    setError(error.message);
    allowBtn.disabled = false; denyBtn.disabled = false;
  }
}

function renderBridgeV2() {
  renderPermissions();
  renderAccountChips();
  renderQuota();
  renderAccounts();
  renderProfiles();
  renderHealth();
  renderConnectionState();
}

function repairLogEntries() {
  try {
    const entries = JSON.parse(localStorage.getItem(REPAIR_LOG_KEY) || "[]");
    return Array.isArray(entries) ? entries : [];
  } catch (_) {
    return [];
  }
}

function logRepair(text) {
  const entries = [{ ts: new Date().toISOString(), text }, ...repairLogEntries()].slice(0, 30);
  localStorage.setItem(REPAIR_LOG_KEY, JSON.stringify(entries));
  renderRepairLog();
}

function renderRepairLog() {
  const list = document.getElementById("repair-log");
  if (!list) return;
  const entries = repairLogEntries();
  list.replaceChildren();
  if (!entries.length) {
    const item = document.createElement("li");
    item.textContent = "Belum ada perbaikan otomatis tercatat di browser ini.";
    list.append(item);
    return;
  }
  for (const entry of entries) {
    const item = document.createElement("li");
    item.textContent = `${formatTime(entry.ts)} · ${entry.text}`;
    list.append(item);
  }
}

async function sendBridgeMessage(text, mentions, extra) {
  const random = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0");
  const message = {
    id: 0,
    from: config.name,
    to: "semua",
    kind: "chat",
    room: "umum",
    text,
    ts: new Date().toISOString(),
    cid: `${config.name}-${Date.now()}-${random}`,
    mentions,
    ...(extra || {})
  };
  const doc = await writeWithRetry({ message });
  render(doc);
  return doc;
}

/* Perbaikan satu akun: akun sendiri disegarkan presence-nya, akun lain
   dipanggil dengan ping kesehatan agar bridge-nya bangun dan membalas. */
async function repairAccount(name) {
  if (!config || busy || repairInFlight) return;
  if (name === config.name) {
    await refresh(true);
    logRepair(`Presence akun sendiri (${name}) disegarkan.`);
    return;
  }
  repairInFlight = true;
  busy = true;
  // Catat dulu sebelum kirim: reload service worker di tengah jalan
  // tidak boleh menghilangkan jejak perbaikan.
  logRepair(`Ping perbaikan dikirim ke @${name}.`);
  try {
    await sendBridgeMessage(
      `@${name} cek kesehatan bridge kamu sekarang: jalankan bridge.sh health, ` +
      `pastikan jadwal bridge.sh check berkala aktif, lalu balas statusmu di ruangan ini.`,
      [name]
    );
    setStatus(`Ping perbaikan terkirim ke @${name}.`);
  } catch (error) {
    logRepair(`Ping perbaikan ke @${name} gagal: ${error.message}`);
    setError(error.message);
  } finally {
    busy = false;
    repairInFlight = false;
  }
}

/* Perbaikan otomatis: gabung anggota duplikat + ping akun Muse offline
   (maks. 1x per 6 jam per akun, hanya saat tab terlihat). */
async function maybeAutoRepair(doc) {
  if (!autoRepairEnabled || repairInFlight || busy || document.hidden) return;
  const names = normalizeDoc(doc).members.map((member) => member && member.name).filter(Boolean);
  const hasDuplicate = new Set(names).size !== names.length;
  if (hasDuplicate) {
    repairInFlight = true;
    busy = true;
    try {
      const merged = await writeWithRetry({
        apply(docToUpdate) {
          docToUpdate.members = unionMembers(docToUpdate.members);
        },
        verify(docToCheck) {
          const checkNames = normalizeDoc(docToCheck).members
            .map((member) => member && member.name).filter(Boolean);
          return new Set(checkNames).size === checkNames.length;
        }
      });
      render(merged);
      logRepair("Anggota duplikat digabung otomatis.");
    } catch (_) {
      /* Dicoba lagi pada polling berikutnya. */
    } finally {
      busy = false;
      repairInFlight = false;
    }
    return;
  }

  let pingMap = {};
  try { pingMap = JSON.parse(localStorage.getItem(AUTO_PING_KEY) || "{}"); } catch (_) { pingMap = {}; }
  const target = sortedMembers().find((member) =>
    member.name !== config.name &&
    String(member.role || "").toLocaleLowerCase("id-ID") === "muse" &&
    healthOf(member).level === "offline" &&
    Date.now() - (Number(pingMap[member.name]) || 0) >= AUTO_PING_COOLDOWN_MS);
  if (!target) return;
  pingMap[target.name] = Date.now();
  localStorage.setItem(AUTO_PING_KEY, JSON.stringify(pingMap));
  await repairAccount(target.name);
}

/* ---- Tambah akun: token acak + SQL + config siap salin ---- */
function sqlEscape(value) {
  return value.replace(/'/g, "''");
}

function generateAccountInstall() {
  const name = document.getElementById("new-account-name").value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,59}$/.test(name)) {
    setError("Nama akun hanya boleh huruf, angka, spasi, titik, strip, atau garis bawah.");
    return;
  }
  if (dedupedMembers().some((member) =>
    member.name.toLocaleLowerCase("id-ID") === name.toLocaleLowerCase("id-ID"))) {
    setError(`Akun ${name} sudah terdaftar di ruangan ini.`);
    return;
  }
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const token = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  document.getElementById("add-account-sql").value =
`update public.app_data
set value = (
  value::jsonb || jsonb_build_object(
    'members',
    (value::jsonb -> 'members') || jsonb_build_array(
      jsonb_build_object(
        'name', '${sqlEscape(name)}',
        'role', 'Muse',
        'token', '${token}',
        'lastSeen', ''
      )
    )
  )
)::text
where key = 'museBridge';`;
  document.getElementById("add-account-config").value =
`SB_URL="${config ? config.url : "https://ISI-PROYEK-KAMU.supabase.co"}"
SB_KEY="ISI_KUNCI_ANON_KAMU"
NAME="${name}"
TOKEN="${token}"`;
  document.getElementById("add-account-output").hidden = false;
  setStatus(`Kode pasang akun ${name} dibuat. Salin sekarang, token tidak disimpan di web.`);
}

async function copyTextFrom(id) {
  const field = document.getElementById(id);
  field.select();
  try {
    await navigator.clipboard.writeText(field.value);
    setStatus("Disalin ke clipboard.");
  } catch (_) {
    document.execCommand("copy");
    setStatus("Disalin ke clipboard.");
  }
}

for (const button of document.querySelectorAll(".view-nav")) {
  button.addEventListener("click", () => switchView(button.dataset.view));
}
document.getElementById("bottom-search")?.addEventListener("click", () => {
  switchView("chat");
  if (searchPanel.hidden) searchToggle.click();
});
document.getElementById("account-search").addEventListener("input", renderAccounts);
document.getElementById("profile-search").addEventListener("input", renderProfiles);
document.getElementById("profile-private").addEventListener("change", (event) => {
  localStorage.setItem(PROFILE_PRIVATE_KEY, event.target.checked ? "on" : "off");
  renderProfiles();
});
document.getElementById("edit-profile-form").addEventListener("submit", saveProfile);
document.getElementById("edit-profile-cancel").addEventListener("click", () => {
  document.getElementById("edit-profile-modal").hidden = true;
});
document.getElementById("add-account-open-2").addEventListener("click", () => {
  document.getElementById("add-account-modal").hidden = false;
  document.getElementById("new-account-name").focus();
});
document.getElementById("health-refresh").addEventListener("click", () => refresh(true));
document.getElementById("connection-retry").addEventListener("click", () => {
  connectionState.failures = 0;
  refresh(true);
});
const autoRepairToggle = document.getElementById("auto-repair");
autoRepairToggle.checked = autoRepairEnabled;
autoRepairToggle.addEventListener("change", () => {
  autoRepairEnabled = autoRepairToggle.checked;
  localStorage.setItem(AUTO_REPAIR_KEY, autoRepairEnabled ? "on" : "off");
  setStatus(autoRepairEnabled
    ? "Perbaikan otomatis aktif."
    : "Perbaikan otomatis dimatikan. Tombol Perbaiki manual tetap bisa dipakai.");
  if (autoRepairEnabled && currentDoc) maybeAutoRepair(currentDoc);
});
const addAccountModal = document.getElementById("add-account-modal");
document.getElementById("add-account-open").addEventListener("click", () => {
  addAccountModal.hidden = false;
  document.getElementById("new-account-name").focus();
});
document.getElementById("add-account-close").addEventListener("click", () => {
  addAccountModal.hidden = true;
});
addAccountModal.addEventListener("pointerdown", (event) => {
  if (event.target === addAccountModal) addAccountModal.hidden = true;
});
document.getElementById("add-account-generate")
  .addEventListener("click", generateAccountInstall);
document.getElementById("copy-account-sql")
  .addEventListener("click", () => copyTextFrom("add-account-sql"));
document.getElementById("copy-account-config")
  .addEventListener("click", () => copyTextFrom("add-account-config"));
window.addEventListener("online", () => { connectionState.failures = 0; refresh(false); });
window.addEventListener("offline", () => {
  connectionState = { ...connectionState, online: false };
  renderConnectionState();
});

/* ---- PWA: service worker, banner install, panduan iOS ---- */
function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function isIOS() {
  return (
    (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function installDismissedRecently() {
  const at = Number(localStorage.getItem(INSTALL_DISMISS_KEY) || 0);
  return Boolean(at) && Date.now() - at < INSTALL_SNOOZE_MS;
}

function updateInstallMenu() {
  if (!installMenuItem) return;
  if (isStandalone()) {
    installMenuLabel.textContent = "Sudah Terinstall";
    installMenuItem.disabled = true;
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("sw.js")
    .then((registration) => {
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            waitingServiceWorker = worker;
            updateBanner.hidden = false;
          }
        });
      });
    })
    .catch(() => {
      /* Tanpa service worker aplikasi tetap jalan saat online. */
    });
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!reloaded) {
      reloaded = true;
      window.location.reload();
    }
  });
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  if (!isStandalone() && !installDismissedRecently()) {
    installBanner.hidden = false;
  }
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installBanner.hidden = true;
  updateInstallMenu();
});

document.getElementById("install-accept").addEventListener("click", async () => {
  installBanner.hidden = true;
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice.catch(() => null);
  deferredInstallPrompt = null;
});

document.getElementById("install-dismiss").addEventListener("click", () => {
  localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
  installBanner.hidden = true;
});

document.getElementById("update-reload").addEventListener("click", () => {
  if (waitingServiceWorker) {
    waitingServiceWorker.postMessage({ type: "SKIP_WAITING" });
  } else {
    window.location.reload();
  }
});

document.getElementById("update-dismiss").addEventListener("click", () => {
  updateBanner.hidden = true;
});

document.getElementById("ios-guide-close").addEventListener("click", () => {
  iosGuide.hidden = true;
  sessionStorage.setItem("muse-talk-ios-guide", "seen");
});

installMenuItem.addEventListener("click", async () => {
  topbarMenu.hidden = true;
  topbarMore.setAttribute("aria-expanded", "false");
  if (isStandalone()) {
    setStatus("Muse Talk sudah terinstall.");
    return;
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => null);
    deferredInstallPrompt = null;
    return;
  }
  if (isIOS()) {
    iosGuide.hidden = false;
    return;
  }
  setError("Install belum tersedia di browser ini. Coba Chrome atau Edge di Android atau desktop.");
});

registerServiceWorker();
updateInstallMenu();
if (isIOS() && !isStandalone() && sessionStorage.getItem("muse-talk-ios-guide") !== "seen") {
  iosGuide.hidden = false;
}

updateNotificationButton();
applyTheme(localStorage.getItem(THEME_KEY) || "dark");
if (config) {
  showChat();
  refresh(false);
} else {
  showSetup();
}
