"use strict";

/* ==============================
   KINO TAJ PRO + KINO AI PRO
   ============================== */

const $ = id => document.getElementById(id);

const DB_NAME = "KinoTajProPermanent";
const STORE = "movies";
const DEFAULT_ADMIN_PASSWORD = "12345";

let db = null;
let currentFilter = "all";
let currentArchivePage = 1;
let currentArchiveQuery = "";
let currentArchiveIdentifier = "";
let currentArchiveMetadata = null;
let currentObjectURL = null;
let toastTimer = null;

let archiveAbort = null;
const activeDownloads = new Set();

const FAVORITES_KEY = "kinoFavorites";
const HISTORY_KEY = "kinoHistory";
const ADMIN_KEY = "kinoAdminPassword";

/* ---------- УМУМӢ ---------- */

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function getAdminPassword() {
  return localStorage.getItem(ADMIN_KEY) || DEFAULT_ADMIN_PASSWORD;
}

function isAdmin() {
  return sessionStorage.getItem("kinoAdmin") === "yes";
}

function updateAdminUI() {
  document.querySelectorAll(".admin-only").forEach(el => {
    el.classList.toggle("hidden", !isAdmin());
  });

  $("adminBtn").textContent = isAdmin() ? "● Админ фаъол" : "♙ Админ";
  $("adminBtn").classList.toggle("admin-active", isAdmin());
}

function showModal(id) {
  $(id).classList.remove("hidden");
}

function closeModal(id) {
  $(id).classList.add("hidden");
}

document.querySelectorAll("[data-close]").forEach(btn => {
  btn.addEventListener("click", () => closeModal(btn.dataset.close));
});

document.querySelectorAll(".modal").forEach(modal => {
  modal.addEventListener("click", event => {
    if (event.target === modal) modal.classList.add("hidden");
  });
});

/* ---------- INDEXED DB ---------- */

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("Браузер IndexedDB-ро дастгирӣ намекунад."));
      return;
    }

    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("addedAt", "addedAt", { unique: false });
      }
    };

    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onerror = () => reject(request.error);
  });
}

function dbAction(mode, action) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("Базаи маълумот кушода нашудааст."));
      return;
    }

    const transaction = db.transaction(STORE, mode);
    const store = transaction.objectStore(STORE);
    let request;

    try {
      request = action(store);
    } catch (error) {
      reject(error);
      return;
    }

    let result;
    if (request) {
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error);
    }

    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Амалиёт бекор шуд."));
  });
}

function getMovies() {
  return dbAction("readonly", store => store.getAll());
}

function saveMovie(movie) {
  return dbAction("readwrite", store => store.put(movie));
}

function deleteMovie(id) {
  return dbAction("readwrite", store => store.delete(id));
}

/* ---------- FAVORITES & HISTORY ---------- */

function getFavorites() {
  try {
    return JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveFavorites(items) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(items));
}

function isFavorite(id) {
  return getFavorites().includes(id);
}

function toggleFavorite(id) {
  const favorites = getFavorites();
  const next = favorites.includes(id)
    ? favorites.filter(item => item !== id)
    : [...favorites, id];

  saveFavorites(next);
  renderLibrary();
}

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

function addHistory(id) {
  const history = getHistory().filter(item => item !== id);
  history.unshift(id);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 100)));
}

/* ---------- ФОРМАТ ---------- */

function formatBytes(bytes) {
  if (!Number.isFinite(Number(bytes)) || Number(bytes) <= 0) return "Андоза номаълум";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = Number(bytes);
  let index = 0;

  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index++;
  }

  return size.toFixed(index === 0 ? 0 : 1) + " " + units[index];
}

function getExtension(name) {
  const parts = String(name || "").split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
}

function getVideoMime(extension) {
  const types = {
    mp4: "video/mp4",
    webm: "video/webm",
    ogv: "video/ogg",
    ogg: "video/ogg",
    mov: "video/quicktime",
    m4v: "video/mp4"
  };
  return types[extension] || "application/octet-stream";
}

function makeId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : "movie_" + Date.now() + "_" + Math.random().toString(16).slice(2);
}

function posterFallback() {
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="530">
      <rect width="100%" height="100%" fill="#20283a"/>
      <text x="50%" y="48%" fill="#e7b34c" font-size="34" text-anchor="middle">KINO TAJ</text>
      <text x="50%" y="58%" fill="#aab2c2" font-size="18" text-anchor="middle">PRO</text>
    </svg>`
  );
}

/* ---------- ГУЗАРИШИ САҲИФА ---------- */

function showHome() {
  $("homePage").classList.remove("hidden");
  $("aiPage").classList.add("hidden");
  $("homeTab").classList.add("active");
  $("aiTab").classList.remove("active");
  renderLibrary();
}

function showAI() {
  $("homePage").classList.add("hidden");
  $("aiPage").classList.remove("hidden");
  $("homeTab").classList.remove("active");
  $("aiTab").classList.add("active");

  if (isAdmin()) {
    $("adminLogin").classList.add("hidden");
    $("aiDashboard").classList.remove("hidden");
  } else {
    $("adminLogin").classList.remove("hidden");
    $("aiDashboard").classList.add("hidden");
  }
}

$("homeTab").addEventListener("click", showHome);
$("brandHome").addEventListener("click", event => {
  event.preventDefault();
  showHome();
});
$("aiTab").addEventListener("click", showAI);

$("browseBtn").addEventListener("click", () => {
  $("librarySection").scrollIntoView({ behavior: "smooth" });
});

$("themeBtn").addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem("kinoTheme", document.body.classList.contains("light") ? "light" : "dark");
});

if (localStorage.getItem("kinoTheme") === "light") {
  document.body.classList.add("light");
}

/* ---------- ВОРИДШАВИИ АДМИН ---------- */

function loginAdmin(password, errorElement) {
  if (password !== getAdminPassword()) {
    errorElement.textContent = "Парол нодуруст аст!";
    return false;
  }

  sessionStorage.setItem("kinoAdmin", "yes");
  errorElement.textContent = "";
  updateAdminUI();
  showHome();
  toast("Шумо ҳамчун админ ворид шудед.");
  return true;
}

$("adminBtn").addEventListener("click", () => {
  if (isAdmin()) {
    showHome();
    $("adminPanel").scrollIntoView({ behavior: "smooth" });
  } else {
    showModal("loginModal");
  }
});

$("homeLoginForm").addEventListener("submit", event => {
  event.preventDefault();
  const ok = loginAdmin($("homeAdminPassword").value, $("homeLoginError"));
  if (ok) {
    $("homeAdminPassword").value = "";
    closeModal("loginModal");
  }
});

$("loginForm").addEventListener("submit", event => {
  event.preventDefault();
  const ok = loginAdmin($("adminPassword").value, $("loginError"));
  if (ok) {
    $("adminPassword").value = "";
    $("adminLogin").classList.add("hidden");
    $("aiDashboard").classList.remove("hidden");
  }
});

function logoutAdmin() {
  sessionStorage.removeItem("kinoAdmin");
  updateAdminUI();
  showHome();
  toast("Аз ҳисоби админ баромадед.");
}

$("logoutBtn").addEventListener("click", logoutAdmin);
$("aiLogoutBtn").addEventListener("click", () => {
  logoutAdmin();
  showAI();
});

/* ---------- ИВАЗИ ПАРОЛ ---------- */

$("changePasswordBtn").addEventListener("click", () => showModal("passwordModal"));

$("passwordForm").addEventListener("submit", event => {
  event.preventDefault();

  if (!isAdmin()) {
    toast("Аввал ҳамчун админ ворид шав.");
    return;
  }

  const oldPassword = $("oldPassword").value;
  const newPassword = $("newPassword").value;
  const confirmPassword = $("confirmPassword").value;

  if (oldPassword !== getAdminPassword()) {
    toast("Пароли ҳозира нодуруст аст.");
    return;
  }

  if (newPassword.length < 5) {
    toast("Пароли нав бояд камаш 5 рамз дошта бошад.");
    return;
  }

  if (newPassword !== confirmPassword) {
    toast("Паролҳо мувофиқат намекунанд.");
    return;
  }

  localStorage.setItem(ADMIN_KEY, newPassword);
  $("passwordForm").reset();
  closeModal("passwordModal");
  toast("Пароли нав нигоҳ дошта шуд.");
});

/* ---------- ИЛОВАИ ФИЛМИ МАҲАЛЛӢ ---------- */

$("addMovieBtn").addEventListener("click", () => {
  if (!isAdmin()) {
    toast("Танҳо админ метавонад филм илова кунад.");
    return;
  }
  $("localFiles").click();
});

$("localFiles").addEventListener("change", async event => {
  if (!isAdmin()) {
    toast("Иҷозат нест.");
    event.target.value = "";
    return;
  }

  const files = [...event.target.files];
  if (!files.length) return;

  for (const file of files) {
    if (!file.type.startsWith("video/") &&
        !["mkv", "avi", "mov", "m4v"].includes(getExtension(file.name))) {
      toast("Ин файл видео нест: " + file.name);
      continue;
    }

    try {
      await saveMovie({
        id: makeId(),
        name: file.name.replace(/\.[^.]+$/, ""),
        fileName: file.name,
        type: file.type || getVideoMime(getExtension(file.name)),
        extension: getExtension(file.name),
        size: file.size,
        addedAt: Date.now(),
        blob: file,
        source: "Компютери ман",
        description: "Файли аз компютер илова шуда",
        poster: ""
      });
    } catch (error) {
      console.error(error);
      toast("Файл нигоҳ дошта нашуд. Эҳтимол ҳаҷми файл аз лимити браузер зиёд аст.");
    }
  }

  event.target.value = "";
  await renderLibrary();
  toast("Амалиёти илова анҷом ёфт.");
});

/* ---------- КИТОБХОНА ---------- */

function movieCard(movie) {
  const poster = movie.poster || posterFallback();
  const adminControls = isAdmin()
    ? `<button class="delete-card" data-delete="${escapeHTML(movie.id)}">Нест кардан</button>`
    : "";

  return `
    <article class="movie-card">
      <img class="poster" src="${escapeHTML(poster)}" alt="Постери филм"
           onerror="this.src='${posterFallback()}'">
      <div class="card-content">
        <h3>${escapeHTML(movie.name)}</h3>
        <div class="card-meta">
          ${escapeHTML((movie.extension || getExtension(movie.fileName) || "VIDEO").toUpperCase())}
          · ${formatBytes(movie.size)}
        </div>
        <p class="card-description">${escapeHTML(movie.description || movie.source || "")}</p>
        <div class="card-actions">
          <button class="play-card" data-play="${escapeHTML(movie.id)}">▶ Тамошо</button>
          <button data-favorite="${escapeHTML(movie.id)}">${isFavorite(movie.id) ? "♥" : "♡"}</button>
          ${adminControls}
        </div>
        ${isAdmin() && !movie.blob ? `<button class="small-btn" style="width:100%;margin-top:8px" data-attach="${escapeHTML(movie.id)}">Иловаи видеои маҳаллӣ</button>` : ""}
      </div>
    </article>
  `;
}

async function renderLibrary() {
  if (!db) return;

  try {
    const movies = await getMovies();
    const favorites = getFavorites();
    const history = getHistory();

    $("movieCount").textContent = movies.length;
    $("favoriteCount").textContent = favorites.length;
    $("downloadCount").textContent = movies.filter(m => m.source === "Internet Archive").length;

    let filtered = [...movies];
    const search = $("librarySearch").value.trim().toLowerCase();
    const type = $("typeFilter").value;

    if (search) {
      filtered = filtered.filter(movie =>
        (movie.name || "").toLowerCase().includes(search) ||
        (movie.description || "").toLowerCase().includes(search)
      );
    }

    if (currentFilter === "favorites") {
      filtered = filtered.filter(movie => favorites.includes(movie.id));
    } else if (currentFilter === "history") {
      filtered = filtered.filter(movie => history.includes(movie.id));
      filtered.sort((a, b) => history.indexOf(a.id) - history.indexOf(b.id));
    }

    if (type !== "all") {
      filtered = filtered.filter(movie => {
        const ext = movie.extension || getExtension(movie.fileName);
        return type === "other"
          ? !["mp4", "mkv", "webm"].includes(ext)
          : ext === type;
      });
    }

    const sort = $("sortMovies").value;
    if (currentFilter !== "history") {
      if (sort === "new") filtered.sort((a, b) => b.addedAt - a.addedAt);
      if (sort === "old") filtered.sort((a, b) => a.addedAt - b.addedAt);
      if (sort === "az") filtered.sort((a, b) => a.name.localeCompare(b.name));
      if (sort === "za") filtered.sort((a, b) => b.name.localeCompare(a.name));
      if (sort === "large") filtered.sort((a, b) => b.size - a.size);
    }

    $("movieGrid").innerHTML = filtered.length
      ? filtered.map(movieCard).join("")
      : `<div class="empty-state">Филм ёфт нашуд.</div>`;

  } catch (error) {
    console.error(error);
    toast("Хатои хондани китобхона.");
  }
}

$("librarySearch").addEventListener("input", renderLibrary);
$("sortMovies").addEventListener("change", renderLibrary);
$("typeFilter").addEventListener("change", renderLibrary);

$("allFilter").addEventListener("click", () => setFilter("all"));
$("favFilter").addEventListener("click", () => setFilter("favorites"));
$("historyFilter").addEventListener("click", () => setFilter("history"));

function setFilter(filter) {
  currentFilter = filter;
  $("allFilter").classList.toggle("selected", filter === "all");
  $("favFilter").classList.toggle("selected", filter === "favorites");
  $("historyFilter").classList.toggle("selected", filter === "history");
  renderLibrary();
}

$("movieGrid").addEventListener("click", async event => {
  const playButton = event.target.closest("[data-play]");
  const favoriteButton = event.target.closest("[data-favorite]");
  const deleteButton = event.target.closest("[data-delete]");
  const attachButton = event.target.closest("[data-attach]");

  if (playButton) playMovie(playButton.dataset.play);

  if (favoriteButton) {
    toggleFavorite(favoriteButton.dataset.favorite);
  }

  if (deleteButton) {
    if (!isAdmin()) {
      toast("Танҳо админ метавонад филмро нест кунад.");
      return;
    }

    const id = deleteButton.dataset.delete;
    if (!confirm("Ин филмро аз китобхона нест мекунӣ?")) return;

    await deleteMovie(id);
    saveFavorites(getFavorites().filter(item => item !== id));
    localStorage.setItem(HISTORY_KEY, JSON.stringify(getHistory().filter(item => item !== id)));
    renderLibrary();
    toast("Филм нест карда шуд.");
  }

  if (attachButton) {
    if (!isAdmin()) return;
    pendingAttachId = attachButton.dataset.attach;
    $("localFiles").click();
  }
});

let pendingAttachId = null;

$("localFiles").addEventListener("change", async event => {
  if (!pendingAttachId || !isAdmin()) return;

  const file = event.target.files[0];
  const id = pendingAttachId;
  pendingAttachId = null;
  event.target.value = "";

  if (!file) return;

  const movies = await getMovies();
  const movie = movies.find(item => item.id === id);
  if (!movie) return;

  movie.blob = file;
  movie.fileName = file.name;
  movie.type = file.type || getVideoMime(getExtension(file.name));
  movie.extension = getExtension(file.name);
  movie.size = file.size;

  await saveMovie(movie);
  renderLibrary();
  toast("Видеофайл ба филм пайваст шуд.");
}, true);

/* ---------- ПЛЕЕР ---------- */

async function playMovie(id) {
  const movies = await getMovies();
  const movie = movies.find(item => item.id === id);

  if (!movie || !movie.blob) {
    toast("Файли видео дастрас нест. Админ бояд видеоро илова кунад.");
    return;
  }

  if (currentObjectURL) URL.revokeObjectURL(currentObjectURL);

  currentObjectURL = URL.createObjectURL(movie.blob);
  $("videoPlayer").src = currentObjectURL;
  $("videoPlayer").load();

  $("playerTitle").textContent = movie.name;
  $("emptyPlayer").classList.add("hidden");

  addHistory(id);
  $("videoPlayer").play().catch(() => {
    toast("Барои оғоз кардани видео тугмаи Play-ро пахш кун.");
  });

  $("playerTitle").scrollIntoView({ behavior: "smooth", block: "center" });
}

$("videoPlayer").addEventListener("error", () => {
  toast("Ин формат дар браузери шумо дастгирӣ намешавад.");
});

$("videoPlayer").addEventListener("ended", () => {
  if (!$("videoPlayer").loop) {
    $("emptyPlayer").classList.remove("hidden");
  }
});

$("back10").addEventListener("click", () => {
  $("videoPlayer").currentTime = Math.max(0, $("videoPlayer").currentTime - 10);
});

$("forward10").addEventListener("click", () => {
  const video = $("videoPlayer");
  if (Number.isFinite(video.duration)) {
    video.currentTime = Math.min(video.duration, video.currentTime + 10);
  }
});

$("stopBtn").addEventListener("click", () => {
  $("videoPlayer").pause();
  $("videoPlayer").currentTime = 0;
});

$("volumeRange").addEventListener("input", event => {
  $("videoPlayer").volume = Number(event.target.value);
});

$("speedSelect").addEventListener("change", event => {
  $("videoPlayer").playbackRate = Number(event.target.value);
});

$("fullscreenBtn").addEventListener("click", async () => {
  const video = $("videoPlayer");
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (video.requestFullscreen) {
      await video.requestFullscreen();
    } else {
      toast("Fullscreen дастгирӣ намешавад.");
    }
  } catch {
    toast("Fullscreen иҷро нашуд.");
  }
});

$("pipBtn").addEventListener("click", async () => {
  const video = $("videoPlayer");
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
    } else if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
      await video.requestPictureInPicture();
    } else {
      toast("PiP дар ин браузер дастгирӣ намешавад.");
    }
  } catch {
    toast("PiP иҷро нашуд.");
  }
});

$("repeatBtn").addEventListener("click", () => {
  const video = $("videoPlayer");
  video.loop = !video.loop;
  $("repeatBtn").textContent = video.loop ? "↻ Такрор: Фаъол" : "↻ Такрор: Хомӯш";
});

document.addEventListener("keydown", event => {
  if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
  if ($("homePage").classList.contains("hidden")) return;

  const video = $("videoPlayer");
  if (event.code === "Space") {
    event.preventDefault();
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }
  if (event.code === "ArrowRight") video.currentTime += 5;
  if (event.code === "ArrowLeft") video.currentTime = Math.max(0, video.currentTime - 5);
});

/* ---------- INTERNET ARCHIVE SEARCH ---------- */

const ARCHIVE_API = "https://archive.org/advancedsearch.php";

function makeArchiveQuery(search) {
  const clean = search.replace(/[^\p{L}\p{N}\s-]/gu, " ").trim();
  const words = clean.split(/\s+/).filter(Boolean).slice(0, 8);

  if (!words.length) return 'mediatype:movies';

  // Ҳамаи калимаҳои ҷустуҷӯ дар сарлавҳа
  return "mediatype:movies AND title:(" +
    words.map(word => '"' + word.replace(/"/g, "") + '"').join(" AND ") +
    ")";
}

async function searchArchive(query, page = 1) {
  if (archiveAbort) archiveAbort.abort();
  archiveAbort = new AbortController();

  $("archiveInfo").textContent = "Ҷустуҷӯ идома дорад...";
  $("archiveResults").innerHTML = "";
  $("archivePrev").disabled = true;
  $("archiveNext").disabled = true;

  const params = new URLSearchParams();
  params.set("q", query);
  params.set("fl[]", "identifier");
  params.append("fl[]", "title");
  params.append("fl[]", "year");
  params.append("fl[]", "description");
  params.append("fl[]", "creator");
  params.append("fl[]", "licenseurl");
  params.set("rows", "24");
  params.set("page", String(page));
  params.set("output", "json");
  params.set("sort[]", "downloads desc");

  try {
    const response = await fetch(ARCHIVE_API + "?" + params.toString(), {
      signal: archiveAbort.signal
    });

    if (!response.ok) throw new Error("Ҷавоби Archive.org: " + response.status);

    const data = await response.json();
    const docs = data.response?.docs || [];
    const total = Number(data.response?.numFound || 0);

    if (!docs.length && page === 1 && currentArchiveQuery) {
      // Ҷустуҷӯи эҳтиётӣ, агар синтаксиси сарлавҳа натиҷа надиҳад
      const fallback = "mediatype:movies AND " +
        currentArchiveQuery.split(/\s+/).map(w => "title:" + w).join(" AND ");

      if (query !== fallback) {
        return searchArchive(fallback, page);
      }
    }

    $("archiveInfo").textContent = docs.length
      ? `Ёфт шуд: ${total.toLocaleString("en-US")} натиҷа · Саҳифаи ${page}`
      : "Филм ёфт нашуд. Номи дигарро санҷ.";

    $("archiveResults").innerHTML = docs.map(item => {
      const identifier = escapeHTML(item.identifier || "");
      const title = escapeHTML(item.title || item.identifier || "Филми бе ном");
      const year = escapeHTML(item.year || "Сол номаълум");
      const description = escapeHTML(
        typeof item.description === "string"
          ? item.description
          : Array.isArray(item.description)
            ? item.description.join(" ")
            : ""
      );

      const poster = "https://archive.org/services/img/" + encodeURIComponent(item.identifier || "");

      return `
        <article class="archive-card">
          <img class="poster" loading="lazy" src="${poster}"
               alt="${title}" onerror="this.src='${posterFallback()}'">
          <div class="card-content">
            <h3>${title}</h3>
            <div class="card-meta">${year}</div>
            <p class="card-description">${description || "Тавсиф дастрас нест."}</p>
            <div class="card-actions">
              <button class="play-card" data-archive-files="${identifier}">Дидани файлҳо</button>
              <a class="small-btn" style="text-decoration:none;text-align:center"
                 target="_blank" rel="noopener"
                 href="https://archive.org/details/${encodeURIComponent(item.identifier || "")}">Саҳифа</a>
            </div>
          </div>
        </article>
      `;
    }).join("");

    currentArchivePage = page;
    $("archivePage").textContent = "Саҳифаи " + page;
    $("archivePrev").disabled = page <= 1;
    $("archiveNext").disabled = page * 24 >= total;

  } catch (error) {
    if (error.name === "AbortError") return;
    console.error(error);
    $("archiveInfo").textContent =
      "Хатои пайвастшавӣ ба Internet Archive. Интернетро санҷ ва аз нав кӯшиш кун.";
  }
}

$("archiveSearchForm").addEventListener("submit", event => {
  event.preventDefault();

  if (!isAdmin()) {
    toast("Танҳо админ метавонад ҷустуҷӯ кунад.");
    return;
  }

  currentArchiveQuery = $("archiveQuery").value.trim();
  if (!currentArchiveQuery) return;

  currentArchivePage = 1;
  searchArchive(makeArchiveQuery(currentArchiveQuery), 1);
});

$("archivePrev").addEventListener("click", () => {
  if (currentArchivePage > 1) {
    searchArchive(makeArchiveQuery(currentArchiveQuery), currentArchivePage - 1);
  }
});

$("archiveNext").addEventListener("click", () => {
  searchArchive(makeArchiveQuery(currentArchiveQuery), currentArchivePage + 1);
});

/* ---------- ФАЙЛҲОИ ARCHIVE ---------- */

$("archiveResults").addEventListener("click", event => {
  const button = event.target.closest("[data-archive-files]");
  if (!button) return;

  if (!isAdmin()) {
    toast("Танҳо админ метавонад файл интихоб кунад.");
    return;
  }

  showArchiveFiles(button.dataset.archiveFiles);
});

function licenseIsAllowed(metadata) {
  const values = [];

  if (metadata.metadata) {
    values.push(metadata.metadata.license);
    values.push(metadata.metadata.licenseurl);
    values.push(metadata.metadata.rights);
  }

  const text = values.filter(Boolean).join(" ").toLowerCase();

  return /creativecommons\.org|creative commons|public domain|publicdomain|cc0|united states government work/.test(text);
}

function isVideoFile(file) {
  const ext = getExtension(file.name);
  return ["mp4", "mkv", "avi", "mov", "webm", "ogv", "ogg", "mpeg", "mpg", "m4v"].includes(ext)
    && file.private !== "true";
}

async function showArchiveFiles(identifier) {
  currentArchiveIdentifier = identifier;
  $("filesModalTitle").textContent = identifier;
  $("filesModalInfo").textContent = "Маълумоти файлҳо гирифта мешавад...";
  $("archiveFilesList").innerHTML = "";
  showModal("filesModal");

  try {
    const response = await fetch("https://archive.org/metadata/" + encodeURIComponent(identifier));
    if (!response.ok) throw new Error("Metadata error: " + response.status);

    const metadata = await response.json();
    currentArchiveMetadata = metadata;

    const files = (metadata.files || []).filter(isVideoFile);
    const allowed = licenseIsAllowed(metadata);

    $("filesModalInfo").textContent = allowed
      ? "Нишонаи иҷозатномаи мувофиқ ёфт шуд. Пеш аз истифода шартҳои аслии ҳуқуқро низ санҷ."
      : "Иҷозатномаи равшани Creative Commons ё Public Domain муайян нашуд. Боргирӣ аз дохили барнома ғайрифаъол аст. Саҳифаи аслиро барои ҳуқуқи истифода санҷ.";

    if (!files.length) {
      $("archiveFilesList").innerHTML = `<div class="empty-state">Файли видеоӣ ёфт нашуд.</div>`;
      return;
    }

    $("archiveFilesList").innerHTML = files.map((file, index) => {
      const safeName = escapeHTML(file.name);
      const size = formatBytes(Number(file.size));
      const safeIndex = index;

      return `
        <div class="file-row">
          <div style="flex:1;min-width:180px">
            <b>${safeName}</b>
            <small>${size} · ${escapeHTML(getExtension(file.name).toUpperCase())}</small>
            <div class="progress"><div id="progress-${safeIndex}"></div></div>
            <small id="progressText-${safeIndex}"></small>
          </div>
          <button class="primary-btn" data-download-file="${safeIndex}" ${allowed ? "" : "disabled"}>
            ↓ Боргирӣ
          </button>
        </div>
      `;
    }).join("");

    $("archiveFilesList").dataset.identifier = identifier;
    $("archiveFilesList").dataset.allowed = allowed ? "yes" : "no";
    $("archiveFilesList")._files = files;

  } catch (error) {
    console.error(error);
    $("filesModalInfo").textContent = "Маълумоти файлҳоро гирифтан нашуд. Саҳифаи Archive.org-ро кушо.";
    $("archiveFilesList").innerHTML = `
      <a class="secondary-btn" target="_blank" rel="noopener"
         href="https://archive.org/details/${encodeURIComponent(identifier)}">
         Кушодан дар Archive.org
      </a>`;
  }
}

$("archiveFilesList").addEventListener("click", event => {
  const button = event.target.closest("[data-download-file]");
  if (!button) return;

  if (!isAdmin()) {
    toast("Танҳо админ метавонад боргирӣ кунад.");
    return;
  }

  if ($("archiveFilesList").dataset.allowed !== "yes") {
    toast("Иҷозатномаи мувофиқ муайян нашудааст.");
    return;
  }

  const files = $("archiveFilesList")._files || [];
  const file = files[Number(button.dataset.downloadFile)];
  if (!file) return;

  downloadArchive(currentArchiveIdentifier, file, Number(button.dataset.downloadFile));
});

/* ---------- БОРГИРӢ ВА НИГОҲДОРӢ ---------- */

async function downloadArchive(identifier, file, index) {
  if (!isAdmin()) return;

  const downloadKey = identifier + "/" + file.name;
  if (activeDownloads.has(downloadKey)) return;

  activeDownloads.add(downloadKey);

  const progressBar = $("progress-" + index);
  const progressText = $("progressText-" + index);
  const button = $("archiveFilesList").querySelector(
    `[data-download-file="${index}"]`
  );

  button.disabled = true;
  button.textContent = "Боргирӣ...";

  const controller = new AbortController();

  try {
    const url = "https://archive.org/download/" +
      encodeURIComponent(identifier) + "/" +
      file.name.split("/").map(encodeURIComponent).join("/");

    const response = await fetch(url, { signal: controller.signal });

    if (!response.ok) {
      throw new Error("Сервер файлро надод: " + response.status);
    }

    const total = Number(response.headers.get("content-length") || file.size || 0);
    let blob;

    if (response.body && response.body.getReader) {
      const reader = response.body.getReader();
      const chunks = [];
      let loaded = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        chunks.push(value);
        loaded += value.length;

        if (total > 0) {
          const percent = Math.min(100, Math.round(loaded / total * 100));
          progressBar.style.width = percent + "%";
          progressText.textContent = percent + "% · " + formatBytes(loaded);
        } else {
          progressText.textContent = formatBytes(loaded) + " боргирӣ шуд";
        }
      }

      blob = new Blob(chunks, {
        type: getVideoMime(getExtension(file.name))
      });
    } else {
      blob = await response.blob();
    }

    if (!blob.size) throw new Error("Файли боргирифта холӣ аст.");

    const record = {
      id: "archive_" + identifier + "_" + file.name,
      name: file.name.replace(/\.[^.]+$/, ""),
      fileName: file.name,
      type: blob.type || getVideoMime(getExtension(file.name)),
      extension: getExtension(file.name),
      size: blob.size,
      addedAt: Date.now(),
      blob,
      source: "Internet Archive",
      archiveIdentifier: identifier,
      poster: "https://archive.org/services/img/" + encodeURIComponent(identifier),
      description: "Аз Internet Archive илова шудааст"
    };

    await saveMovie(record);

    if (progressBar) progressBar.style.width = "100%";
    if (progressText) progressText.textContent = "Боргирӣ анҷом ёфт";
    button.textContent = "✓ Илова шуд";

    await renderLibrary();
    toast("Филм ба KINO TAJ PRO илова ва нигоҳ дошта шуд.");

  } catch (error) {
    console.error(error);

    progressText.textContent = "Боргирӣ нашуд. Эҳтимол сервер CORS-ро манъ кардааст.";
    button.disabled = false;
    button.textContent = "Боз кӯшиш кун";

    toast("Боргирӣ иҷро нашуд. Саҳифаи аслии Archive.org-ро кушо.");
  } finally {
    activeDownloads.delete(downloadKey);
  }
}

/* ---------- НУСХАИ ЭҲТИЁТӢ ---------- */

$("backupBtn").addEventListener("click", async () => {
  if (!isAdmin()) return;

  try {
    const movies = await getMovies();

    // Blob-ҳои калонро ба JSON дохил кардан мумкин аст,
    // аммо ин метавонад файли нусхаро хеле калон кунад.
    const backup = [];

    for (const movie of movies) {
      const copy = { ...movie };

      if (movie.blob) {
        copy.blobData = await blobToBase64(movie.blob);
        delete copy.blob;
      }

      backup.push(copy);
    }

    const data = {
      app: "KINO TAJ PRO",
      version: 1,
      createdAt: new Date().toISOString(),
      movies: backup,
      favorites: getFavorites(),
      history: getHistory()
    };

    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    downloadBlob(blob, "kino-taj-backup.json");
    toast("Нусхаи эҳтиётӣ сохта шуд.");
  } catch (error) {
    console.error(error);
    toast("Нусха сохта нашуд. Эҳтимол файлҳо хеле калонанд.");
  }
});

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(dataURL, type) {
  const parts = dataURL.split(",");
  const mime = type || parts[0].match(/:(.*?);/)?.[1] || "application/octet-stream";
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

$("importBackupBtn").addEventListener("click", () => {
  if (!isAdmin()) return;
  $("backupInput").click();
});

$("backupInput").addEventListener("change", async event => {
  if (!isAdmin()) return;

  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;

  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.movies)) throw new Error("Нусха нодуруст аст.");

    for (const movie of data.movies) {
      if (movie.blobData) {
        movie.blob = base64ToBlob(movie.blobData, movie.type);
        delete movie.blobData;
      }

      if (movie.id && movie.blob) {
        await saveMovie(movie);
      }
    }

    if (Array.isArray(data.favorites)) saveFavorites(data.favorites);
    if (Array.isArray(data.history)) {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(data.history));
    }

    await renderLibrary();
    toast("Нусхаи эҳтиётӣ барқарор карда шуд.");
  } catch (error) {
    console.error(error);
    toast("Файли нусха нодуруст ё вайрон аст.");
  }
});

/* ---------- ОҒОЗ ---------- */

async function startApp() {
  try {
    await openDatabase();
    await renderLibrary();
    updateAdminUI();
    showHome();
  } catch (error) {
    console.error(error);
    toast("Базаи маълумот кушода нашуд. Браузерро навсозӣ кун.");
  }
}

startApp();