(function polyfill() {
  const relList = document.createElement("link").relList;
  if (relList && relList.supports && relList.supports("modulepreload")) {
    return;
  }
  for (const link of document.querySelectorAll('link[rel="modulepreload"]')) {
    processPreload(link);
  }
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type !== "childList") {
        continue;
      }
      for (const node of mutation.addedNodes) {
        if (node.tagName === "LINK" && node.rel === "modulepreload")
          processPreload(node);
      }
    }
  }).observe(document, { childList: true, subtree: true });
  function getFetchOpts(link) {
    const fetchOpts = {};
    if (link.integrity) fetchOpts.integrity = link.integrity;
    if (link.referrerPolicy) fetchOpts.referrerPolicy = link.referrerPolicy;
    if (link.crossOrigin === "use-credentials")
      fetchOpts.credentials = "include";
    else if (link.crossOrigin === "anonymous") fetchOpts.credentials = "omit";
    else fetchOpts.credentials = "same-origin";
    return fetchOpts;
  }
  function processPreload(link) {
    if (link.ep)
      return;
    link.ep = true;
    const fetchOpts = getFetchOpts(link);
    fetch(link.href, fetchOpts);
  }
})();
let currentHafeziPage = 1;
let hafeziViewMode = "text";
const state = {
  currentSection: "dashboard",
  viewContext: { type: null, id: null },
  // 'surah', 'juz', 'page'
  quranData: null,
  hadithData: null,
  duaData: null,
  prayerData: null,
  settings: {
    theme: localStorage.getItem("theme") || "light",
    fontSize: parseInt(localStorage.getItem("fontSize")) || 28,
    fontStyle: localStorage.getItem("fontStyle") || "Amiri",
    language: localStorage.getItem("language") || "English",
    wordByWord: localStorage.getItem("wordByWord") === "true",
    hafeziMode: localStorage.getItem("hafeziMode") === "true",
    reciter: localStorage.getItem("reciter") || "ar.alafasy",
    prayerAlerts: JSON.parse(localStorage.getItem("prayerAlerts")) || {
      enabled: false,
      sound: "beep",
      delay: 0
    }
  },
  favorites: JSON.parse(localStorage.getItem("favorites")) || { ayahs: [], hadiths: [], duas: [] },
  lastRead: JSON.parse(localStorage.getItem("lastRead")) || { surahId: 1, surahName: "Al-Fatiha", ayahId: 1 },
  audio: {
    isPlaying: false,
    currentAyah: null,
    repeat: false
  }
};
const elements = {
  navItems: document.querySelectorAll(".nav-item"),
  sections: document.querySelectorAll(".content-section"),
  sidebar: document.getElementById("sidebar"),
  sidebarOverlay: document.getElementById("sidebar-overlay"),
  contentViewport: document.getElementById("content-viewport"),
  loadingOverlay: document.getElementById("loading-overlay"),
  themeToggle: document.getElementById("theme-toggle"),
  themeIcon: document.getElementById("theme-icon"),
  fontSizeSlider: document.getElementById("font-size-slider"),
  fontSizeVal: document.getElementById("font-size-val"),
  globalSearch: document.getElementById("global-search"),
  hadithSearch: document.getElementById("hadith-section-search"),
  duaSearch: document.getElementById("dua-section-search"),
  audioPlayer: document.getElementById("global-audio-player"),
  mainAudio: document.getElementById("main-audio-element"),
  playPauseBtn: document.getElementById("audio-play-pause"),
  audioTitle: document.getElementById("audio-title"),
  audioProgress: document.getElementById("audio-progress"),
  jumpToLastBtn: document.getElementById("jump-to-last"),
  prayerAlertToggle: document.getElementById("settings-prayer-alerts"),
  alertSoundSelect: document.getElementById("alert-sound-select"),
  alertDelayInput: document.getElementById("alert-delay-input")
};
const ALERT_SOUNDS = {
  beep: "https://www.soundjay.com/buttons/beep-01a.mp3",
  chime: "https://www.soundjay.com/misc/sounds/bell-ringing-01.mp3",
  "adhan-short": "https://download.quranicaudio.com/adhan/makkah/adhan_makkah_5.mp3"
};
let lastAlertedTime = null;
window.onerror = function(message, source, lineno, colno, error) {
  console.error("Global Error:", message, "at", source, lineno, colno);
  if (typeof showToast === "function") {
    showToast("An unexpected error occurred. Please refresh.");
  }
  return false;
};
async function init() {
  console.log("Initializing Al-Furqan...");
  applyTheme();
  applySettings();
  setupEventListeners();
  migrateFavorites();
  if (elements.loadingOverlay) {
    elements.loadingOverlay.classList.remove("hidden");
    elements.loadingOverlay.style.opacity = "1";
  }
  try {
    const getPosition = () => {
      return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
          reject("Geolocation not supported");
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 8e3,
          enableHighAccuracy: false
        });
      });
    };
    try {
      console.log("Attempting geolocation...");
      const pos = await getPosition();
      await fetchPrayerTimes(pos.coords.latitude, pos.coords.longitude);
      updateLocationStatus("Auto-detected", "emerald");
    } catch (err) {
      console.warn("Geolocation failed:", err);
      console.log("Trying IP fallback...");
      try {
        let ipRes = await fetch("https://ipwho.is/");
        let ipData = await ipRes.json();
        if (!ipData.success) {
          console.log("ipwho.is failed, trying secondary fallback...");
          ipRes = await fetch("https://geolocation-db.com/json/");
          ipData = await ipRes.json();
        }
        if (ipData.latitude || ipData.lat) {
          const lat = ipData.latitude || ipData.lat;
          const lon = ipData.longitude || ipData.lng;
          await fetchPrayerTimes(lat, lon);
          updateLocationStatus(`IP-based: ${ipData.city || "Detected"}`, "blue");
        } else {
          throw new Error("IP location failed");
        }
      } catch (ipErr) {
        console.warn("All location methods failed, using default (Dhaka).");
        await fetchPrayerTimes();
        updateLocationStatus("Default: Dhaka", "amber");
      }
    }
    await loadData();
    renderDashboard();
    renderSurahList();
    renderHadiths();
    renderDuas();
    renderPrayerTimes();
    renderReadingProgress();
    renderHijriDate();
    startClock();
    console.log("Initialization complete.");
    setInterval(checkPrayerAlerts, 3e4);
  } catch (error) {
    console.error("Initialization error:", error);
    showToast("Failed to load some data. Please check your connection.");
  } finally {
    setTimeout(() => {
      if (elements.loadingOverlay) {
        elements.loadingOverlay.style.opacity = "0";
        setTimeout(() => elements.loadingOverlay.classList.add("hidden"), 500);
      }
    }, 500);
  }
}
function migrateFavorites() {
  let migrated = false;
  ["ayahs", "hadiths", "duas"].forEach((type) => {
    if (state.favorites[type].length > 0 && typeof state.favorites[type][0] === "string") {
      state.favorites[type] = [];
      migrated = true;
    }
  });
  if (migrated) {
    localStorage.setItem("favorites", JSON.stringify(state.favorites));
  }
}
async function loadData() {
  try {
    try {
      const surahListRes = await fetch("https://api.alquran.cloud/v1/surah");
      const surahListData = await surahListRes.json();
      state.quranData = { surahs: surahListData.data };
    } catch (e) {
      console.warn("Surah API failed, using local fallback");
      const surahListRes = await fetch("/data/quran.json");
      const surahListData = await surahListRes.json();
      state.quranData = { surahs: surahListData.data };
    }
    if (!state.prayerData) {
      await fetchPrayerTimes();
    }
    const [duaRes, hadithRes] = await Promise.all([
      fetch("/data/dua.json").then((res) => res.json()),
      fetch("/data/hadith.json").then((res) => res.json())
    ]);
    state.duaData = duaRes;
    state.hadithData = hadithRes;
  } catch (error) {
    console.error("Error loading data:", error);
  }
}
async function fetchPrayerTimes(latitude = 23.8103, longitude = 90.4125) {
  var _a;
  try {
    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);
    if (isNaN(lat) || isNaN(lon)) {
      console.warn("Invalid coordinates provided, using default (Dhaka).");
      return fetchPrayerTimes(23.8103, 90.4125);
    }
    const [prayerRes, qiblaRes] = await Promise.all([
      fetch(`https://api.aladhan.com/v1/timings?latitude=${lat}&longitude=${lon}&method=2`),
      fetch(`https://api.aladhan.com/v1/qibla/${lat}/${lon}`)
    ]);
    const prayerData = await prayerRes.json();
    const qiblaData = await qiblaRes.json();
    if (prayerData.code === 200 && prayerData.data) {
      const timings = prayerData.data.timings;
      state.prayerData = {
        location: prayerData.data.meta.timezone || "Unknown",
        times: {
          Fajr: timings.Fajr,
          Sunrise: timings.Sunrise,
          Dhuhr: timings.Dhuhr,
          Asr: timings.Asr,
          Maghrib: timings.Maghrib,
          Isha: timings.Isha
        },
        qibla_angle: ((_a = qiblaData.data) == null ? void 0 : _a.direction) || 262
      };
      renderPrayerTimes();
      renderDashboard();
      updateQiblaCompass();
    } else {
      if (prayerData.data && typeof prayerData.data === "string" && prayerData.data.includes("invalid")) {
        console.warn("API reported invalid coordinates, falling back to default.");
        return fetchPrayerTimes(23.8103, 90.4125);
      }
      throw new Error(prayerData.data || "Failed to fetch timings");
    }
  } catch (error) {
    console.error("Error fetching prayer times:", error);
  }
}
function navigateTo(sectionId) {
  var _a;
  state.currentSection = sectionId;
  elements.sections.forEach((section) => {
    section.classList.toggle("hidden", section.id !== `section-${sectionId}`);
  });
  elements.navItems.forEach((item) => {
    item.classList.toggle("active", item.dataset.section === sectionId);
  });
  if (elements.globalSearch) elements.globalSearch.value = "";
  if (elements.hadithSearch) elements.hadithSearch.value = "";
  if (elements.duaSearch) elements.duaSearch.value = "";
  if (sectionId === "favorites") {
    renderFavorites();
  }
  if (sectionId === "dashboard") {
    renderDashboard();
  }
  if (sectionId === "hafezi") {
    renderHafeziPage(currentHafeziPage);
  }
  (_a = elements.contentViewport) == null ? void 0 : _a.scrollTo({ top: 0, behavior: "smooth" });
}
function setupEventListeners() {
  var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _A, _B, _C, _D, _E, _F, _G, _H, _I;
  document.querySelectorAll("[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => {
      var _a2, _b2;
      navigateTo(btn.dataset.section);
      (_a2 = elements.sidebar) == null ? void 0 : _a2.classList.remove("open");
      (_b2 = elements.sidebarOverlay) == null ? void 0 : _b2.classList.add("hidden");
    });
  });
  (_a = document.getElementById("nav-hafezi-quran")) == null ? void 0 : _a.addEventListener("click", (e) => {
    var _a2, _b2;
    e.preventDefault();
    navigateTo("hafezi");
    renderHafeziPage(currentHafeziPage);
    (_a2 = elements.sidebar) == null ? void 0 : _a2.classList.remove("open");
    (_b2 = elements.sidebarOverlay) == null ? void 0 : _b2.classList.add("hidden");
  });
  (_b = document.getElementById("hafezi-view-text")) == null ? void 0 : _b.addEventListener("click", () => {
    hafeziViewMode = "text";
    updateHafeziButtons();
    renderHafeziPage(currentHafeziPage);
  });
  (_c = document.getElementById("hafezi-view-image")) == null ? void 0 : _c.addEventListener("click", () => {
    hafeziViewMode = "image";
    updateHafeziButtons();
    renderHafeziPage(currentHafeziPage);
  });
  (_d = document.getElementById("hafezi-prev")) == null ? void 0 : _d.addEventListener("click", () => {
    if (currentHafeziPage > 1) {
      currentHafeziPage--;
      renderHafeziPage(currentHafeziPage);
    }
  });
  (_e = document.getElementById("hafezi-next")) == null ? void 0 : _e.addEventListener("click", () => {
    if (currentHafeziPage < 604) {
      currentHafeziPage++;
      renderHafeziPage(currentHafeziPage);
    }
  });
  (_f = document.getElementById("hafezi-go-btn")) == null ? void 0 : _f.addEventListener("click", () => {
    const inputEl = document.getElementById("hafezi-page-input");
    const page = inputEl ? parseInt(inputEl.value) : 0;
    if (page >= 1 && page <= 604) {
      currentHafeziPage = page;
      renderHafeziPage(currentHafeziPage);
    }
  });
  const mobileMenuBtn = document.getElementById("mobile-menu-btn");
  mobileMenuBtn == null ? void 0 : mobileMenuBtn.addEventListener("click", () => {
    var _a2, _b2;
    (_a2 = elements.sidebar) == null ? void 0 : _a2.classList.add("open");
    (_b2 = elements.sidebarOverlay) == null ? void 0 : _b2.classList.remove("hidden");
  });
  (_g = elements.sidebarOverlay) == null ? void 0 : _g.addEventListener("click", () => {
    var _a2, _b2;
    (_a2 = elements.sidebar) == null ? void 0 : _a2.classList.remove("open");
    (_b2 = elements.sidebarOverlay) == null ? void 0 : _b2.classList.add("hidden");
  });
  (_h = elements.themeToggle) == null ? void 0 : _h.addEventListener("click", toggleTheme);
  (_i = document.getElementById("settings-dark-mode")) == null ? void 0 : _i.addEventListener("click", toggleTheme);
  (_j = elements.fontSizeSlider) == null ? void 0 : _j.addEventListener("input", (e) => {
    state.settings.fontSize = e.target.value;
    if (elements.fontSizeVal) elements.fontSizeVal.textContent = `${e.target.value}px`;
    localStorage.setItem("fontSize", e.target.value);
    applySettings();
  });
  document.querySelectorAll(".font-choice").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".font-choice").forEach((b) => b.classList.remove("active", "border-emerald-600", "bg-emerald-50", "text-emerald-900"));
      btn.classList.add("active", "border-emerald-600", "bg-emerald-50", "text-emerald-900");
      state.settings.fontStyle = btn.textContent;
      localStorage.setItem("fontStyle", state.settings.fontStyle);
      applySettings();
    });
  });
  document.querySelectorAll(".lang-choice").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".lang-choice").forEach((b) => b.classList.remove("active", "bg-emerald-600", "text-white"));
      btn.classList.add("active", "bg-emerald-600", "text-white");
      state.settings.language = btn.textContent;
      localStorage.setItem("language", state.settings.language);
      if (state.currentSection === "surah-detail") openSurah(state.lastRead.surahId);
    });
  });
  (_k = elements.globalSearch) == null ? void 0 : _k.addEventListener("input", (e) => handleSearch(e.target.value));
  (_l = elements.hadithSearch) == null ? void 0 : _l.addEventListener("input", (e) => handleSearch(e.target.value));
  (_m = elements.duaSearch) == null ? void 0 : _m.addEventListener("input", (e) => handleSearch(e.target.value));
  (_n = elements.playPauseBtn) == null ? void 0 : _n.addEventListener("click", toggleAudio);
  (_o = elements.mainAudio) == null ? void 0 : _o.addEventListener("timeupdate", updateAudioProgress);
  (_p = elements.mainAudio) == null ? void 0 : _p.addEventListener("ended", handleAudioEnded);
  (_q = document.getElementById("audio-close")) == null ? void 0 : _q.addEventListener("click", () => {
    var _a2, _b2;
    (_a2 = elements.audioPlayer) == null ? void 0 : _a2.classList.add("hidden");
    state.audio.isPlaying = false;
    (_b2 = elements.mainAudio) == null ? void 0 : _b2.pause();
  });
  (_r = document.getElementById("back-to-surahs")) == null ? void 0 : _r.addEventListener("click", () => navigateTo("quran"));
  (_s = document.getElementById("play-full-surah")) == null ? void 0 : _s.addEventListener("click", () => {
    const firstAyah = document.querySelector(".ayah-card, .hafezi-ayah");
    if (firstAyah) {
      if (firstAyah.classList.contains("hafezi-ayah")) {
        firstAyah.click();
      } else {
        const playBtn = firstAyah.querySelector('button[onclick*="playAyah"]');
        if (playBtn) playBtn.click();
        else {
          const ayahId = parseInt(firstAyah.dataset.ayahId);
          playAyah(state.lastRead.surahId, ayahId);
        }
      }
    }
  });
  (_t = document.getElementById("jump-to-ayah-btn")) == null ? void 0 : _t.addEventListener("click", () => {
    const ayahId = parseInt(document.getElementById("jump-to-ayah-input").value);
    if (ayahId) {
      const ayahEl = document.querySelector(`.ayah-card[data-ayah-id="${ayahId}"]`);
      if (ayahEl) {
        ayahEl.scrollIntoView({ behavior: "smooth", block: "center" });
        ayahEl.classList.add("ring-2", "ring-emerald-500");
        setTimeout(() => ayahEl.classList.remove("ring-2", "ring-emerald-500"), 2e3);
      } else {
        showToast("Ayah not found in this Surah.");
      }
    }
  });
  (_u = elements.jumpToLastBtn) == null ? void 0 : _u.addEventListener("click", () => openSurah(state.lastRead.surahId));
  const hafeziToggle = document.getElementById("quran-hafezi-toggle");
  hafeziToggle == null ? void 0 : hafeziToggle.addEventListener("click", () => {
    state.settings.hafeziMode = !state.settings.hafeziMode;
    localStorage.setItem("hafeziMode", state.settings.hafeziMode);
    applySettings();
    showToast(`Hafezi Mode ${state.settings.hafeziMode ? "Enabled" : "Disabled"}`);
    if (state.viewContext.type === "surah") openSurah(state.viewContext.id);
    else if (state.viewContext.type === "juz") openJuz(state.viewContext.id);
    else if (state.viewContext.type === "page") openPage(state.viewContext.id);
  });
  document.querySelectorAll(".hadith-cat").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".hadith-cat").forEach((b) => b.classList.remove("active", "bg-emerald-600", "text-white"));
      btn.classList.add("active", "bg-emerald-600", "text-white");
      const category = btn.textContent;
      renderHadiths(category === "All" ? null : category);
    });
  });
  document.querySelectorAll(".fav-tab").forEach((tab) => {
    tab.addEventListener("click", (e) => {
      document.querySelectorAll(".fav-tab").forEach((t) => t.classList.remove("active", "border-emerald-600", "text-emerald-700"));
      tab.classList.add("active", "border-emerald-600", "text-emerald-700");
      renderFavorites(tab.textContent.toLowerCase());
    });
  });
  let tasbeehCount = 0;
  const tasbeehDisplay = document.getElementById("tasbeeh-display");
  (_v = document.getElementById("tasbeeh-increment")) == null ? void 0 : _v.addEventListener("click", () => {
    tasbeehCount++;
    if (tasbeehDisplay) tasbeehDisplay.textContent = tasbeehCount.toString().padStart(2, "0");
    if (navigator.vibrate) navigator.vibrate(50);
  });
  (_w = document.getElementById("tasbeeh-reset")) == null ? void 0 : _w.addEventListener("click", () => {
    tasbeehCount = 0;
    if (tasbeehDisplay) tasbeehDisplay.textContent = "00";
  });
  (_x = document.getElementById("settings-word-by-word")) == null ? void 0 : _x.addEventListener("click", () => {
    state.settings.wordByWord = !state.settings.wordByWord;
    localStorage.setItem("wordByWord", state.settings.wordByWord);
    applySettings();
    if (state.currentSection === "surah-detail") {
      if (state.viewContext.type === "surah") openSurah(state.viewContext.id);
      else if (state.viewContext.type === "juz") openJuz(state.viewContext.id);
    }
  });
  (_y = document.getElementById("settings-hafezi-mode")) == null ? void 0 : _y.addEventListener("click", () => {
    state.settings.hafeziMode = !state.settings.hafeziMode;
    localStorage.setItem("hafeziMode", state.settings.hafeziMode);
    applySettings();
    if (state.currentSection === "surah-detail") {
      if (state.viewContext.type === "surah") openSurah(state.viewContext.id);
      else if (state.viewContext.type === "juz") openJuz(state.viewContext.id);
      else if (state.viewContext.type === "page") openPage(state.viewContext.id);
    }
  });
  const reciterSelect = document.getElementById("reciter-select");
  if (reciterSelect) {
    reciterSelect.value = state.settings.reciter;
    reciterSelect.addEventListener("change", (e) => {
      state.settings.reciter = e.target.value;
      localStorage.setItem("reciter", e.target.value);
    });
  }
  (_z = document.getElementById("calculate-zakat-btn")) == null ? void 0 : _z.addEventListener("click", () => {
    const cash = parseFloat(document.getElementById("zakat-cash").value) || 0;
    const gold = parseFloat(document.getElementById("zakat-gold").value) || 0;
    const invest = parseFloat(document.getElementById("zakat-invest").value) || 0;
    const total = cash + gold + invest;
    const zakat = total * 0.025;
    document.getElementById("zakat-result").textContent = zakat.toLocaleString(void 0, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  });
  (_A = document.getElementById("view-surah-list")) == null ? void 0 : _A.addEventListener("click", () => {
    document.getElementById("view-surah-list").classList.add("bg-emerald-600", "text-white");
    document.getElementById("view-surah-list").classList.remove("text-stone-500");
    document.getElementById("view-juz-list").classList.remove("bg-emerald-600", "text-white");
    document.getElementById("view-juz-list").classList.add("text-stone-500");
    document.getElementById("view-page-list").classList.remove("bg-emerald-600", "text-white");
    document.getElementById("view-page-list").classList.add("text-stone-500");
    document.getElementById("surah-list-container").classList.remove("hidden");
    document.getElementById("juz-list-container").classList.add("hidden");
    document.getElementById("page-list-container").classList.add("hidden");
    renderSurahList();
  });
  (_B = document.getElementById("view-juz-list")) == null ? void 0 : _B.addEventListener("click", () => {
    document.getElementById("view-juz-list").classList.add("bg-emerald-600", "text-white");
    document.getElementById("view-juz-list").classList.remove("text-stone-500");
    document.getElementById("view-surah-list").classList.remove("bg-emerald-600", "text-white");
    document.getElementById("view-surah-list").classList.add("text-stone-500");
    document.getElementById("view-page-list").classList.remove("bg-emerald-600", "text-white");
    document.getElementById("view-page-list").classList.add("text-stone-500");
    document.getElementById("surah-list-container").classList.add("hidden");
    document.getElementById("juz-list-container").classList.remove("hidden");
    document.getElementById("page-list-container").classList.add("hidden");
    renderJuzList();
  });
  (_C = document.getElementById("view-page-list")) == null ? void 0 : _C.addEventListener("click", () => {
    document.getElementById("view-page-list").classList.add("bg-emerald-600", "text-white");
    document.getElementById("view-page-list").classList.remove("text-stone-500");
    document.getElementById("view-surah-list").classList.remove("bg-emerald-600", "text-white");
    document.getElementById("view-surah-list").classList.add("text-stone-500");
    document.getElementById("view-juz-list").classList.remove("bg-emerald-600", "text-white");
    document.getElementById("view-juz-list").classList.add("text-stone-500");
    document.getElementById("surah-list-container").classList.add("hidden");
    document.getElementById("juz-list-container").classList.add("hidden");
    document.getElementById("page-list-container").classList.remove("hidden");
    renderPageList();
  });
  const repeatBtn = document.getElementById("audio-repeat");
  repeatBtn == null ? void 0 : repeatBtn.addEventListener("click", () => {
    state.audio.repeat = !state.audio.repeat;
    repeatBtn.classList.toggle("text-emerald-600", state.audio.repeat);
    repeatBtn.classList.toggle("text-stone-400", !state.audio.repeat);
  });
  (_D = document.getElementById("audio-next")) == null ? void 0 : _D.addEventListener("click", () => {
    if (state.audio.currentAyah) {
      const { surahId, ayahId } = state.audio.currentAyah;
      const surahInfo = state.quranData.surahs.find((s) => s.number === surahId);
      if (surahInfo && ayahId < surahInfo.numberOfAyahs) {
        playAyah(surahId, ayahId + 1);
      }
    }
  });
  (_E = document.getElementById("audio-prev")) == null ? void 0 : _E.addEventListener("click", () => {
    if (state.audio.currentAyah) {
      const { surahId, ayahId } = state.audio.currentAyah;
      if (ayahId > 1) {
        playAyah(surahId, ayahId - 1);
      }
    }
  });
  (_F = document.getElementById("set-location-btn")) == null ? void 0 : _F.addEventListener("click", async () => {
    const cityInput = document.getElementById("manual-location-input");
    const city = cityInput.value.trim();
    if (city) {
      try {
        const res = await fetch(`https://api.aladhan.com/v1/timingsByCity?city=${city}&country=&method=2`);
        const data = await res.json();
        if (data.code === 200) {
          const timings = data.data.timings;
          state.prayerData = {
            location: city,
            times: {
              Fajr: timings.Fajr,
              Sunrise: timings.Sunrise,
              Dhuhr: timings.Dhuhr,
              Asr: timings.Asr,
              Maghrib: timings.Maghrib,
              Isha: timings.Isha
            },
            qibla_angle: 262
            // Default for simplicity
          };
          renderPrayerTimes();
          renderDashboard();
          cityInput.value = "";
          showToast(`Location set to ${city}`);
        } else {
          showToast("City not found. Please try another name.");
        }
      } catch (err) {
        showToast("Error setting location. Please check your connection.");
      }
    }
  });
  (_G = elements.prayerAlertToggle) == null ? void 0 : _G.addEventListener("click", () => {
    state.settings.prayerAlerts.enabled = !state.settings.prayerAlerts.enabled;
    localStorage.setItem("prayerAlerts", JSON.stringify(state.settings.prayerAlerts));
    applySettings();
    if (state.settings.prayerAlerts.enabled) {
      if (Notification.permission === "default") {
        Notification.requestPermission();
      }
      showToast("Prayer alerts enabled!");
    }
  });
  (_H = elements.alertSoundSelect) == null ? void 0 : _H.addEventListener("change", (e) => {
    state.settings.prayerAlerts.sound = e.target.value;
    localStorage.setItem("prayerAlerts", JSON.stringify(state.settings.prayerAlerts));
    playAlertSound(e.target.value);
  });
  (_I = elements.alertDelayInput) == null ? void 0 : _I.addEventListener("change", (e) => {
    state.settings.prayerAlerts.delay = parseInt(e.target.value) || 0;
    localStorage.setItem("prayerAlerts", JSON.stringify(state.settings.prayerAlerts));
  });
}
function updateLocationStatus(text, color) {
  const statusEl = document.getElementById("location-status");
  if (statusEl) {
    statusEl.textContent = text;
    statusEl.className = `text-[10px] font-bold px-2 py-0.5 rounded-full bg-${color}-50 text-${color}-600 border border-${color}-100`;
  }
}
function renderDashboard() {
  if (!state.prayerData) return;
  const miniPrayer = document.getElementById("mini-prayer-times");
  miniPrayer.innerHTML = "";
  const times = state.prayerData.times;
  const now = /* @__PURE__ */ new Date();
  const currentTime = now.getHours() * 60 + now.getMinutes();
  let nextPrayerName = "Fajr";
  let minDiff = Infinity;
  Object.entries(times).forEach(([name, time]) => {
    const [hours, minutes] = time.split(":").map(Number);
    const prayerTime = hours * 60 + minutes;
    let diff = prayerTime - currentTime;
    if (diff > 0 && diff < minDiff) {
      minDiff = diff;
      nextPrayerName = name;
    }
  });
  Object.entries(times).forEach(([name, time]) => {
    const isNext = name === nextPrayerName;
    const div = document.createElement("div");
    div.className = `flex justify-between items-center p-2 rounded-xl ${isNext ? "bg-emerald-50 border border-emerald-100" : ""}`;
    div.innerHTML = `
      <span class="text-sm font-medium ${isNext ? "text-emerald-900" : "text-stone-600"}">${name}</span>
      <span class="text-sm font-bold ${isNext ? "text-emerald-700" : "text-stone-800"}">${format12h(time)}</span>
    `;
    miniPrayer.appendChild(div);
  });
  if (elements.jumpToLastBtn) elements.jumpToLastBtn.textContent = state.lastRead.surahName;
  if (elements.prayerAlertToggle) {
    const dot = elements.prayerAlertToggle.querySelector(".dot");
    elements.prayerAlertToggle.classList.toggle("bg-emerald-600", state.settings.prayerAlerts.enabled);
    elements.prayerAlertToggle.classList.toggle("bg-stone-200", !state.settings.prayerAlerts.enabled);
    if (dot) dot.style.left = state.settings.prayerAlerts.enabled ? "26px" : "4px";
  }
  if (elements.alertSoundSelect) elements.alertSoundSelect.value = state.settings.prayerAlerts.sound;
  if (elements.alertDelayInput) elements.alertDelayInput.value = state.settings.prayerAlerts.delay;
  renderDailyAyah();
  renderDailyHadith();
}
function updateQiblaCompass() {
  const compass = document.getElementById("qibla-compass");
  if (compass && state.prayerData) {
    compass.style.transform = `rotate(${state.prayerData.qibla_angle}deg)`;
  }
}
async function renderHijriDate() {
  const hijriEl = document.getElementById("hijri-date");
  if (!hijriEl) return;
  try {
    const res = await fetch("https://api.aladhan.com/v1/gToH");
    const data = await res.json();
    if (data.code === 200) {
      const h = data.data.hijri;
      hijriEl.textContent = `${h.day} ${h.month.en} ${h.year} AH`;
    }
  } catch (e) {
    hijriEl.textContent = "Islamic Date Unavailable";
  }
}
function renderJuzList() {
  const container = document.getElementById("juz-list-container");
  if (!container) return;
  container.innerHTML = "";
  for (let i = 1; i <= 30; i++) {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-3xl border border-stone-100 ring-1 ring-stone-200/50 hover:ring-emerald-500 hover:shadow-2xl hover:-translate-y-1 transition-all cursor-pointer group relative overflow-hidden";
    card.innerHTML = `
      <div class="absolute -right-4 -top-4 w-20 h-20 bg-emerald-50 rounded-full opacity-0 group-hover:opacity-100 transition-all group-hover:scale-150"></div>
      <div class="relative z-10">
        <div class="w-14 h-14 bg-stone-50 rounded-2xl flex items-center justify-center text-stone-400 font-bold mx-auto mb-4 group-hover:bg-emerald-600 group-hover:text-white transition-all transform group-hover:rotate-12">
          ${i}
        </div>
        <h4 class="font-bold text-stone-800 text-lg">Para ${i}</h4>
        <div class="h-1 w-8 bg-stone-100 mx-auto mt-2 rounded-full group-hover:w-12 group-hover:bg-emerald-500 transition-all"></div>
      </div>
    `;
    card.onclick = () => openJuz(i);
    container.appendChild(card);
  }
}
function renderPageList() {
  const container = document.getElementById("page-list-container");
  if (!container) return;
  container.innerHTML = "";
  for (let i = 1; i <= 604; i++) {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-2xl border border-stone-100 ring-1 ring-stone-200/50 hover:ring-emerald-500 hover:shadow-2xl hover:-translate-y-1 transition-all cursor-pointer text-center group relative overflow-hidden";
    card.innerHTML = `
      <div class="absolute inset-0 bg-gradient-to-br from-emerald-50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
      <div class="relative z-10">
        <div class="text-2xl font-black text-stone-200 group-hover:text-emerald-600 transition-colors mb-1">
          ${i}
        </div>
        <div class="text-[9px] text-stone-400 uppercase tracking-[0.2em] font-bold">Page</div>
      </div>
    `;
    card.onclick = () => openPage(i);
    container.appendChild(card);
  }
}
window.openPage = async function openPage2(pageNumber) {
  state.viewContext = { type: "page", id: pageNumber };
  const container = document.getElementById("ayahs-container");
  if (!container) return;
  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400">Loading Page Ayahs...</p></div>';
  navigateTo("surah-detail");
  const nameEl = document.getElementById("detail-surah-name");
  if (nameEl) nameEl.textContent = `Page ${pageNumber}`;
  const infoEl = document.getElementById("detail-surah-info");
  if (infoEl) infoEl.textContent = "Hafezi Style Reading";
  try {
    const edition = state.settings.hafeziMode ? "ar.indopak" : "quran-uthmani";
    const res = await fetch(`https://api.alquran.cloud/v1/page/${pageNumber}/${edition}`);
    const data = await res.json();
    const ayahs = data.data.ayahs;
    container.innerHTML = "";
    const pageDiv = document.createElement("div");
    pageDiv.className = "quran-page p-6 sm:p-12 md:p-16 rounded-3xl space-y-10 max-w-4xl mx-auto relative overflow-hidden";
    const border = document.createElement("div");
    border.className = "quran-page-border";
    pageDiv.appendChild(border);
    const innerBorder = document.createElement("div");
    innerBorder.className = "quran-page-inner-border";
    pageDiv.appendChild(innerBorder);
    let pageContent = "";
    ayahs.forEach((ayah) => {
      pageContent += `
        <span class="hafezi-ayah inline text-right leading-[3.5] text-stone-800 font-indopak cursor-pointer hover:text-emerald-600 transition-colors" 
              data-surah-id="${ayah.surah.number}"
              data-ayah-id="${ayah.numberInSurah}"
              style="font-size: ${state.settings.fontSize}px"
              onclick="playAyah(${ayah.surah.number}, ${ayah.numberInSurah})">
          ${ayah.text} <span class="text-emerald-700 font-bold mx-1 text-2xl">﴿${ayah.numberInSurah}﴾</span>
        </span>
      `;
    });
    pageDiv.innerHTML += `
      <div class="flex justify-between items-center mb-8 border-b border-stone-100 pb-6 relative z-10">
        <div class="text-right">
          <div class="text-3xl font-arabic text-emerald-800 mb-1">${ayahs[0].surah.name}</div>
          <p class="text-[10px] text-stone-400 uppercase tracking-widest">${ayahs[0].surah.englishName}</p>
        </div>
        <button class="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center hover:bg-emerald-100 transition-colors" onclick="playAyah(${ayahs[0].surah.number}, ${ayahs[0].numberInSurah})">
          ▶
        </button>
        <div class="text-left">
          <div class="text-lg font-bold text-stone-400">PAGE ${pageNumber}</div>
        </div>
      </div>
      <div class="text-right relative z-10" dir="rtl">
        ${pageContent}
      </div>
      <div class="text-center mt-12 pt-6 border-t border-stone-50 text-[10px] text-stone-300 font-bold relative z-10 tracking-[0.2em]">
        AL-FURQAN HAFEZI EDITION
      </div>
    `;
    container.appendChild(pageDiv);
    const pagination = document.createElement("div");
    pagination.className = "flex justify-between items-center mt-8 max-w-4xl mx-auto gap-4 px-4";
    pagination.innerHTML = `
      <button class="flex-1 py-3 bg-white border border-stone-200 rounded-2xl font-bold text-stone-600 hover:bg-stone-50 active:scale-95 transition-all text-sm sm:text-base ${pageNumber === 1 ? "invisible" : ""}" onclick="openPage(${pageNumber - 1})">
        <span class="sm:hidden">← Previous</span>
        <span class="hidden sm:inline">← Previous Page</span>
      </button>
      <button class="flex-1 py-3 bg-white border border-stone-200 rounded-2xl font-bold text-stone-600 hover:bg-stone-50 active:scale-95 transition-all text-sm sm:text-base ${pageNumber === 604 ? "invisible" : ""}" onclick="openPage(${pageNumber + 1})">
        <span class="sm:hidden">Next →</span>
        <span class="hidden sm:inline">Next Page →</span>
      </button>
    `;
    container.appendChild(pagination);
  } catch (err) {
    container.innerHTML = '<p class="text-center text-red-500">Failed to load Page.</p>';
  }
};
window.openJuz = async function openJuz2(juzId) {
  state.viewContext = { type: "juz", id: juzId };
  const container = document.getElementById("ayahs-container");
  if (!container) return;
  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400">Loading Juz Ayahs...</p></div>';
  navigateTo("surah-detail");
  const nameEl = document.getElementById("detail-surah-name");
  if (nameEl) nameEl.textContent = `Juz ${juzId}`;
  const infoEl = document.getElementById("detail-surah-info");
  if (infoEl) infoEl.textContent = "Complete Juz Reading";
  try {
    const edition = state.settings.hafeziMode ? "ar.indopak" : "quran-uthmani";
    const res = await fetch(`https://api.alquran.cloud/v1/juz/${juzId}/${edition}`);
    const data = await res.json();
    const ayahs = data.data.ayahs;
    container.innerHTML = "";
    if (state.settings.hafeziMode) {
      const ayahsByPage = {};
      ayahs.forEach((ayah) => {
        const page = ayah.page;
        if (!ayahsByPage[page]) ayahsByPage[page] = [];
        ayahsByPage[page].push(ayah);
      });
      Object.keys(ayahsByPage).forEach((page) => {
        const pageDiv = document.createElement("div");
        pageDiv.className = "quran-page p-6 sm:p-12 md:p-16 rounded-3xl space-y-10 max-w-4xl mx-auto relative overflow-hidden mb-12";
        const border = document.createElement("div");
        border.className = "quran-page-border";
        pageDiv.appendChild(border);
        const innerBorder = document.createElement("div");
        innerBorder.className = "quran-page-inner-border";
        pageDiv.appendChild(innerBorder);
        let pageContent = "";
        ayahsByPage[page].forEach((ayah) => {
          pageContent += `
            <span class="hafezi-ayah inline text-right leading-[3.5] text-stone-800 font-indopak cursor-pointer hover:text-emerald-600 transition-colors" 
                  data-surah-id="${ayah.surah.number}"
                  data-ayah-id="${ayah.numberInSurah}"
                  style="font-size: ${state.settings.fontSize}px"
                  onclick="playAyah(${ayah.surah.number}, ${ayah.numberInSurah})">
              ${ayah.text} <span class="text-emerald-700 font-bold mx-1 text-2xl">﴿${ayah.numberInSurah}﴾</span>
            </span>
          `;
        });
        pageDiv.innerHTML += `
          <div class="flex justify-between items-center border-b border-stone-100 pb-6 mb-10 relative z-10">
            <div class="text-right">
              <div class="text-2xl font-arabic text-emerald-800 mb-1">Juz ${juzId} • Page ${page}</div>
            </div>
            <button class="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center hover:bg-emerald-100 transition-colors" onclick="playAyah(${ayahsByPage[page][0].surah.number}, ${ayahsByPage[page][0].numberInSurah})">
              ▶
            </button>
          </div>
          <div class="text-right relative z-10" dir="rtl">
            ${pageContent}
          </div>
        `;
        container.appendChild(pageDiv);
      });
    } else {
      ayahs.forEach((ayah) => {
        const ayahDiv = document.createElement("div");
        ayahDiv.className = "ayah-card bg-white p-5 sm:p-8 rounded-3xl border border-stone-100 shadow-sm space-y-4 sm:space-y-6";
        ayahDiv.dataset.surahId = ayah.surah.number;
        ayahDiv.dataset.ayahId = ayah.numberInSurah;
        ayahDiv.innerHTML = `
          <div class="flex justify-between items-start">
            <span class="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center text-xs font-bold border border-emerald-100">${ayah.numberInSurah}</span>
            <div class="text-right flex-1" dir="rtl">
              <p class="text-3xl font-arabic leading-loose text-stone-800">${ayah.text}</p>
            </div>
          </div>
          <div class="text-xs text-stone-400 font-medium">${ayah.surah.englishName} : ${ayah.numberInSurah}</div>
        `;
        container.appendChild(ayahDiv);
      });
    }
  } catch (err) {
    container.innerHTML = '<p class="text-center text-red-500">Failed to load Juz.</p>';
  }
};
async function renderDailyAyah() {
  const dailyAyahContent = document.getElementById("daily-ayah-content");
  if (!dailyAyahContent) return;
  try {
    const res = await fetch("https://api.alquran.cloud/v1/ayah/random/editions/quran-uthmani,en.sahih,bn.bengali");
    const data = await res.json();
    const uthmani = data.data[0];
    const english = data.data[1];
    const bengali = data.data[2];
    dailyAyahContent.innerHTML = `
      <div class="space-y-6 cursor-pointer" onclick="openSurah(${uthmani.surah.number})">
        <p class="text-2xl sm:text-3xl font-arabic text-right leading-[1.8] text-stone-800" dir="rtl">${uthmani.text}</p>
        <p class="text-stone-600 italic text-sm sm:text-base border-l-4 border-emerald-500 pl-4 py-1 bg-emerald-50/30 rounded-r-xl">"${state.settings.language === "English" ? english.text : bengali.text}"</p>
        <div class="text-[10px] uppercase tracking-widest text-stone-400 font-bold bg-stone-50 px-3 py-1.5 rounded-lg inline-block">${uthmani.surah.englishName} : ${uthmani.numberInSurah}</div>
      </div>
    `;
  } catch (err) {
    dailyAyahContent.innerHTML = `<p class="text-xs text-stone-400">Failed to load daily ayah.</p>`;
  }
}
function renderDailyHadith() {
  if (!state.hadithData) return;
  const collection = state.hadithData.collections[0];
  const randomHadith = collection.hadiths[Math.floor(Math.random() * collection.hadiths.length)];
  const dailyHadithContent = document.getElementById("daily-hadith-content");
  if (dailyHadithContent) {
    dailyHadithContent.innerHTML = `
      <p class="text-stone-700 leading-relaxed text-sm sm:text-base italic">"${state.settings.language === "English" ? randomHadith.text_en : randomHadith.text_bn}"</p>
      <div class="text-[10px] uppercase tracking-widest text-stone-400 font-bold bg-stone-50 px-3 py-1.5 rounded-lg inline-block">— ${randomHadith.reference}</div>
    `;
  }
}
function format12h(time24) {
  const [hours, minutes] = time24.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const h = hours % 12 || 12;
  return `${h}:${minutes.toString().padStart(2, "0")} ${period}`;
}
function renderSurahList() {
  const container = document.getElementById("surah-list-container");
  if (!state.quranData || !container) return;
  container.innerHTML = "";
  state.quranData.surahs.forEach((surah) => {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-[2rem] border border-stone-200/60 shadow-sm hover:shadow-xl hover:border-emerald-500/30 transition-all cursor-pointer group active:scale-[0.98]";
    card.innerHTML = `
      <div class="flex items-center gap-4">
        <div class="w-14 h-14 bg-stone-50 rounded-2xl flex items-center justify-center text-stone-400 font-black group-hover:bg-emerald-600 group-hover:text-white transition-all transform group-hover:rotate-12 shadow-sm border border-stone-100">
          ${surah.number}
        </div>
        <div class="flex-1">
          <h4 class="font-black text-stone-800 group-hover:text-emerald-700 transition-colors text-lg">${surah.englishName}</h4>
          <p class="text-[10px] text-stone-400 uppercase tracking-[0.1em] font-black">${surah.englishNameTranslation}</p>
          <div class="mt-1 flex items-center gap-2">
             <span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-500">${surah.revelationType}</span>
             <span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-600">${surah.numberOfAyahs} Ayahs</span>
          </div>
        </div>
        <div class="text-right">
          <div class="font-arabic text-2xl text-emerald-800 drop-shadow-sm font-medium">${surah.name}</div>
        </div>
      </div>
    `;
    card.onclick = () => openSurah(surah.number);
    container.appendChild(card);
  });
}
window.openSurah = async function openSurah2(surahId) {
  state.viewContext = { type: "surah", id: surahId };
  if (!state.quranData || !state.quranData.surahs) return;
  const surahInfo = state.quranData.surahs.find((s) => s.number === surahId);
  if (!surahInfo) return;
  const container = document.getElementById("ayahs-container");
  if (!container) return;
  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400">Loading Ayahs...</p></div>';
  navigateTo("surah-detail");
  const nameEl = document.getElementById("detail-surah-name");
  if (nameEl) nameEl.textContent = surahInfo.englishName;
  const infoEl = document.getElementById("detail-surah-info");
  if (infoEl) infoEl.textContent = `${surahInfo.revelationType} • ${surahInfo.numberOfAyahs} Ayahs`;
  try {
    const edition = state.settings.hafeziMode ? "ar.indopak" : "quran-uthmani";
    const res = await fetch(`https://api.alquran.cloud/v1/surah/${surahId}/editions/${edition},en.sahih,bn.bengali`);
    const data = await res.json();
    const arabic = data.data[0].ayahs;
    const english = data.data[1].ayahs;
    const bengali = data.data[2].ayahs;
    container.innerHTML = "";
    if (state.settings.hafeziMode) {
      const ayahsByPage = {};
      arabic.forEach((ayah, index) => {
        const page = ayah.page;
        if (!ayahsByPage[page]) ayahsByPage[page] = [];
        ayahsByPage[page].push(ayah);
      });
      Object.keys(ayahsByPage).forEach((page) => {
        const pageDiv = document.createElement("div");
        pageDiv.className = "quran-page p-6 sm:p-12 md:p-16 rounded-3xl space-y-10 max-w-4xl mx-auto relative overflow-hidden mb-12";
        const border = document.createElement("div");
        border.className = "quran-page-border";
        pageDiv.appendChild(border);
        const innerBorder = document.createElement("div");
        innerBorder.className = "quran-page-inner-border";
        pageDiv.appendChild(innerBorder);
        let pageContent = "";
        const firstAyahOfSurahOnThisPage = ayahsByPage[page].find((a) => a.numberInSurah === 1);
        if (firstAyahOfSurahOnThisPage && surahId !== 1 && surahId !== 9) {
          pageContent += `<div class="text-center text-4xl mb-12 font-indopak text-stone-800">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
        }
        ayahsByPage[page].forEach((ayah) => {
          let cleanText = ayah.text;
          if (ayah.numberInSurah === 1 && surahId !== 1 && surahId !== 9) {
            cleanText = cleanText.replace(/^(بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ|بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيْمِ)/, "").trim();
          }
          pageContent += `
            <span class="hafezi-ayah inline text-right leading-[3.5] text-stone-800 font-indopak cursor-pointer hover:text-emerald-600 transition-colors" 
                  data-surah-id="${surahId}"
                  data-ayah-id="${ayah.numberInSurah}"
                  style="font-size: ${state.settings.fontSize}px"
                  onclick="playAyah(${surahId}, ${ayah.numberInSurah})">
              ${cleanText} <span class="text-emerald-700 font-bold mx-1 text-2xl">﴿${ayah.numberInSurah}﴾</span>
            </span>
          `;
        });
        pageDiv.innerHTML += `
          <div class="flex justify-between items-center border-b border-stone-100 pb-6 mb-10 relative z-10">
            <div class="text-right">
              <div class="text-3xl font-arabic text-emerald-800 mb-1">${surahInfo.name}</div>
              <p class="text-[10px] text-stone-400 uppercase tracking-widest">Page ${page} • ${surahInfo.englishName}</p>
            </div>
            <button class="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center hover:bg-emerald-100 transition-colors" onclick="playAyah(${surahId}, ${ayahsByPage[page][0].numberInSurah})">
              ▶
            </button>
          </div>
          <div class="text-right relative z-10" dir="rtl">
            ${pageContent}
          </div>
        `;
        container.appendChild(pageDiv);
      });
    } else {
      if (surahId !== 1 && surahId !== 9) {
        const bismillahDiv = document.createElement("div");
        bismillahDiv.className = "text-center py-8 text-4xl font-arabic text-stone-800 border-b border-stone-50 mb-8";
        bismillahDiv.textContent = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";
        container.appendChild(bismillahDiv);
      }
      arabic.forEach((ayah, index) => {
        const ayahDiv = document.createElement("div");
        ayahDiv.className = "ayah-card bg-white p-5 sm:p-8 rounded-3xl border border-stone-100 shadow-sm space-y-4 sm:space-y-6";
        ayahDiv.dataset.surahId = surahId;
        ayahDiv.dataset.ayahId = ayah.numberInSurah;
        let cleanText = ayah.text;
        if (index === 0 && surahId !== 1 && surahId !== 9) {
          cleanText = cleanText.replace(/^(بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ|بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيْمِ)/, "").trim();
        }
        let displayContent = "";
        if (state.settings.wordByWord) {
          const words = cleanText.split(" ");
          displayContent = words.map((word) => {
            let processedWord = word;
            processedWord = processedWord.replace(/([\u0646\u0645]\u0651)/g, '<span class="tajweed-ghunnah">$1</span>');
            processedWord = processedWord.replace(/([\u062F\u062C\u0637\u0628\u0642])/g, '<span class="tajweed-qalqalah">$1</span>');
            return `
              <div class="inline-flex flex-col items-center group cursor-help p-1 hover:bg-emerald-50 rounded-lg transition-colors">
                <span class="text-3xl mb-1">${processedWord}</span>
                <span class="text-[10px] text-stone-400 opacity-0 group-hover:opacity-100 transition-opacity">Translation</span>
              </div>
            `;
          }).join(" ");
        } else {
          displayContent = cleanText;
          displayContent = displayContent.replace(/([\u0646\u0645]\u0651)/g, '<span class="tajweed-ghunnah">$1</span>');
          displayContent = displayContent.replace(/([\u062F\u062C\u0637\u0628\u0642])/g, '<span class="tajweed-qalqalah">$1</span>');
        }
        ayahDiv.innerHTML = `
          <div class="flex justify-between items-start">
            <span class="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center text-xs font-bold border border-emerald-100">${ayah.numberInSurah}</span>
            <div class="flex gap-2">
              <button class="p-2 hover:bg-stone-50 rounded-full text-stone-400 hover:text-emerald-600 transition-colors" onclick="playAyah(${surahId}, ${ayah.numberInSurah})">▶</button>
              <button class="p-2 hover:bg-stone-50 rounded-full text-stone-400 hover:text-emerald-600 transition-colors" onclick="toggleFavorite('ayahs', ${surahId}, ${ayah.numberInSurah})">⭐</button>
              <button class="p-2 hover:bg-stone-50 rounded-full text-stone-400 hover:text-emerald-600 transition-colors" onclick="copyAyah('${cleanText.replace(/'/g, "\\'")}')">📋</button>
            </div>
          </div>
          <div class="text-right leading-loose text-stone-800 font-arabic" dir="rtl" style="font-size: ${state.settings.fontSize}px">${displayContent}</div>
          <div class="space-y-2">
            <p class="text-stone-600 leading-relaxed">${state.settings.language === "English" ? english[index].text : bengali[index].text}</p>
          </div>
        `;
        container.appendChild(ayahDiv);
      });
    }
    state.lastRead = { surahId, surahName: surahInfo.englishName, ayahId: 1 };
    localStorage.setItem("lastRead", JSON.stringify(state.lastRead));
    elements.jumpToLastBtn.textContent = surahInfo.englishName;
    incrementReadingProgress(2);
  } catch (error) {
    container.innerHTML = `<div class="text-center py-20 text-red-500">Failed to load Ayahs. Please check your connection.</div>`;
    console.error("Error loading ayahs:", error);
  }
};
function renderHadiths(category = null) {
  const container = document.getElementById("hadith-list-container");
  if (!state.hadithData || !container) return;
  container.innerHTML = "";
  let hadiths = state.hadithData.collections[0].hadiths;
  if (category) {
    hadiths = hadiths.filter(
      (h) => h.category.toLowerCase() === category.toLowerCase() || h.reference.toLowerCase().includes(category.toLowerCase())
    );
  }
  hadiths.forEach((hadith) => {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4";
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <span class="text-xs font-bold px-2 py-1 bg-stone-100 text-stone-500 rounded-lg uppercase tracking-wider">${hadith.category}</span>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('hadiths', ${hadith.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${hadith.text_ar}</p>
      <p class="text-stone-600 italic leading-relaxed">"${state.settings.language === "English" ? hadith.text_en : hadith.text_bn}"</p>
      <div class="text-xs text-stone-400 font-medium">— ${hadith.reference}</div>
    `;
    container.appendChild(card);
  });
}
function renderDuas() {
  const container = document.getElementById("dua-list-container");
  if (!state.duaData || !container) return;
  container.innerHTML = "";
  state.duaData.duas.forEach((dua) => {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4";
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <h4 class="font-bold text-stone-800">${dua.title}</h4>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('duas', ${dua.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${dua.text_ar}</p>
      <p class="text-sm text-stone-600 leading-relaxed">${state.settings.language === "English" ? dua.text_en : dua.text_bn}</p>
    `;
    container.appendChild(card);
  });
}
function renderPrayerTimes() {
  const container = document.getElementById("full-prayer-times");
  if (!state.prayerData || !container) return;
  container.innerHTML = "";
  Object.entries(state.prayerData.times).forEach(([name, time]) => {
    const div = document.createElement("div");
    div.className = "flex justify-between items-center p-4 rounded-2xl bg-stone-50 border border-stone-100";
    div.innerHTML = `
      <div class="flex items-center gap-3">
        <span class="text-xl">${getPrayerIcon(name)}</span>
        <span class="font-bold text-stone-700">${name}</span>
      </div>
      <span class="font-bold text-emerald-700">${time}</span>
    `;
    container.appendChild(div);
  });
  const compass = document.getElementById("qibla-compass");
  if (compass && state.prayerData.qibla_angle) {
    compass.style.transform = `rotate(${state.prayerData.qibla_angle}deg)`;
  }
}
function getPrayerIcon(name) {
  const icons = { Fajr: "🌅", Sunrise: "☀️", Dhuhr: "☀️", Asr: "🌤️", Maghrib: "🌇", Isha: "🌙" };
  return icons[name] || "🕌";
}
window.playAyah = async function(surahId, ayahId) {
  const globalAyahId = getGlobalAyahId(surahId, ayahId);
  const realAudioUrl = `https://cdn.islamic.network/quran/audio/128/${state.settings.reciter}/${globalAyahId}.mp3`;
  state.audio.currentAyah = { surahId, ayahId };
  elements.mainAudio.src = realAudioUrl;
  elements.audioTitle.textContent = `Surah ${surahId}: Ayah ${ayahId}`;
  elements.audioPlayer.classList.remove("hidden");
  try {
    await elements.mainAudio.play();
    state.audio.isPlaying = true;
    elements.playPauseBtn.textContent = "⏸";
  } catch (error) {
    if (error.name !== "AbortError") {
      console.error("Playback failed:", error);
    }
  }
  incrementReadingProgress(1);
  document.querySelectorAll(".ayah-card").forEach((card) => card.classList.remove("ring-2", "ring-emerald-500"));
  document.querySelectorAll(".hafezi-ayah").forEach((span) => span.classList.remove("text-emerald-600", "font-bold", "bg-emerald-50"));
  const currentCard = document.querySelector(`.ayah-card[data-surah-id="${surahId}"][data-ayah-id="${ayahId}"]`);
  const currentHafezi = document.querySelector(`.hafezi-ayah[data-surah-id="${surahId}"][data-ayah-id="${ayahId}"]`);
  if (currentCard) {
    currentCard.classList.add("ring-2", "ring-emerald-500");
    if (state.audio.isPlaying) currentCard.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  if (currentHafezi) {
    currentHafezi.classList.add("text-emerald-600", "font-bold", "bg-emerald-50");
    if (state.audio.isPlaying) currentHafezi.scrollIntoView({ behavior: "smooth", block: "center" });
  }
};
window.copyAyah = function(text) {
  navigator.clipboard.writeText(text).then(() => {
    showToast("Ayah copied to clipboard!");
  }).catch((err) => {
    console.error("Failed to copy text: ", err);
  });
};
function getGlobalAyahId(surahId, ayahId) {
  const surahOffsets = [0, 7, 293, 493, 669, 845, 1010, 1216, 1291, 1420, 1529, 1652, 1763, 1806, 1858, 1957, 2085, 2196, 2306, 2404, 2539, 2651, 2729, 2847, 2911, 2988, 3215, 3308, 3396, 3465, 3525, 3555, 3585, 3658, 3712, 3757, 3840, 3923, 4011, 4086, 4171, 4225, 4278, 4367, 4426, 4463, 4500, 4538, 4567, 4585, 4630, 4690, 4739, 4793, 4848, 4926, 5022, 5051, 5073, 5097, 5110, 5124, 5135, 5153, 5171, 5183, 5213, 5265, 5317, 5369, 5413, 5441, 5461, 5481, 5501, 5541, 5572, 5612, 5652, 5692, 5734, 5749, 5757, 5782, 5807, 5829, 5846, 5863, 5889, 5919, 5939, 5954, 5965, 5976, 5984, 5992, 6011, 6019, 6027, 6035, 6046, 6057, 6065, 6068, 6077, 6082, 6086, 6093, 6100, 6103, 6110, 6115, 6119, 6123, 6127];
  return surahOffsets[surahId - 1] + ayahId;
}
function toggleAudio() {
  if (state.audio.isPlaying) {
    elements.mainAudio.pause();
    elements.playPauseBtn.textContent = "▶";
    state.audio.isPlaying = false;
  } else {
    elements.mainAudio.play().then(() => {
      elements.playPauseBtn.textContent = "⏸";
      state.audio.isPlaying = true;
    }).catch((error) => {
      if (error.name !== "AbortError") {
        console.error("Playback failed:", error);
      }
    });
  }
}
function updateAudioProgress() {
  const progress = elements.mainAudio.currentTime / elements.mainAudio.duration * 100;
  elements.audioProgress.style.width = `${progress}%`;
  document.getElementById("audio-current-time").textContent = formatTime(elements.mainAudio.currentTime);
  document.getElementById("audio-duration").textContent = formatTime(elements.mainAudio.duration);
}
function formatTime(seconds) {
  if (isNaN(seconds)) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}
function handleAudioEnded() {
  if (state.audio.repeat) {
    elements.mainAudio.play().catch((e) => {
      if (e.name !== "AbortError") console.error(e);
    });
  } else if (state.audio.currentAyah) {
    const { surahId, ayahId } = state.audio.currentAyah;
    const surahInfo = state.quranData.surahs.find((s) => s.number === surahId);
    let nextSurah = surahId;
    let nextAyah = ayahId + 1;
    if (surahInfo && ayahId >= surahInfo.numberOfAyahs) {
      if (surahId < 114) {
        nextSurah = surahId + 1;
        nextAyah = 1;
      } else {
        elements.playPauseBtn.textContent = "▶";
        state.audio.isPlaying = false;
        return;
      }
    }
    if (state.viewContext.type === "page") {
      const nextInDom = document.querySelector(`.hafezi-ayah[data-surah-id="${nextSurah}"][data-ayah-id="${nextAyah}"]`);
      if (!nextInDom && state.viewContext.id < 604) {
        showToast(`Loading page ${state.viewContext.id + 1}...`);
        openPage(state.viewContext.id + 1).then(() => {
          setTimeout(() => playAyah(nextSurah, nextAyah), 800);
        });
        return;
      }
    }
    playAyah(nextSurah, nextAyah);
  } else {
    elements.playPauseBtn.textContent = "▶";
    state.audio.isPlaying = false;
  }
}
function toggleTheme() {
  state.settings.theme = state.settings.theme === "light" ? "dark" : "light";
  localStorage.setItem("theme", state.settings.theme);
  applyTheme();
}
function applyTheme() {
  document.body.classList.toggle("dark", state.settings.theme === "dark");
  if (elements.themeIcon) {
    elements.themeIcon.textContent = state.settings.theme === "dark" ? "☀️" : "🌙";
  }
  const settingsToggle = document.getElementById("settings-dark-mode");
  if (settingsToggle) {
    const dot = settingsToggle.querySelector(".dot");
    if (state.settings.theme === "dark") {
      settingsToggle.classList.remove("bg-stone-200");
      settingsToggle.classList.add("bg-emerald-600");
      if (dot) dot.style.left = "26px";
    } else {
      settingsToggle.classList.remove("bg-emerald-600");
      settingsToggle.classList.add("bg-stone-200");
      if (dot) dot.style.left = "4px";
    }
  }
}
function checkPrayerAlerts() {
  if (!state.settings.prayerAlerts.enabled || !state.prayerData) return;
  const now = /* @__PURE__ */ new Date();
  const currentTime = now.getHours() * 60 + now.getMinutes();
  const dateStr = now.toDateString();
  Object.entries(state.prayerData.times).forEach(([name, time]) => {
    const [hours, minutes] = time.split(":").map(Number);
    const prayerTime = hours * 60 + minutes;
    const alertTime = prayerTime - state.settings.prayerAlerts.delay;
    if (currentTime === alertTime && lastAlertedTime !== `${dateStr}-${name}`) {
      triggerPrayerAlert(name);
      lastAlertedTime = `${dateStr}-${name}`;
    }
  });
}
function triggerPrayerAlert(prayerName) {
  const message = state.settings.prayerAlerts.delay > 0 ? `${prayerName} is in ${state.settings.prayerAlerts.delay} minutes.` : `It's time for ${prayerName}!`;
  showToast(message);
  playAlertSound(state.settings.prayerAlerts.sound);
  if (Notification.permission === "granted") {
    new Notification("Prayer Alert", {
      body: message,
      icon: "/favicon.ico"
    });
  }
}
function playAlertSound(soundKey) {
  const url = ALERT_SOUNDS[soundKey];
  if (url) {
    const audio = new Audio(url);
    audio.play().catch((err) => console.warn("Audio play failed:", err));
  }
}
function applySettings() {
  document.querySelectorAll(".font-arabic").forEach((el) => {
    el.style.fontSize = `${state.settings.fontSize}px`;
    el.style.fontFamily = state.settings.fontStyle === "Amiri" ? "var(--font-arabic)" : "serif";
  });
  const hafeziToggle = document.getElementById("quran-hafezi-toggle");
  if (hafeziToggle) {
    const dot = hafeziToggle.querySelector(".dot");
    if (state.settings.hafeziMode) {
      hafeziToggle.classList.add("bg-emerald-600");
      hafeziToggle.classList.remove("bg-stone-200");
      if (dot) dot.classList.add("translate-x-6");
    } else {
      hafeziToggle.classList.remove("bg-emerald-600");
      hafeziToggle.classList.add("bg-stone-200");
      if (dot) dot.classList.remove("translate-x-6");
    }
  }
  const hafeziSettingToggle = document.getElementById("settings-hafezi-mode");
  if (hafeziSettingToggle) {
    const dot = hafeziSettingToggle.querySelector(".dot");
    if (state.settings.hafeziMode) {
      hafeziSettingToggle.classList.add("bg-emerald-600");
      hafeziSettingToggle.classList.remove("bg-stone-200");
      if (dot) dot.style.left = "26px";
    } else {
      hafeziSettingToggle.classList.remove("bg-emerald-600");
      hafeziSettingToggle.classList.add("bg-stone-200");
      if (dot) dot.style.left = "4px";
    }
  }
  const wbwSettingToggle = document.getElementById("settings-word-by-word");
  if (wbwSettingToggle) {
    const dot = wbwSettingToggle.querySelector(".dot");
    if (state.settings.wordByWord) {
      wbwSettingToggle.classList.add("bg-emerald-600");
      wbwSettingToggle.classList.remove("bg-stone-200");
      if (dot) dot.style.left = "26px";
    } else {
      wbwSettingToggle.classList.remove("bg-emerald-600");
      wbwSettingToggle.classList.add("bg-stone-200");
      if (dot) dot.style.left = "4px";
    }
  }
}
window.toggleFavorite = function(type, id, subId = null) {
  let item;
  if (type === "ayahs") {
    const surah = state.quranData.surahs.find((s) => s.number === id);
    const ayahEl = document.querySelector(`.ayah-card[data-ayah-id="${subId}"]`);
    if (!ayahEl) return;
    item = {
      id: `${id}-${subId}`,
      surahId: id,
      ayahId: subId,
      surahName: surah.englishName,
      text: ayahEl.querySelector(".font-arabic").textContent,
      translation: ayahEl.querySelector(".text-stone-600").textContent
    };
  } else if (type === "hadiths") {
    const h = state.hadithData.collections[0].hadiths.find((h2) => h2.id === id);
    item = { ...h, id };
  } else if (type === "duas") {
    const d = state.duaData.duas.find((d2) => d2.id === id);
    item = { ...d, id };
  }
  const index = state.favorites[type].findIndex((f) => f.id === item.id);
  if (index > -1) {
    state.favorites[type].splice(index, 1);
  } else {
    state.favorites[type].push(item);
  }
  localStorage.setItem("favorites", JSON.stringify(state.favorites));
  showToast("Favorites updated!");
};
function handleSearch(query) {
  if (!query) {
    if (state.currentSection === "quran") renderSurahList();
    if (state.currentSection === "hadith") renderHadiths();
    return;
  }
  query = query.toLowerCase();
  if (state.currentSection === "dashboard") {
    navigateTo("quran");
  }
  if (state.currentSection === "quran" || state.currentSection === "surah-detail") {
    if (state.currentSection === "surah-detail") navigateTo("quran");
    const pageNum = parseInt(query);
    const container = document.getElementById("surah-list-container");
    container.innerHTML = "";
    if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= 604) {
      const pageCard = document.createElement("div");
      pageCard.className = "col-span-full bg-emerald-50 p-6 rounded-[2rem] border border-emerald-100 mb-6 cursor-pointer hover:bg-emerald-100 transition-all active:scale-95 shadow-lg shadow-emerald-900/5";
      pageCard.innerHTML = `
        <div class="flex items-center gap-5">
           <div class="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center text-2xl shadow-lg transform -rotate-3">📄</div>
           <div>
              <div class="font-black text-emerald-900 text-lg">Jump to Page ${pageNum}</div>
              <div class="text-xs text-emerald-600 font-bold uppercase tracking-widest">Go to Hafizi Quran Page ${pageNum}</div>
           </div>
           <div class="ml-auto text-emerald-400">→</div>
        </div>
      `;
      pageCard.onclick = () => openPage(pageNum);
      container.appendChild(pageCard);
    }
    const filteredSurahs = state.quranData.surahs.filter(
      (s) => s.englishName.toLowerCase().includes(query) || s.englishNameTranslation.toLowerCase().includes(query) || s.name.includes(query) || s.number.toString() === query
    );
    if (filteredSurahs.length === 0 && isNaN(pageNum)) {
      container.innerHTML = `<div class="col-span-full text-center py-20 bg-stone-50 rounded-[2rem] border border-stone-100"><p class="text-stone-400 font-bold">No surahs found for "${query}"</p></div>`;
    } else {
      renderFilteredSurahs(filteredSurahs, true);
    }
  } else if (state.currentSection === "hadith") {
    const filteredHadiths = state.hadithData.collections[0].hadiths.filter(
      (h) => h.text_en.toLowerCase().includes(query) || h.reference.toLowerCase().includes(query) || h.category.toLowerCase().includes(query)
    );
    renderFilteredHadiths(filteredHadiths);
  } else if (state.currentSection === "dua") {
    const filteredDuas = state.duaData.duas.filter(
      (d) => d.title.toLowerCase().includes(query) || d.text_en.toLowerCase().includes(query) || d.text_bn.toLowerCase().includes(query)
    );
    renderFilteredDuas(filteredDuas);
  }
}
function renderFilteredSurahs(surahs, append = false) {
  const container = document.getElementById("surah-list-container");
  if (!container) return;
  if (!append) container.innerHTML = "";
  surahs.forEach((surah) => {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-[2rem] border border-stone-200/60 shadow-sm hover:shadow-xl hover:border-emerald-500/30 transition-all cursor-pointer group active:scale-[0.98]";
    card.innerHTML = `
      <div class="flex items-center gap-4">
        <div class="w-14 h-14 bg-stone-50 rounded-2xl flex items-center justify-center text-stone-400 font-black group-hover:bg-emerald-600 group-hover:text-white transition-all transform group-hover:rotate-12 shadow-sm border border-stone-100">
          ${surah.number}
        </div>
        <div class="flex-1">
          <h4 class="font-black text-stone-800 group-hover:text-emerald-700 transition-colors text-lg">${surah.englishName}</h4>
          <p class="text-[10px] text-stone-400 uppercase tracking-[0.1em] font-black">${surah.englishNameTranslation}</p>
          <div class="mt-1 flex items-center gap-2">
             <span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-500">${surah.revelationType}</span>
             <span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-600">${surah.numberOfAyahs} Ayahs</span>
          </div>
        </div>
        <div class="text-right">
          <div class="font-arabic text-2xl text-emerald-800 drop-shadow-sm font-medium">${surah.name}</div>
        </div>
      </div>
    `;
    card.onclick = () => openSurah(surah.number);
    container.appendChild(card);
  });
}
function renderFilteredHadiths(hadiths) {
  const container = document.getElementById("hadith-list-container");
  if (!container) return;
  container.innerHTML = "";
  hadiths.forEach((hadith) => {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4";
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <span class="text-xs font-bold px-2 py-1 bg-stone-100 text-stone-500 rounded-lg uppercase tracking-wider">${hadith.category}</span>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('hadiths', ${hadith.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${hadith.text_ar}</p>
      <p class="text-stone-600 italic leading-relaxed">"${state.settings.language === "English" ? hadith.text_en : hadith.text_bn}"</p>
      <div class="text-xs text-stone-400 font-medium">— ${hadith.reference}</div>
    `;
    container.appendChild(card);
  });
}
function renderFilteredDuas(duas) {
  const container = document.getElementById("dua-list-container");
  if (!container) return;
  container.innerHTML = "";
  duas.forEach((dua) => {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4";
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <h4 class="font-bold text-stone-800">${dua.title}</h4>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('duas', ${dua.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${dua.text_ar}</p>
      <p class="text-sm text-stone-600 leading-relaxed">${state.settings.language === "English" ? dua.text_en : dua.text_bn}</p>
    `;
    container.appendChild(card);
  });
}
window.renderFavorites = function renderFavorites2(type = "ayahs") {
  const container = document.getElementById("favorites-list-container");
  if (!container) return;
  container.innerHTML = "";
  const favs = state.favorites[type];
  if (!favs || favs.length === 0) {
    container.innerHTML = `
      <div class="text-center py-20 text-stone-400">
        <div class="text-4xl mb-2">⭐</div>
        <p>No favorite ${type} yet. Start bookmarking to see them here!</p>
      </div>
    `;
    return;
  }
  favs.forEach((item) => {
    const card = document.createElement("div");
    card.className = "bg-white p-6 rounded-2xl border border-stone-200 shadow-sm";
    if (type === "ayahs") {
      card.innerHTML = `
        <div class="flex justify-between mb-4">
          <span class="text-xs font-bold text-emerald-600">${item.surahName}: ${item.ayahId}</span>
          <button onclick="toggleFavorite('ayahs', ${item.surahId}, ${item.ayahId}); renderFavorites('ayahs')">✕</button>
        </div>
        <p class="text-2xl font-arabic text-right mb-2" dir="rtl">${item.text}</p>
        <p class="text-sm text-stone-600">${item.translation}</p>
      `;
    } else if (type === "hadiths") {
      card.innerHTML = `
        <div class="flex justify-between mb-4">
          <span class="text-xs font-bold text-emerald-600">${item.reference}</span>
          <button onclick="toggleFavorite('hadiths', ${item.id}); renderFavorites('hadiths')">✕</button>
        </div>
        <p class="text-xl font-arabic text-right mb-2" dir="rtl">${item.text_ar}</p>
        <p class="text-stone-600 italic">"${state.settings.language === "English" ? item.text_en : item.text_bn}"</p>
      `;
    } else if (type === "duas") {
      card.innerHTML = `
        <div class="flex justify-between mb-4">
          <span class="text-xs font-bold text-emerald-600">${item.title}</span>
          <button onclick="toggleFavorite('duas', ${item.id}); renderFavorites('duas')">✕</button>
        </div>
        <p class="text-xl font-arabic text-right mb-2" dir="rtl">${item.text_ar}</p>
        <p class="text-sm text-stone-600">${state.settings.language === "English" ? item.text_en : item.text_bn}</p>
      `;
    }
    container.appendChild(card);
  });
};
function renderReadingProgress() {
  const progress = parseInt(localStorage.getItem("readingProgress")) || 0;
  const goalBar = document.getElementById("goal-bar");
  const goalText = document.getElementById("goal-percent");
  if (goalBar && goalText) {
    goalBar.style.width = `${progress}%`;
    goalText.textContent = `${progress}%`;
  }
}
function incrementReadingProgress(amount) {
  let progress = parseInt(localStorage.getItem("readingProgress")) || 0;
  progress = Math.min(100, progress + amount);
  localStorage.setItem("readingProgress", progress);
  renderReadingProgress();
}
function startClock() {
  const clockEl = document.getElementById("live-clock");
  if (!clockEl) return;
  setInterval(() => {
    const now = /* @__PURE__ */ new Date();
    clockEl.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }, 1e3);
}
function showToast(message) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.classList.add("show"), 10);
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 300);
  }, 3e3);
}
async function renderHafeziPage(pageNumber) {
  const container = document.getElementById("hafezi-content");
  if (!container) return;
  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400 font-bold">Loading Page...</p></div>';
  if (hafeziViewMode === "image") {
    const imageUrl = `https://raw.githubusercontent.com/Ghafry/15-Lines-Mushaf-Images/master/images/${pageNumber}.png`;
    container.innerHTML = `
      <div class="quran-page max-w-2xl mx-auto rounded-xl shadow-2xl p-2 sm:p-4 bg-white border border-stone-200">
        <img src="${imageUrl}" class="w-full h-auto rounded shadow-sm border border-stone-100" alt="Hafizi Quran Page ${pageNumber}" referrerPolicy="no-referrer" onerror="this.src='https://picsum.photos/seed/quran/800/1200?blur=10'; this.onerror=null;">
      </div>
    `;
  } else {
    try {
      const res = await fetch(`https://api.alquran.cloud/v1/page/${pageNumber}/ar.indopak`);
      const data = await res.json();
      const ayahs = data.data.ayahs;
      let pageContent = "";
      ayahs.forEach((ayah) => {
        pageContent += `
          <span class="hafezi-ayah inline text-right leading-[4] text-stone-800 font-indopak cursor-pointer hover:text-emerald-600 transition-colors" 
                style="font-size: ${state.settings.fontSize}px"
                onclick="playAyah(${ayah.surah.number}, ${ayah.numberInSurah})">
            ${ayah.text} <span class="text-emerald-700 font-bold mx-1 text-2xl">﴿${ayah.numberInSurah}﴾</span>
          </span>
        `;
      });
      container.innerHTML = `
        <div class="quran-page p-6 sm:p-12 md:p-16 rounded-[2rem] space-y-10 max-w-4xl mx-auto relative overflow-hidden text-right shadow-2xl" dir="rtl">
          <div class="quran-page-border"></div>
          <div class="quran-page-inner-border"></div>
          <div class="flex justify-between items-center mb-10 border-b border-stone-100 pb-6 relative z-10" dir="ltr">
            <div class="text-left font-black text-stone-300 tracking-tighter">PAGE ${pageNumber}</div>
            <div class="text-center">
              <div class="text-2xl font-arabic text-emerald-800 font-black drop-shadow-sm">${ayahs[0].surah.name}</div>
            </div>
            <div class="text-right text-[10px] text-stone-400 font-black uppercase tracking-[0.2em]">${ayahs[0].surah.englishName}</div>
          </div>
          <div class="relative z-10">
            ${pageContent}
          </div>
          <div class="mt-20 pt-10 border-t border-stone-50 text-center relative z-10">
             <div class="text-[9px] text-stone-300 font-black tracking-[0.5em] uppercase">Al-Furqan Hafizi Edition</div>
          </div>
        </div>
      `;
    } catch (err) {
      container.innerHTML = `<div class="text-center py-20 text-red-500 font-bold bg-white rounded-3xl border border-stone-100">Error loading page content. Please check your connection.</div>`;
    }
  }
}
function updateHafeziButtons() {
  const textBtn = document.getElementById("hafezi-view-text");
  const imageBtn = document.getElementById("hafezi-view-image");
  if (!textBtn || !imageBtn) return;
  if (hafeziViewMode === "text") {
    textBtn.className = "px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white shadow-sm";
    imageBtn.className = "px-4 py-1.5 rounded-lg text-xs font-bold text-stone-500 hover:bg-white transition-all";
  } else {
    imageBtn.className = "px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white shadow-sm";
    textBtn.className = "px-4 py-1.5 rounded-lg text-xs font-bold text-stone-500 hover:bg-white transition-all";
  }
}
init();
