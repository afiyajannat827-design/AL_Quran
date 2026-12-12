/**
 * Al-Furqan: Modern Islamic Companion
 * Core Logic (Vanilla JavaScript)
 */

import './index.css';

// --- State Management ---
let currentHafeziPage = 1;
let hafeziViewMode = 'text'; // 'text' or 'image'

const state = {
  currentSection: 'dashboard',
  viewContext: { type: null, id: null }, // 'surah', 'juz', 'page'
  quranData: null,
  hadithData: null,
  duaData: null,
  prayerData: null,
  settings: {
    theme: localStorage.getItem('theme') || 'light',
    fontSize: parseInt(localStorage.getItem('fontSize')) || 28,
    fontStyle: localStorage.getItem('fontStyle') || 'Amiri',
    language: localStorage.getItem('language') || 'English',
    wordByWord: localStorage.getItem('wordByWord') === 'true',
    hafeziMode: localStorage.getItem('hafeziMode') === 'true',
    reciter: localStorage.getItem('reciter') || 'ar.alafasy',
    prayerAlerts: JSON.parse(localStorage.getItem('prayerAlerts')) || {
      enabled: false,
      sound: 'beep',
      delay: 0
    }
  },
  favorites: JSON.parse(localStorage.getItem('favorites')) || { ayahs: [], hadiths: [], duas: [] },
  lastRead: JSON.parse(localStorage.getItem('lastRead')) || { surahId: 1, surahName: 'Al-Fatiha', ayahId: 1 },
  audio: {
    isPlaying: false,
    currentAyah: null,
    repeat: false
  }
};

// --- DOM Elements ---
const elements = {
  navItems: document.querySelectorAll('.nav-item'),
  sections: document.querySelectorAll('.content-section'),
  sidebar: document.getElementById('sidebar'),
  sidebarOverlay: document.getElementById('sidebar-overlay'),
  contentViewport: document.getElementById('content-viewport'),
  loadingOverlay: document.getElementById('loading-overlay'),
  themeToggle: document.getElementById('theme-toggle'),
  themeIcon: document.getElementById('theme-icon'),
  fontSizeSlider: document.getElementById('font-size-slider'),
  fontSizeVal: document.getElementById('font-size-val'),
  globalSearch: document.getElementById('global-search'),
  hadithSearch: document.getElementById('hadith-section-search'),
  duaSearch: document.getElementById('dua-section-search'),
  audioPlayer: document.getElementById('global-audio-player'),
  mainAudio: document.getElementById('main-audio-element'),
  playPauseBtn: document.getElementById('audio-play-pause'),
  audioTitle: document.getElementById('audio-title'),
  audioProgress: document.getElementById('audio-progress'),
  jumpToLastBtn: document.getElementById('jump-to-last'),
  prayerAlertToggle: document.getElementById('settings-prayer-alerts'),
  alertSoundSelect: document.getElementById('alert-sound-select'),
  alertDelayInput: document.getElementById('alert-delay-input')
};

// --- Constants ---
const ALERT_SOUNDS = {
  beep: 'https://www.soundjay.com/buttons/beep-01a.mp3',
  chime: 'https://www.soundjay.com/misc/sounds/bell-ringing-01.mp3',
  'adhan-short': 'https://download.quranicaudio.com/adhan/makkah/adhan_makkah_5.mp3'
};

let lastAlertedTime = null;

// --- Global Error Handling ---
window.onerror = function(message, source, lineno, colno, error) {
  console.error('Global Error:', message, 'at', source, lineno, colno);
  // Optionally show a toast for critical errors
  if (typeof showToast === 'function') {
    showToast('An unexpected error occurred. Please refresh.');
  }
  return false;
};

// --- Initialization ---
async function init() {
  console.log('Initializing Al-Furqan...');
  applyTheme();
  applySettings();
  setupEventListeners();
  
  // Migrate old favorites if necessary
  migrateFavorites();

  // Show loading state
  if (elements.loadingOverlay) {
    elements.loadingOverlay.classList.remove('hidden');
    elements.loadingOverlay.style.opacity = '1';
  }

  try {
    // We wrap geolocation in a promise to wait for it
    const getPosition = () => {
      return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
          reject('Geolocation not supported');
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, { 
          timeout: 8000,
          enableHighAccuracy: false
        });
      });
    };

    try {
      console.log('Attempting geolocation...');
      const pos = await getPosition();
      await fetchPrayerTimes(pos.coords.latitude, pos.coords.longitude);
      updateLocationStatus('📍 বর্তমান অবস্থান (GPS)', 'emerald');
    } catch (err) {
      console.warn('Geolocation failed:', err);
      console.log('Trying IP fallback...');
      try {
        // Fallback 1: ipwho.is
        let ipRes = await fetch('https://ipwho.is/');
        let ipData = await ipRes.json();
        
        if (!ipData.success) {
          console.log('ipwho.is failed, trying secondary fallback...');
          // Fallback 2: geolocation-db.com
          ipRes = await fetch('https://geolocation-db.com/json/');
          ipData = await ipRes.json();
        }

        if (ipData.latitude || ipData.lat) {
          const lat = ipData.latitude || ipData.lat;
          const lon = ipData.longitude || ipData.lng;
          await fetchPrayerTimes(lat, lon);
          updateLocationStatus(`📍 ${ipData.city || 'শনাক্তকৃত অবস্থান'}`, 'blue');
        } else {
          throw new Error('IP location failed');
        }
      } catch (ipErr) {
        console.warn('All location methods failed, using default (Dhaka).');
        await fetchPrayerTimes(); // Default
        updateLocationStatus('📍 ঢাকা, বাংলাদেশ (ডিফল্ট)', 'amber');
      }
    }

    // Always load the rest of the data
    await loadData();

    // Initial Renders
    renderDashboard();
    renderSurahList();
    renderHadiths();
    renderDuas();
    renderPrayerTimes();
    renderReadingProgress();
    renderHijriDate();
    startClock();

    console.log('Initialization complete.');
    
    // Start Prayer Alerts Check
    setInterval(checkPrayerAlerts, 30000); // Check every 30 seconds
  } catch (error) {
    console.error('Initialization error:', error);
    showToast('Failed to load some data. Please check your connection.');
  } finally {
    // Hide loading overlay
    setTimeout(() => {
      if (elements.loadingOverlay) {
        elements.loadingOverlay.style.opacity = '0';
        setTimeout(() => elements.loadingOverlay.classList.add('hidden'), 500);
      }
    }, 500);
  }
}

function migrateFavorites() {
  let migrated = false;
  ['ayahs', 'hadiths', 'duas'].forEach(type => {
    if (state.favorites[type].length > 0 && typeof state.favorites[type][0] === 'string') {
      state.favorites[type] = []; // Reset old format favorites to prevent crashes
      migrated = true;
    }
  });
  if (migrated) {
    localStorage.setItem('favorites', JSON.stringify(state.favorites));
  }
}

// --- Data Loading (API based for completeness) ---
async function loadData() {
  try {
    // Fetch Surah List
    try {
      const surahListRes = await fetch('https://api.alquran.cloud/v1/surah');
      const surahListData = await surahListRes.json();
      state.quranData = { surahs: surahListData.data };
    } catch (e) {
      console.warn('Surah API failed, using local fallback');
      const surahListRes = await fetch('/data/quran.json');
      const surahListData = await surahListRes.json();
      state.quranData = { surahs: surahListData.data };
    }

    // Fetch Prayer Times if not already fetched by geolocation
    if (!state.prayerData) {
      await fetchPrayerTimes();
    }

    // Load local fallbacks for Dua and Hadith
    const [duaRes, hadithRes] = await Promise.all([
      fetch('/data/dua.json').then(res => res.json()),
      fetch('/data/hadith.json').then(res => res.json())
    ]);
    state.duaData = duaRes;
    state.hadithData = hadithRes;

  } catch (error) {
    console.error('Error loading data:', error);
  }
}

async function fetchPrayerTimes(latitude = 23.8103, longitude = 90.4125) {
  try {
    // Sanitize coordinates to ensure they are valid numbers
    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);

    if (isNaN(lat) || isNaN(lon)) {
      console.warn('Invalid coordinates provided, using default (Dhaka).');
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
        location: prayerData.data.meta.timezone || 'Unknown',
        times: {
          Fajr: timings.Fajr,
          Sunrise: timings.Sunrise,
          Dhuhr: timings.Dhuhr,
          Asr: timings.Asr,
          Maghrib: timings.Maghrib,
          Isha: timings.Isha
        },
        qibla_angle: qiblaData.data?.direction || 262
      };
      renderPrayerTimes();
      renderDashboard();
      updateQiblaCompass();
    } else {
      // If API returns error for coordinates, fallback to default
      if (prayerData.data && typeof prayerData.data === 'string' && prayerData.data.includes('invalid')) {
        console.warn('API reported invalid coordinates, falling back to default.');
        return fetchPrayerTimes(23.8103, 90.4125);
      }
      throw new Error(prayerData.data || 'Failed to fetch timings');
    }
  } catch (error) {
    console.error('Error fetching prayer times:', error);
  }
}

// --- Navigation ---
function navigateTo(sectionId) {
  state.currentSection = sectionId;
  
  // Update UI for all sections
  document.querySelectorAll('.content-section').forEach(section => {
    section.classList.toggle('hidden', section.id !== `section-${sectionId}`);
  });
  
  // Update all nav items (sidebar + bottom nav)
  document.querySelectorAll('.nav-item, .android-nav-tab').forEach(item => {
    item.classList.toggle('active', item.dataset.section === sectionId);
  });

  // Close more action sheet and mobile sidebar
  closeMoreSheet();
  elements.sidebar?.classList.remove('open');
  elements.sidebarOverlay?.classList.add('hidden');

  // Clear search inputs
  if (elements.globalSearch) elements.globalSearch.value = '';
  if (elements.hadithSearch) elements.hadithSearch.value = '';
  if (elements.duaSearch) elements.duaSearch.value = '';

  // Trigger specific renders
  if (sectionId === 'favorites') {
    renderFavorites();
  }
  if (sectionId === 'dashboard') {
    renderDashboard();
  }
  if (sectionId === 'hafezi') {
    renderHafeziPage(currentHafeziPage);
  }
  if (sectionId === 'tasbih') {
    renderTasbihUI();
  }
  if (sectionId === 'qibla') {
    renderQiblaUI();
  }

  // Scroll to top
  elements.contentViewport?.scrollTo({ top: 0, behavior: 'smooth' });
}

function openMoreSheet() {
  const sheet = document.getElementById('more-bottom-sheet');
  const overlay = document.getElementById('more-sheet-overlay');
  if (sheet && overlay) {
    overlay.classList.remove('hidden');
    sheet.classList.remove('translate-y-full');
  }
}

function closeMoreSheet() {
  const sheet = document.getElementById('more-bottom-sheet');
  const overlay = document.getElementById('more-sheet-overlay');
  if (sheet && overlay) {
    sheet.classList.add('translate-y-full');
    overlay.classList.add('hidden');
  }
}

// --- Event Listeners ---
function setupEventListeners() {
  // Navigation for all data-section buttons
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-section]');
    if (btn && btn.dataset.section) {
      e.preventDefault();
      if (navigator.vibrate) navigator.vibrate(15);
      navigateTo(btn.dataset.section);
    }
  });

  // More Sheet Controls
  document.getElementById('btn-open-more-sheet')?.addEventListener('click', () => {
    if (navigator.vibrate) navigator.vibrate(15);
    openMoreSheet();
  });
  document.getElementById('close-more-sheet')?.addEventListener('click', closeMoreSheet);
  document.getElementById('more-sheet-overlay')?.addEventListener('click', closeMoreSheet);

  // Sidebar Hafezi Direct Link
  document.getElementById('nav-hafezi-quran')?.addEventListener('click', (e) => {
    e.preventDefault();
    navigateTo('hafezi');
    renderHafeziPage(currentHafeziPage);
    elements.sidebar?.classList.remove('open');
    elements.sidebarOverlay?.classList.add('hidden');
  });

  // Hafezi Reader Controls
  document.getElementById('hafezi-view-text')?.addEventListener('click', () => {
    hafeziViewMode = 'text';
    updateHafeziButtons();
    renderHafeziPage(currentHafeziPage);
  });

  document.getElementById('hafezi-view-image')?.addEventListener('click', () => {
    hafeziViewMode = 'image';
    updateHafeziButtons();
    renderHafeziPage(currentHafeziPage);
  });

  document.getElementById('hafezi-prev')?.addEventListener('click', () => {
    if (currentHafeziPage > 1) {
      currentHafeziPage--;
      renderHafeziPage(currentHafeziPage);
    }
  });

  document.getElementById('hafezi-next')?.addEventListener('click', () => {
    if (currentHafeziPage < 604) {
      currentHafeziPage++;
      renderHafeziPage(currentHafeziPage);
    }
  });

  document.getElementById('hafezi-go-btn')?.addEventListener('click', () => {
    const inputEl = document.getElementById('hafezi-page-input');
    const page = inputEl ? parseInt(inputEl.value) : 0;
    if (page >= 1 && page <= 604) {
      currentHafeziPage = page;
      renderHafeziPage(currentHafeziPage);
    }
  });

  // Mobile Menu
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');

  mobileMenuBtn?.addEventListener('click', () => {
    elements.sidebar?.classList.add('open');
    elements.sidebarOverlay?.classList.remove('hidden');
  });

  elements.sidebarOverlay?.addEventListener('click', () => {
    elements.sidebar?.classList.remove('open');
    elements.sidebarOverlay?.classList.add('hidden');
  });

  // Theme Toggle
  elements.themeToggle?.addEventListener('click', toggleTheme);
  document.getElementById('settings-dark-mode')?.addEventListener('click', toggleTheme);

  // Font Size
  elements.fontSizeSlider?.addEventListener('input', (e) => {
    state.settings.fontSize = e.target.value;
    if (elements.fontSizeVal) elements.fontSizeVal.textContent = `${e.target.value}px`;
    localStorage.setItem('fontSize', e.target.value);
    applySettings();
  });

  // Font Style
  document.querySelectorAll('.font-choice').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.font-choice').forEach(b => b.classList.remove('active', 'border-emerald-600', 'bg-emerald-50', 'text-emerald-900'));
      btn.classList.add('active', 'border-emerald-600', 'bg-emerald-50', 'text-emerald-900');
      state.settings.fontStyle = btn.textContent;
      localStorage.setItem('fontStyle', state.settings.fontStyle);
      applySettings();
    });
  });

  // Language Choice
  document.querySelectorAll('.lang-choice').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.lang-choice').forEach(b => b.classList.remove('active', 'bg-emerald-600', 'text-white'));
      btn.classList.add('active', 'bg-emerald-600', 'text-white');
      state.settings.language = btn.textContent;
      localStorage.setItem('language', state.settings.language);
      // Re-render current view if needed
      if (state.currentSection === 'surah-detail') openSurah(state.lastRead.surahId);
    });
  });

  // Search
  elements.globalSearch?.addEventListener('input', (e) => handleSearch(e.target.value));
  elements.hadithSearch?.addEventListener('input', (e) => handleSearch(e.target.value));
  elements.duaSearch?.addEventListener('input', (e) => handleSearch(e.target.value));

  // Audio Controls
  elements.playPauseBtn?.addEventListener('click', toggleAudio);
  elements.mainAudio?.addEventListener('timeupdate', updateAudioProgress);
  elements.mainAudio?.addEventListener('ended', handleAudioEnded);
  
  document.getElementById('audio-close')?.addEventListener('click', () => {
    elements.audioPlayer?.classList.add('hidden');
    state.audio.isPlaying = false;
    elements.mainAudio?.pause();
  });

  // Dedicated Tasbih Controls
  document.getElementById('tasbih-main-tap-btn')?.addEventListener('click', handleTasbihTap);
  document.getElementById('tasbih-reset-btn')?.addEventListener('click', () => {
    tasbihState.count = 0;
    localStorage.setItem('tasbih_count', '0');
    renderTasbihUI();
    showToast('কাউন্টার রিসেট করা হয়েছে।');
  });

  document.querySelectorAll('.tasbih-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tasbih-preset-btn').forEach(b => {
        b.classList.remove('active', 'bg-emerald-600', 'text-white', 'shadow-sm');
        b.classList.add('bg-white', 'dark:bg-stone-800', 'text-stone-700', 'dark:text-stone-200');
      });
      btn.classList.add('active', 'bg-emerald-600', 'text-white', 'shadow-sm');
      btn.classList.remove('bg-white', 'dark:bg-stone-800', 'text-stone-700', 'dark:text-stone-200');

      tasbihState.dhikrArabic = btn.dataset.dhikr;
      tasbihState.dhikrMeaning = btn.dataset.meaning;
      tasbihState.target = parseInt(btn.dataset.target) || 33;
      tasbihState.count = 0;

      localStorage.setItem('tasbih_dhikr_ar', tasbihState.dhikrArabic);
      localStorage.setItem('tasbih_dhikr_bn', tasbihState.dhikrMeaning);
      localStorage.setItem('tasbih_target', tasbihState.target);
      localStorage.setItem('tasbih_count', '0');

      renderTasbihUI();
    });
  });

  document.getElementById('tasbih-sound-toggle')?.addEventListener('click', () => {
    tasbihState.sound = !tasbihState.sound;
    localStorage.setItem('tasbih_sound', tasbihState.sound);
    renderTasbihUI();
    showToast(tasbihState.sound ? 'শব্দ চালু করা হয়েছে' : 'শব্দ বন্ধ করা হয়েছে');
  });

  document.getElementById('tasbih-vibrate-toggle')?.addEventListener('click', () => {
    tasbihState.vibrate = !tasbihState.vibrate;
    localStorage.setItem('tasbih_vibrate', tasbihState.vibrate);
    renderTasbihUI();
    showToast(tasbihState.vibrate ? 'ভাইব্রেশন চালু করা হয়েছে' : 'ভাইব্রেশন বন্ধ করা হয়েছে');
  });

  // Dedicated Qibla Controls
  document.getElementById('qibla-manual-slider')?.addEventListener('input', (e) => {
    const val = parseInt(e.target.value) || 0;
    const dial = document.getElementById('qibla-compass-dial');
    if (dial) dial.style.transform = `rotate(${-val}deg)`;
  });

  // Device orientation for real compass
  if (typeof window !== 'undefined' && window.DeviceOrientationEvent) {
    window.addEventListener('deviceorientation', (e) => {
      let heading = e.webkitCompassHeading || (360 - e.alpha);
      if (heading != null && !isNaN(heading)) {
        const dial = document.getElementById('qibla-compass-dial');
        if (dial) dial.style.transform = `rotate(${-heading}deg)`;
      }
    });
  }

  // Search Bar Modal Controls
  const searchBar = document.getElementById('quick-search-bar');
  const searchInput = document.getElementById('global-search');
  document.getElementById('search-modal-trigger')?.addEventListener('click', () => {
    if (searchBar) {
      searchBar.classList.toggle('hidden');
      if (!searchBar.classList.contains('hidden')) {
        searchInput?.focus();
      }
    }
  });
  document.getElementById('close-search-btn')?.addEventListener('click', () => {
    if (searchBar) searchBar.classList.add('hidden');
    if (searchInput) searchInput.value = '';
    handleSearch('');
  });

  // Daily Ayah Audio Play
  document.getElementById('daily-ayah-play')?.addEventListener('click', () => {
    playAyah(1, 1);
  });

  // Hero Continue Reading Button
  document.getElementById('hero-continue-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openSurah(state.lastRead.surahId);
  });

  // Surah Settings Button
  document.getElementById('surah-settings-btn')?.addEventListener('click', () => {
    navigateTo('settings');
  });

  // Audio Seekbar Tap to Seek
  const audioProgressContainer = elements.audioProgress?.parentElement;
  audioProgressContainer?.addEventListener('click', (e) => {
    const rect = audioProgressContainer.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const pct = Math.max(0, Math.min(1, clickX / rect.width));
    if (elements.mainAudio && !isNaN(elements.mainAudio.duration)) {
      elements.mainAudio.currentTime = pct * elements.mainAudio.duration;
    }
  });

  // Back button in Surah Detail
  document.getElementById('back-to-surahs')?.addEventListener('click', () => navigateTo('quran'));

  document.getElementById('play-full-surah')?.addEventListener('click', () => {
    // Find the first ayah in the current view
    const firstAyah = document.querySelector('.ayah-card, .hafezi-ayah');
    if (firstAyah) {
      if (firstAyah.classList.contains('hafezi-ayah')) {
        // For Hafezi mode, we need to extract surah number from onclick or data
        // Actually, let's just use state.currentViewData if we save it, 
        // OR just simulate a click on the first ayah.
        firstAyah.click();
      } else {
        // Standard mode cards usually have play buttons as children
        const playBtn = firstAyah.querySelector('button[onclick*="playAyah"]');
        if (playBtn) playBtn.click();
        else {
          // Fallback check data-ayah-id
          const ayahId = parseInt(firstAyah.dataset.ayahId);
          // We need surahId. If we are in surah detail, we can get it from state.lastRead
          playAyah(state.lastRead.surahId, ayahId);
        }
      }
    }
  });

  // Jump to Ayah
  document.getElementById('jump-to-ayah-btn')?.addEventListener('click', () => {
    const ayahId = parseInt(document.getElementById('jump-to-ayah-input').value);
    if (ayahId) {
      const ayahEl = document.querySelector(`.ayah-card[data-ayah-id="${ayahId}"]`);
      if (ayahEl) {
        ayahEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        ayahEl.classList.add('ring-2', 'ring-emerald-500');
        setTimeout(() => ayahEl.classList.remove('ring-2', 'ring-emerald-500'), 2000);
      } else {
        showToast('Ayah not found in this Surah.');
      }
    }
  });

  // Last Read Jump
  elements.jumpToLastBtn?.addEventListener('click', () => openSurah(state.lastRead.surahId));

  // Hafezi Toggle In Quran Section
  const hafeziToggle = document.getElementById('quran-hafezi-toggle');
  hafeziToggle?.addEventListener('click', () => {
    state.settings.hafeziMode = !state.settings.hafeziMode;
    localStorage.setItem('hafeziMode', state.settings.hafeziMode);
    applySettings();
    showToast(`Hafezi Mode ${state.settings.hafeziMode ? 'Enabled' : 'Disabled'}`);
    
    // Refresh current view if we are looking at surah/juz/page
    if (state.viewContext.type === 'surah') openSurah(state.viewContext.id);
    else if (state.viewContext.type === 'juz') openJuz(state.viewContext.id);
    else if (state.viewContext.type === 'page') openPage(state.viewContext.id);
  });

  // Hadith Categories
  document.querySelectorAll('.hadith-cat').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.hadith-cat').forEach(b => b.classList.remove('active', 'bg-emerald-600', 'text-white'));
      btn.classList.add('active', 'bg-emerald-600', 'text-white');
      const category = btn.textContent;
      renderHadiths(category === 'All' ? null : category);
    });
  });

  // Favorite Tabs
  document.querySelectorAll('.fav-tab').forEach(tab => {
    tab.addEventListener('click', (e) => {
      document.querySelectorAll('.fav-tab').forEach(t => t.classList.remove('active', 'border-emerald-600', 'text-emerald-700'));
      tab.classList.add('active', 'border-emerald-600', 'text-emerald-700');
      renderFavorites(tab.textContent.toLowerCase());
    });
  });

  // Tasbeeh Logic
  let tasbeehCount = 0;
  const tasbeehDisplay = document.getElementById('tasbeeh-display');
  document.getElementById('tasbeeh-increment')?.addEventListener('click', () => {
    tasbeehCount++;
    if (tasbeehDisplay) tasbeehDisplay.textContent = tasbeehCount.toString().padStart(2, '0');
    if (navigator.vibrate) navigator.vibrate(50);
  });
  document.getElementById('tasbeeh-reset')?.addEventListener('click', () => {
    tasbeehCount = 0;
    if (tasbeehDisplay) tasbeehDisplay.textContent = '00';
  });

  // Word-by-word Toggle
  document.getElementById('settings-word-by-word')?.addEventListener('click', () => {
    state.settings.wordByWord = !state.settings.wordByWord;
    localStorage.setItem('wordByWord', state.settings.wordByWord);
    applySettings();
    if (state.currentSection === 'surah-detail') {
      if (state.viewContext.type === 'surah') openSurah(state.viewContext.id);
      else if (state.viewContext.type === 'juz') openJuz(state.viewContext.id);
    }
  });

  // Hafezi Mode Toggle Settings
  document.getElementById('settings-hafezi-mode')?.addEventListener('click', () => {
    state.settings.hafeziMode = !state.settings.hafeziMode;
    localStorage.setItem('hafeziMode', state.settings.hafeziMode);
    applySettings();
    if (state.currentSection === 'surah-detail') {
      if (state.viewContext.type === 'surah') openSurah(state.viewContext.id);
      else if (state.viewContext.type === 'juz') openJuz(state.viewContext.id);
      else if (state.viewContext.type === 'page') openPage(state.viewContext.id);
    }
  });

  // Reciter Selection
  const reciterSelect = document.getElementById('reciter-select');
  if (reciterSelect) {
    reciterSelect.value = state.settings.reciter;
    reciterSelect.addEventListener('change', (e) => {
      state.settings.reciter = e.target.value;
      localStorage.setItem('reciter', e.target.value);
    });
  }

  // Zakat Calculator
  document.getElementById('calculate-zakat-btn')?.addEventListener('click', () => {
    const cash = parseFloat(document.getElementById('zakat-cash')?.value) || 0;
    const gold = parseFloat(document.getElementById('zakat-gold')?.value) || 0;
    const invest = parseFloat(document.getElementById('zakat-invest')?.value) || 0;
    const total = cash + gold + invest;
    const zakat = total * 0.025;
    const resultFormatted = '৳ ' + zakat.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const resultEl = document.getElementById('zakat-result');
    if (resultEl) {
      resultEl.textContent = resultFormatted;
    }
    showToast(`মোট প্রদেয় যাকাত: ${resultFormatted}`);
  });

  // Juz/Surah View Toggle
  document.getElementById('view-surah-list')?.addEventListener('click', () => {
    document.getElementById('view-surah-list').classList.add('bg-emerald-600', 'text-white');
    document.getElementById('view-surah-list').classList.remove('text-stone-500');
    document.getElementById('view-juz-list').classList.remove('bg-emerald-600', 'text-white');
    document.getElementById('view-juz-list').classList.add('text-stone-500');
    document.getElementById('view-page-list').classList.remove('bg-emerald-600', 'text-white');
    document.getElementById('view-page-list').classList.add('text-stone-500');
    document.getElementById('surah-list-container').classList.remove('hidden');
    document.getElementById('juz-list-container').classList.add('hidden');
    document.getElementById('page-list-container').classList.add('hidden');
    renderSurahList();
  });

  document.getElementById('view-juz-list')?.addEventListener('click', () => {
    document.getElementById('view-juz-list').classList.add('bg-emerald-600', 'text-white');
    document.getElementById('view-juz-list').classList.remove('text-stone-500');
    document.getElementById('view-surah-list').classList.remove('bg-emerald-600', 'text-white');
    document.getElementById('view-surah-list').classList.add('text-stone-500');
    document.getElementById('view-page-list').classList.remove('bg-emerald-600', 'text-white');
    document.getElementById('view-page-list').classList.add('text-stone-500');
    document.getElementById('surah-list-container').classList.add('hidden');
    document.getElementById('juz-list-container').classList.remove('hidden');
    document.getElementById('page-list-container').classList.add('hidden');
    renderJuzList();
  });

  document.getElementById('view-page-list')?.addEventListener('click', () => {
    document.getElementById('view-page-list').classList.add('bg-emerald-600', 'text-white');
    document.getElementById('view-page-list').classList.remove('text-stone-500');
    document.getElementById('view-surah-list').classList.remove('bg-emerald-600', 'text-white');
    document.getElementById('view-surah-list').classList.add('text-stone-500');
    document.getElementById('view-juz-list').classList.remove('bg-emerald-600', 'text-white');
    document.getElementById('view-juz-list').classList.add('text-stone-500');
    document.getElementById('surah-list-container').classList.add('hidden');
    document.getElementById('juz-list-container').classList.add('hidden');
    document.getElementById('page-list-container').classList.remove('hidden');
    renderPageList();
  });

  // Audio Repeat
  const repeatBtn = document.getElementById('audio-repeat');
  repeatBtn?.addEventListener('click', () => {
    state.audio.repeat = !state.audio.repeat;
    repeatBtn.classList.toggle('text-emerald-600', state.audio.repeat);
    repeatBtn.classList.toggle('text-stone-400', !state.audio.repeat);
  });

  // Audio Next/Prev
  document.getElementById('audio-next')?.addEventListener('click', () => {
    if (state.audio.currentAyah) {
      const { surahId, ayahId } = state.audio.currentAyah;
      const surahInfo = state.quranData.surahs.find(s => s.number === surahId);
      if (surahInfo && ayahId < surahInfo.numberOfAyahs) {
        playAyah(surahId, ayahId + 1);
      }
    }
  });

  document.getElementById('audio-prev')?.addEventListener('click', () => {
    if (state.audio.currentAyah) {
      const { surahId, ayahId } = state.audio.currentAyah;
      if (ayahId > 1) {
        playAyah(surahId, ayahId - 1);
      }
    }
  });

  // Manual Location
  document.getElementById('set-location-btn')?.addEventListener('click', async () => {
    const cityInput = document.getElementById('manual-location-input');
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
            qibla_angle: 262 // Default for simplicity
          };
          renderPrayerTimes();
          renderDashboard();
          cityInput.value = '';
          showToast(`Location set to ${city}`);
        } else {
          showToast('City not found. Please try another name.');
        }
      } catch (err) {
        showToast('Error setting location. Please check your connection.');
      }
    }
  });

  // Prayer Alerts Listeners
  elements.prayerAlertToggle?.addEventListener('click', () => {
    state.settings.prayerAlerts.enabled = !state.settings.prayerAlerts.enabled;
    localStorage.setItem('prayerAlerts', JSON.stringify(state.settings.prayerAlerts));
    applySettings();
    if (state.settings.prayerAlerts.enabled) {
      // Request notification permission
      if (Notification.permission === 'default') {
        Notification.requestPermission();
      }
      showToast('Prayer alerts enabled!');
    }
  });

  elements.alertSoundSelect?.addEventListener('change', (e) => {
    state.settings.prayerAlerts.sound = e.target.value;
    localStorage.setItem('prayerAlerts', JSON.stringify(state.settings.prayerAlerts));
    // Play a preview
    playAlertSound(e.target.value);
  });

  elements.alertDelayInput?.addEventListener('change', (e) => {
    state.settings.prayerAlerts.delay = parseInt(e.target.value) || 0;
    localStorage.setItem('prayerAlerts', JSON.stringify(state.settings.prayerAlerts));
  });
}

function updateLocationStatus(text, color) {
  const statusEl = document.getElementById('location-status');
  if (statusEl) {
    statusEl.textContent = text;
    statusEl.className = 'text-[10px] font-bold px-2.5 py-1.5 rounded-xl bg-white/20 text-white border border-white/20 tracking-wider backdrop-blur-sm shadow-sm';
  }
}

// --- Rendering Functions ---

const PRAYER_NAMES_BN = {
  Fajr: 'ফজর',
  Sunrise: 'সূর্যোদয়',
  Dhuhr: 'যোহর',
  Asr: 'আসর',
  Maghrib: 'মাগরিব',
  Isha: 'ইশা'
};

function renderDashboard() {
  if (!state.prayerData) return;
  
  const miniPrayer = document.getElementById('mini-prayer-times');
  if (miniPrayer) {
    miniPrayer.innerHTML = '';
    
    const times = state.prayerData.times;
    const now = new Date();
    const currentTime = now.getHours() * 60 + now.getMinutes();
    
    let nextPrayerName = 'Fajr';
    let minDiff = Infinity;

    Object.entries(times).forEach(([name, time]) => {
      const [hours, minutes] = time.split(':').map(Number);
      const prayerTime = hours * 60 + minutes;
      let diff = prayerTime - currentTime;
      
      if (diff > 0 && diff < minDiff) {
        minDiff = diff;
        nextPrayerName = name;
      }
    });

    Object.entries(times).forEach(([name, time]) => {
      const isNext = name === nextPrayerName;
      const card = document.createElement('div');
      card.className = `flex-shrink-0 w-28 p-3 rounded-2xl ${isNext ? 'bg-gradient-to-b from-emerald-600 to-teal-700 text-white shadow-lg shadow-emerald-700/25 ring-2 ring-emerald-400' : 'bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 text-stone-700 dark:text-stone-300'} text-center space-y-1 transition-all active:scale-95 cursor-pointer`;
      card.onclick = () => navigateTo('prayer');
      card.innerHTML = `
        <div class="text-xl">${getPrayerIcon(name)}</div>
        <div class="text-xs font-bold">${PRAYER_NAMES_BN[name] || name}</div>
        <div class="text-xs font-black ${isNext ? 'text-white' : 'text-emerald-700 dark:text-emerald-400'}">${format12h(time)}</div>
        ${isNext ? '<div class="text-[9px] font-black uppercase tracking-wider bg-white/20 py-0.5 rounded-full mt-1">পরবর্তী</div>' : ''}
      `;
      miniPrayer.appendChild(card);
    });
  }

  // Live Next Prayer Countdown
  updateNextPrayerCountdown();

  // Update Last Read text in hero card & header
  const heroLastRead = document.getElementById('hero-last-read-label');
  if (heroLastRead) heroLastRead.textContent = state.lastRead.surahName;
  if (elements.jumpToLastBtn) elements.jumpToLastBtn.textContent = state.lastRead.surahName;

  // Update Reading Progress on Dashboard
  renderReadingProgress();

  // Update Prayer Alert UI
  if (elements.prayerAlertToggle) {
    const dot = elements.prayerAlertToggle.querySelector('.dot');
    elements.prayerAlertToggle.classList.toggle('bg-emerald-600', state.settings.prayerAlerts.enabled);
    elements.prayerAlertToggle.classList.toggle('bg-stone-200', !state.settings.prayerAlerts.enabled);
    if (dot) dot.style.left = state.settings.prayerAlerts.enabled ? '26px' : '4px';
  }
  if (elements.alertSoundSelect) elements.alertSoundSelect.value = state.settings.prayerAlerts.sound;
  if (elements.alertDelayInput) elements.alertDelayInput.value = state.settings.prayerAlerts.delay;

  // Render Daily Ayah & Hadith
  renderDailyAyah();
  renderDailyHadith();
}

function updateNextPrayerCountdown() {
  const countdownEl = document.getElementById('hero-countdown-text');
  if (!countdownEl || !state.prayerData?.times) return;

  const times = state.prayerData.times;
  const now = new Date();
  const currentSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

  let nextPrayer = null;
  let minDiffSec = Infinity;

  Object.entries(times).forEach(([name, time]) => {
    const [h, m] = time.split(':').map(Number);
    const prayerSec = h * 3600 + m * 60;
    const diff = prayerSec - currentSec;
    if (diff > 0 && diff < minDiffSec) {
      minDiffSec = diff;
      nextPrayer = { name, time, diff };
    }
  });

  // If after Isha, next prayer is Fajr tomorrow
  if (!nextPrayer && times.Fajr) {
    const [h, m] = times.Fajr.split(':').map(Number);
    const fajrSecTomorrow = 24 * 3600 + (h * 3600 + m * 60);
    const diff = fajrSecTomorrow - currentSec;
    nextPrayer = { name: 'Fajr', time: times.Fajr, diff };
  }

  if (nextPrayer) {
    const hours = Math.floor(nextPrayer.diff / 3600);
    const minutes = Math.floor((nextPrayer.diff % 3600) / 60);
    const seconds = nextPrayer.diff % 60;
    const bnName = PRAYER_NAMES_BN[nextPrayer.name] || nextPrayer.name;
    const formattedTime = format12h(nextPrayer.time);
    
    let timeStr = '';
    if (hours > 0) timeStr += `${hours} ঘ: `;
    timeStr += `${minutes} মি: ${seconds} সে:`;

    countdownEl.textContent = `পরবর্তী: ${bnName} (${formattedTime}) • বাকি ${timeStr}`;
  }
}

function updateQiblaCompass() {
  const compass = document.getElementById('qibla-compass');
  if (compass && state.prayerData) {
    compass.style.transform = `rotate(${state.prayerData.qibla_angle}deg)`;
  }
  renderQiblaUI();
}

// --- Digital Tasbih State & Logic ---
const tasbihState = {
  count: parseInt(localStorage.getItem('tasbih_count')) || 0,
  target: parseInt(localStorage.getItem('tasbih_target')) || 33,
  lap: parseInt(localStorage.getItem('tasbih_lap')) || 0,
  total: parseInt(localStorage.getItem('tasbih_total')) || 0,
  dhikrArabic: localStorage.getItem('tasbih_dhikr_ar') || 'سُبْحَانَ اللَّهِ',
  dhikrMeaning: localStorage.getItem('tasbih_dhikr_bn') || 'সুবহানাল্লাহ (আল্লাহ অতি পবিত্র)',
  sound: localStorage.getItem('tasbih_sound') !== 'false',
  vibrate: localStorage.getItem('tasbih_vibrate') !== 'false'
};

function renderTasbihUI() {
  const countEl = document.getElementById('tasbih-count-num');
  const targetEl = document.getElementById('tasbih-target-num');
  const lapEl = document.getElementById('tasbih-lap-num');
  const totalEl = document.getElementById('tasbih-total-num');
  const arabicEl = document.getElementById('tasbih-current-arabic');
  const meaningEl = document.getElementById('tasbih-current-meaning');
  const circleEl = document.getElementById('tasbih-progress-circle');

  if (countEl) countEl.textContent = tasbihState.count;
  if (targetEl) targetEl.textContent = tasbihState.target === 0 ? 'অসীম' : tasbihState.target;
  if (lapEl) lapEl.textContent = tasbihState.lap;
  if (totalEl) totalEl.textContent = tasbihState.total;
  if (arabicEl) arabicEl.textContent = tasbihState.dhikrArabic;
  if (meaningEl) meaningEl.textContent = tasbihState.dhikrMeaning;

  // Progress circle
  if (circleEl) {
    const circumference = 276.46;
    if (tasbihState.target > 0) {
      const progress = Math.min(1, tasbihState.count / tasbihState.target);
      circleEl.style.strokeDashoffset = circumference - (circumference * progress);
    } else {
      circleEl.style.strokeDashoffset = '0';
    }
  }

  // Sound & Vibrate toggle icons
  const soundIcon = document.getElementById('tasbih-sound-icon');
  if (soundIcon) soundIcon.textContent = tasbihState.sound ? '🔊' : '🔇';
  const vibrateIcon = document.getElementById('tasbih-vibrate-icon');
  if (vibrateIcon) vibrateIcon.textContent = tasbihState.vibrate ? '📳' : '📴';
}

function handleTasbihTap() {
  tasbihState.count++;
  tasbihState.total++;

  if (tasbihState.vibrate && navigator.vibrate) {
    navigator.vibrate(35);
  }

  if (tasbihState.sound) {
    playBeepSound();
  }

  if (tasbihState.target > 0 && tasbihState.count >= tasbihState.target) {
    tasbihState.lap++;
    tasbihState.count = 0;
    if (tasbihState.vibrate && navigator.vibrate) {
      navigator.vibrate([60, 40, 60]);
    }
    showToast('মাশাআল্লাহ! ১টি পূর্ণ চক্র সম্পন্ন হয়েছে।');
  }

  localStorage.setItem('tasbih_count', tasbihState.count);
  localStorage.setItem('tasbih_lap', tasbihState.lap);
  localStorage.setItem('tasbih_total', tasbihState.total);

  renderTasbihUI();
}

function playBeepSound() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(650, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.04);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.04);
  } catch (e) {}
}

// --- Dedicated Qibla Compass Logic ---
function renderQiblaUI() {
  if (!state.prayerData) return;
  const angle = Math.round(state.prayerData.qibla_angle || 262);
  const angleDisplay = document.getElementById('qibla-angle-display');
  if (angleDisplay) {
    angleDisplay.textContent = `${angle}° ${getCompassDirection(angle)}`;
  }
  const needle = document.getElementById('qibla-needle');
  if (needle) {
    needle.style.transform = `rotate(${angle}deg)`;
  }
}

function getCompassDirection(deg) {
  const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const index = Math.round(deg / 22.5) % 16;
  return directions[index];
}

async function renderHijriDate() {
  const hijriEl = document.getElementById('hijri-date');
  if (!hijriEl) return;
  try {
    const res = await fetch('https://api.aladhan.com/v1/gToH');
    const data = await res.json();
    if (data.code === 200) {
      const h = data.data.hijri;
      hijriEl.textContent = `${h.day} ${h.month.en} ${h.year} AH`;
    }
  } catch (e) {
    hijriEl.textContent = 'Islamic Date Unavailable';
  }
}

function renderJuzList() {
  const container = document.getElementById('juz-list-container');
  if (!container) return;
  container.innerHTML = '';
  for (let i = 1; i <= 30; i++) {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-3xl border border-stone-100 ring-1 ring-stone-200/50 hover:ring-emerald-500 hover:shadow-2xl hover:-translate-y-1 transition-all cursor-pointer group relative overflow-hidden';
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
  const container = document.getElementById('page-list-container');
  if (!container) return;
  container.innerHTML = '';
  for (let i = 1; i <= 604; i++) {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-2xl border border-stone-100 ring-1 ring-stone-200/50 hover:ring-emerald-500 hover:shadow-2xl hover:-translate-y-1 transition-all cursor-pointer text-center group relative overflow-hidden';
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

window.openPage = async function openPage(pageNumber) {
  state.viewContext = { type: 'page', id: pageNumber };
  const container = document.getElementById('ayahs-container');
  if (!container) return;
  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400">Loading Page Ayahs...</p></div>';
  
  navigateTo('surah-detail');
  const nameEl = document.getElementById('detail-surah-name');
  if (nameEl) nameEl.textContent = `Page ${pageNumber}`;
  const infoEl = document.getElementById('detail-surah-info');
  if (infoEl) infoEl.textContent = 'Hafezi Style Reading';

  try {
    const edition = state.settings.hafeziMode ? 'ar.indopak' : 'quran-uthmani';
    const res = await fetch(`https://api.alquran.cloud/v1/page/${pageNumber}/${edition}`);
    const data = await res.json();
    const ayahs = data.data.ayahs;

    container.innerHTML = '';
    
    const pageDiv = document.createElement('div');
    pageDiv.className = 'quran-page p-6 sm:p-12 md:p-16 rounded-3xl space-y-10 max-w-4xl mx-auto relative overflow-hidden';
    
    const border = document.createElement('div');
    border.className = 'quran-page-border';
    pageDiv.appendChild(border);

    const innerBorder = document.createElement('div');
    innerBorder.className = 'quran-page-inner-border';
    pageDiv.appendChild(innerBorder);

    let pageContent = '';
    ayahs.forEach(ayah => {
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
    
    // Add pagination buttons
    const pagination = document.createElement('div');
    pagination.className = 'flex justify-between items-center mt-8 max-w-4xl mx-auto gap-4 px-4';
    pagination.innerHTML = `
      <button class="flex-1 py-3 bg-white border border-stone-200 rounded-2xl font-bold text-stone-600 hover:bg-stone-50 active:scale-95 transition-all text-sm sm:text-base ${pageNumber === 1 ? 'invisible' : ''}" onclick="openPage(${pageNumber - 1})">
        <span class="sm:hidden">← Previous</span>
        <span class="hidden sm:inline">← Previous Page</span>
      </button>
      <button class="flex-1 py-3 bg-white border border-stone-200 rounded-2xl font-bold text-stone-600 hover:bg-stone-50 active:scale-95 transition-all text-sm sm:text-base ${pageNumber === 604 ? 'invisible' : ''}" onclick="openPage(${pageNumber + 1})">
        <span class="sm:hidden">Next →</span>
        <span class="hidden sm:inline">Next Page →</span>
      </button>
    `;
    container.appendChild(pagination);

  } catch (err) {
    container.innerHTML = '<p class="text-center text-red-500">Failed to load Page.</p>';
  }
}

window.openJuz = async function openJuz(juzId) {
  state.viewContext = { type: 'juz', id: juzId };
  const container = document.getElementById('ayahs-container');
  if (!container) return;
  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400">Loading Juz Ayahs...</p></div>';
  
  navigateTo('surah-detail');
  const nameEl = document.getElementById('detail-surah-name');
  if (nameEl) nameEl.textContent = `Juz ${juzId}`;
  const infoEl = document.getElementById('detail-surah-info');
  if (infoEl) infoEl.textContent = 'Complete Juz Reading';

  try {
    const edition = state.settings.hafeziMode ? 'ar.indopak' : 'quran-uthmani';
    const res = await fetch(`https://api.alquran.cloud/v1/juz/${juzId}/${edition}`);
    const data = await res.json();
    const ayahs = data.data.ayahs;

    container.innerHTML = '';
    
    if (state.settings.hafeziMode) {
      // Group by page
      const ayahsByPage = {};
      ayahs.forEach(ayah => {
        const page = ayah.page;
        if (!ayahsByPage[page]) ayahsByPage[page] = [];
        ayahsByPage[page].push(ayah);
      });

      Object.keys(ayahsByPage).forEach(page => {
        const pageDiv = document.createElement('div');
        pageDiv.className = 'quran-page p-6 sm:p-12 md:p-16 rounded-3xl space-y-10 max-w-4xl mx-auto relative overflow-hidden mb-12';
        
        const border = document.createElement('div');
        border.className = 'quran-page-border';
        pageDiv.appendChild(border);

        const innerBorder = document.createElement('div');
        innerBorder.className = 'quran-page-inner-border';
        pageDiv.appendChild(innerBorder);

        let pageContent = '';
        ayahsByPage[page].forEach(ayah => {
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
      ayahs.forEach(ayah => {
        const ayahDiv = document.createElement('div');
        ayahDiv.className = 'ayah-card bg-white p-5 sm:p-8 rounded-3xl border border-stone-100 shadow-sm space-y-4 sm:space-y-6';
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
}

async function renderDailyAyah() {
  const dailyAyahContent = document.getElementById('daily-ayah-content');
  if (!dailyAyahContent) return;

  try {
    const res = await fetch('https://api.alquran.cloud/v1/ayah/random/editions/quran-uthmani,en.sahih,bn.bengali');
    const data = await res.json();
    const uthmani = data.data[0];
    const english = data.data[1];
    const bengali = data.data[2];

    dailyAyahContent.innerHTML = `
      <div class="space-y-6 cursor-pointer" onclick="openSurah(${uthmani.surah.number})">
        <p class="text-2xl sm:text-3xl font-arabic text-right leading-[1.8] text-stone-800" dir="rtl">${uthmani.text}</p>
        <p class="text-stone-600 italic text-sm sm:text-base border-l-4 border-emerald-500 pl-4 py-1 bg-emerald-50/30 rounded-r-xl">"${state.settings.language === 'English' ? english.text : bengali.text}"</p>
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
  const dailyHadithContent = document.getElementById('daily-hadith-content');
  if (dailyHadithContent) {
    dailyHadithContent.innerHTML = `
      <p class="text-stone-700 leading-relaxed text-sm sm:text-base italic">"${state.settings.language === 'English' ? randomHadith.text_en : randomHadith.text_bn}"</p>
      <div class="text-[10px] uppercase tracking-widest text-stone-400 font-bold bg-stone-50 px-3 py-1.5 rounded-lg inline-block">— ${randomHadith.reference}</div>
    `;
  }
}

function format12h(time24) {
  const [hours, minutes] = time24.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const h = hours % 12 || 12;
  return `${h}:${minutes.toString().padStart(2, '0')} ${period}`;
}

function renderSurahList() {
  const container = document.getElementById('surah-list-container');
  if (!state.quranData || !container) return;
  
  container.innerHTML = '';
  state.quranData.surahs.forEach(surah => {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-[2rem] border border-stone-200/60 shadow-sm hover:shadow-xl hover:border-emerald-500/30 transition-all cursor-pointer group active:scale-[0.98]';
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

window.openSurah = async function openSurah(surahId) {
  state.viewContext = { type: 'surah', id: surahId };
  if (!state.quranData || !state.quranData.surahs) return;
  const surahInfo = state.quranData.surahs.find(s => s.number === surahId);
  if (!surahInfo) return;

  // Show loading in container
  const container = document.getElementById('ayahs-container');
  if (!container) return;
  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400">Loading Ayahs...</p></div>';
  
  navigateTo('surah-detail');
  const nameEl = document.getElementById('detail-surah-name');
  if (nameEl) nameEl.textContent = surahInfo.englishName;
  const infoEl = document.getElementById('detail-surah-info');
  if (infoEl) infoEl.textContent = `${surahInfo.revelationType} • ${surahInfo.numberOfAyahs} Ayahs`;

  try {
    // Fetch Ayahs with translations (Uthmani/Indopak, English, Bengali)
    const edition = state.settings.hafeziMode ? 'ar.indopak' : 'quran-uthmani';
    const res = await fetch(`https://api.alquran.cloud/v1/surah/${surahId}/editions/${edition},en.sahih,bn.bengali`);
    const data = await res.json();
    
    const arabic = data.data[0].ayahs;
    const english = data.data[1].ayahs;
    const bengali = data.data[2].ayahs;

    container.innerHTML = '';
    
    if (state.settings.hafeziMode) {
      // Hafezi Mode: Group by page
      const ayahsByPage = {};
      arabic.forEach((ayah, index) => {
        const page = ayah.page;
        if (!ayahsByPage[page]) ayahsByPage[page] = [];
        ayahsByPage[page].push(ayah);
      });

      Object.keys(ayahsByPage).forEach(page => {
        const pageDiv = document.createElement('div');
        pageDiv.className = 'quran-page p-6 sm:p-12 md:p-16 rounded-3xl space-y-10 max-w-4xl mx-auto relative overflow-hidden mb-12';
        
        const border = document.createElement('div');
        border.className = 'quran-page-border';
        pageDiv.appendChild(border);

        const innerBorder = document.createElement('div');
        innerBorder.className = 'quran-page-inner-border';
        pageDiv.appendChild(innerBorder);

        let pageContent = '';
        
        // Add Bismillah if it's the start of a surah (except Fatiha/Tawbah) and it's the first page of the surah
        const firstAyahOfSurahOnThisPage = ayahsByPage[page].find(a => a.numberInSurah === 1);
        if (firstAyahOfSurahOnThisPage && surahId !== 1 && surahId !== 9) {
          pageContent += `<div class="text-center text-4xl mb-12 font-indopak text-stone-800">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
        }

        ayahsByPage[page].forEach((ayah) => {
          let cleanText = ayah.text;
          if (ayah.numberInSurah === 1 && surahId !== 1 && surahId !== 9) {
            cleanText = cleanText.replace(/^(بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ|بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيْمِ)/, '').trim();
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
      // Standard Mode: Card-based layout
      
      // Add Bismillah if not Surah Fatiha (1) or Surah Tawbah (9)
      if (surahId !== 1 && surahId !== 9) {
        const bismillahDiv = document.createElement('div');
        bismillahDiv.className = 'text-center py-8 text-4xl font-arabic text-stone-800 border-b border-stone-50 mb-8';
        bismillahDiv.textContent = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
        container.appendChild(bismillahDiv);
      }

      arabic.forEach((ayah, index) => {
        const ayahDiv = document.createElement('div');
        ayahDiv.className = 'ayah-card bg-white p-5 sm:p-8 rounded-3xl border border-stone-100 shadow-sm space-y-4 sm:space-y-6';
        ayahDiv.dataset.surahId = surahId;
        ayahDiv.dataset.ayahId = ayah.numberInSurah;
        
        // Clean up Bismillah from first ayah if it was added manually above
        let cleanText = ayah.text;
        if (index === 0 && surahId !== 1 && surahId !== 9) {
          cleanText = cleanText.replace(/^(بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ|بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيْمِ)/, '').trim();
        }

        // Word-by-word simulation
        let displayContent = '';
        if (state.settings.wordByWord) {
          const words = cleanText.split(' ');
          displayContent = words.map(word => {
            let processedWord = word;
            // Apply Tajweed to each word individually to avoid splitting tags
            processedWord = processedWord.replace(/([\u0646\u0645]\u0651)/g, '<span class="tajweed-ghunnah">$1</span>');
            processedWord = processedWord.replace(/([\u062F\u062C\u0637\u0628\u0642])/g, '<span class="tajweed-qalqalah">$1</span>');
            
            return `
              <div class="inline-flex flex-col items-center group cursor-help p-1 hover:bg-emerald-50 rounded-lg transition-colors">
                <span class="text-3xl mb-1">${processedWord}</span>
                <span class="text-[10px] text-stone-400 opacity-0 group-hover:opacity-100 transition-opacity">Translation</span>
              </div>
            `;
          }).join(' ');
        } else {
          // Standard display with Tajweed
          displayContent = cleanText;
          // Use a more robust regex that avoids matching inside HTML tags if they existed
          // and specifically targets Arabic characters to avoid matching English letters in class names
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
            <p class="text-stone-600 leading-relaxed">${state.settings.language === 'English' ? english[index].text : bengali[index].text}</p>
          </div>
        `;
        container.appendChild(ayahDiv);
      });
    }

    // Update Last Read
    state.lastRead = { surahId: surahId, surahName: surahInfo.englishName, ayahId: 1 };
    localStorage.setItem('lastRead', JSON.stringify(state.lastRead));
    elements.jumpToLastBtn.textContent = surahInfo.englishName;
    incrementReadingProgress(2);

  } catch (error) {
    container.innerHTML = `<div class="text-center py-20 text-red-500">Failed to load Ayahs. Please check your connection.</div>`;
    console.error('Error loading ayahs:', error);
  }
}

function renderHadiths(category = null) {
  const container = document.getElementById('hadith-list-container');
  if (!state.hadithData || !container) return;
  
  container.innerHTML = '';
  let hadiths = state.hadithData.collections[0].hadiths;
  
  if (category) {
    hadiths = hadiths.filter(h => 
      h.category.toLowerCase() === category.toLowerCase() || 
      h.reference.toLowerCase().includes(category.toLowerCase())
    );
  }

  hadiths.forEach(hadith => {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4';
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <span class="text-xs font-bold px-2 py-1 bg-stone-100 text-stone-500 rounded-lg uppercase tracking-wider">${hadith.category}</span>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('hadiths', ${hadith.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${hadith.text_ar}</p>
      <p class="text-stone-600 italic leading-relaxed">"${state.settings.language === 'English' ? hadith.text_en : hadith.text_bn}"</p>
      <div class="text-xs text-stone-400 font-medium">— ${hadith.reference}</div>
    `;
    container.appendChild(card);
  });
}

function renderDuas() {
  const container = document.getElementById('dua-list-container');
  if (!state.duaData || !container) return;
  
  container.innerHTML = '';
  state.duaData.duas.forEach(dua => {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4';
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <h4 class="font-bold text-stone-800">${dua.title}</h4>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('duas', ${dua.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${dua.text_ar}</p>
      <p class="text-sm text-stone-600 leading-relaxed">${state.settings.language === 'English' ? dua.text_en : dua.text_bn}</p>
    `;
    container.appendChild(card);
  });
}

function renderPrayerTimes() {
  const container = document.getElementById('full-prayer-times');
  if (!state.prayerData || !container) return;
  
  container.innerHTML = '';
  Object.entries(state.prayerData.times).forEach(([name, time]) => {
    const div = document.createElement('div');
    div.className = 'flex justify-between items-center p-4 rounded-2xl bg-stone-50 border border-stone-100';
    div.innerHTML = `
      <div class="flex items-center gap-3">
        <span class="text-xl">${getPrayerIcon(name)}</span>
        <span class="font-bold text-stone-700">${name}</span>
      </div>
      <span class="font-bold text-emerald-700">${time}</span>
    `;
    container.appendChild(div);
  });

  // Update Qibla compass
  const compass = document.getElementById('qibla-compass');
  if (compass && state.prayerData.qibla_angle) {
    compass.style.transform = `rotate(${state.prayerData.qibla_angle}deg)`;
  }
}

function getPrayerIcon(name) {
  const icons = { Fajr: '🌅', Sunrise: '☀️', Dhuhr: '☀️', Asr: '🌤️', Maghrib: '🌇', Isha: '🌙' };
  return icons[name] || '🕌';
}

// --- Audio Logic ---
window.playAyah = async function(surahId, ayahId) {
  const globalAyahId = getGlobalAyahId(surahId, ayahId);
  const realAudioUrl = `https://cdn.islamic.network/quran/audio/128/${state.settings.reciter}/${globalAyahId}.mp3`;

  state.audio.currentAyah = { surahId, ayahId };
  elements.mainAudio.src = realAudioUrl;
  
  const surah = state.quranData?.surahs?.find(s => s.number === Number(surahId));
  const surahTitle = surah ? `${surah.englishName} (${surah.name})` : `সূরা ${surahId}`;
  elements.audioTitle.textContent = `${surahTitle} • আয়াত ${ayahId}`;

  const reciterNames = {
    'ar.alafasy': 'মিশারী রশিদ আলাফাসী',
    'ar.abdulsamad': 'আব্দুল বাসিত আব্দুস সামাদ',
    'ar.minshawi': 'মুহাম্মদ সিদ্দিক আল-মিনশাবি',
    'ar.husary': 'মাহমুদ খলিল আল-হুসারী'
  };
  const subtitleEl = document.getElementById('audio-subtitle');
  if (subtitleEl) {
    subtitleEl.textContent = reciterNames[state.settings.reciter] || state.settings.reciter;
  }

  elements.audioPlayer.classList.remove('hidden');
  
  try {
    await elements.mainAudio.play();
    state.audio.isPlaying = true;
    elements.playPauseBtn.textContent = '⏸';
  } catch (error) {
    // Ignore AbortError which is caused by play() being interrupted by a new load request
    if (error.name !== 'AbortError') {
      console.error('Playback failed:', error);
    }
  }
  
  incrementReadingProgress(1);
  
  // Highlight current ayah in UI
  document.querySelectorAll('.ayah-card').forEach(card => card.classList.remove('ring-2', 'ring-emerald-500'));
  document.querySelectorAll('.hafezi-ayah').forEach(span => span.classList.remove('text-emerald-600', 'font-bold', 'bg-emerald-50'));
  
  const currentCard = document.querySelector(`.ayah-card[data-surah-id="${surahId}"][data-ayah-id="${ayahId}"]`);
  const currentHafezi = document.querySelector(`.hafezi-ayah[data-surah-id="${surahId}"][data-ayah-id="${ayahId}"]`);

  if (currentCard) {
    currentCard.classList.add('ring-2', 'ring-emerald-500');
    if (state.audio.isPlaying) currentCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (currentHafezi) {
    currentHafezi.classList.add('text-emerald-600', 'font-bold', 'bg-emerald-50');
    if (state.audio.isPlaying) currentHafezi.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
};

window.copyAyah = function(text) {
  navigator.clipboard.writeText(text).then(() => {
    showToast('Ayah copied to clipboard!');
  }).catch(err => {
    console.error('Failed to copy text: ', err);
  });
};

function getGlobalAyahId(surahId, ayahId) {
  const surahOffsets = [0, 7, 293, 493, 669, 845, 1010, 1216, 1291, 1420, 1529, 1652, 1763, 1806, 1858, 1957, 2085, 2196, 2306, 2404, 2539, 2651, 2729, 2847, 2911, 2988, 3215, 3308, 3396, 3465, 3525, 3555, 3585, 3658, 3712, 3757, 3840, 3923, 4011, 4086, 4171, 4225, 4278, 4367, 4426, 4463, 4500, 4538, 4567, 4585, 4630, 4690, 4739, 4793, 4848, 4926, 5022, 5051, 5073, 5097, 5110, 5124, 5135, 5153, 5171, 5183, 5213, 5265, 5317, 5369, 5413, 5441, 5461, 5481, 5501, 5541, 5572, 5612, 5652, 5692, 5734, 5749, 5757, 5782, 5807, 5829, 5846, 5863, 5889, 5919, 5939, 5954, 5965, 5976, 5984, 5992, 6011, 6019, 6027, 6035, 6046, 6057, 6065, 6068, 6077, 6082, 6086, 6093, 6100, 6103, 6110, 6115, 6119, 6123, 6127];
  return surahOffsets[surahId - 1] + ayahId;
}

function toggleAudio() {
  if (state.audio.isPlaying) {
    elements.mainAudio.pause();
    elements.playPauseBtn.textContent = '▶';
    state.audio.isPlaying = false;
  } else {
    elements.mainAudio.play().then(() => {
      elements.playPauseBtn.textContent = '⏸';
      state.audio.isPlaying = true;
    }).catch(error => {
      if (error.name !== 'AbortError') {
        console.error('Playback failed:', error);
      }
    });
  }
}

function updateAudioProgress() {
  const duration = elements.mainAudio.duration;
  const current = elements.mainAudio.currentTime;
  const progress = duration && !isNaN(duration) ? (current / duration) * 100 : 0;
  if (elements.audioProgress) {
    elements.audioProgress.style.width = `${progress}%`;
  }
  
  const currEl = document.getElementById('audio-current-time');
  const durEl = document.getElementById('audio-duration');
  if (currEl) currEl.textContent = formatTime(current);
  if (durEl) durEl.textContent = formatTime(duration);
}

function formatTime(seconds) {
  if (isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function handleAudioEnded() {
  if (state.audio.repeat) {
    elements.mainAudio.play().catch(e => {
      if (e.name !== 'AbortError') console.error(e);
    });
  } else if (state.audio.currentAyah) {
    const { surahId, ayahId } = state.audio.currentAyah;
    const surahInfo = state.quranData.surahs.find(s => s.number === surahId);
    
    let nextSurah = surahId;
    let nextAyah = ayahId + 1;

    if (surahInfo && ayahId >= surahInfo.numberOfAyahs) {
      if (surahId < 114) {
        nextSurah = surahId + 1;
        nextAyah = 1;
      } else {
        elements.playPauseBtn.textContent = '▶';
        state.audio.isPlaying = false;
        return;
      }
    }

    // Auto-load next page if in Page view and next ayah is not in DOM
    if (state.viewContext.type === 'page') {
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
    elements.playPauseBtn.textContent = '▶';
    state.audio.isPlaying = false;
  }
}

// --- Personalization ---
function toggleTheme() {
  state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
  localStorage.setItem('theme', state.settings.theme);
  applyTheme();
}

function applyTheme() {
  document.body.classList.toggle('dark', state.settings.theme === 'dark');
  if (elements.themeIcon) {
    elements.themeIcon.textContent = state.settings.theme === 'dark' ? '☀️' : '🌙';
  }
  
  // Update settings toggle UI
  const settingsToggle = document.getElementById('settings-dark-mode');
  if (settingsToggle) {
    const dot = settingsToggle.querySelector('.dot');
    if (state.settings.theme === 'dark') {
      settingsToggle.classList.remove('bg-stone-200');
      settingsToggle.classList.add('bg-emerald-600');
      if (dot) dot.style.left = '26px';
    } else {
      settingsToggle.classList.remove('bg-emerald-600');
      settingsToggle.classList.add('bg-stone-200');
      if (dot) dot.style.left = '4px';
    }
  }
}

// --- Prayer Alerts Logic ---
function checkPrayerAlerts() {
  if (!state.settings.prayerAlerts.enabled || !state.prayerData) return;

  const now = new Date();
  const currentTime = now.getHours() * 60 + now.getMinutes();
  const dateStr = now.toDateString();

  Object.entries(state.prayerData.times).forEach(([name, time]) => {
    const [hours, minutes] = time.split(':').map(Number);
    const prayerTime = hours * 60 + minutes;
    const alertTime = prayerTime - state.settings.prayerAlerts.delay;

    // If it's exactly the alert time and we haven't alerted for this specific time today
    if (currentTime === alertTime && lastAlertedTime !== `${dateStr}-${name}`) {
      triggerPrayerAlert(name);
      lastAlertedTime = `${dateStr}-${name}`;
    }
  });
}

function triggerPrayerAlert(prayerName) {
  const message = state.settings.prayerAlerts.delay > 0 
    ? `${prayerName} is in ${state.settings.prayerAlerts.delay} minutes.`
    : `It's time for ${prayerName}!`;

  // 1. Show Toast
  showToast(message);

  // 2. Play Sound
  playAlertSound(state.settings.prayerAlerts.sound);

  // 3. Browser Notification
  if (Notification.permission === 'granted') {
    new Notification('Prayer Alert', {
      body: message,
      icon: '/favicon.ico'
    });
  }
}

function playAlertSound(soundKey) {
  const url = ALERT_SOUNDS[soundKey];
  if (url) {
    const audio = new Audio(url);
    audio.play().catch(err => console.warn('Audio play failed:', err));
  }
}

function applySettings() {
  // Apply font size to all arabic text
  document.querySelectorAll('.font-arabic').forEach(el => {
    el.style.fontSize = `${state.settings.fontSize}px`;
    el.style.fontFamily = state.settings.fontStyle === 'Amiri' ? 'var(--font-arabic)' : 'serif';
  });

  // Update Hafezi toggle state
  const hafeziToggle = document.getElementById('quran-hafezi-toggle');
  if (hafeziToggle) {
    const dot = hafeziToggle.querySelector('.dot');
    if (state.settings.hafeziMode) {
      hafeziToggle.classList.add('bg-emerald-600');
      hafeziToggle.classList.remove('bg-stone-200');
      if (dot) dot.classList.add('translate-x-6');
    } else {
      hafeziToggle.classList.remove('bg-emerald-600');
      hafeziToggle.classList.add('bg-stone-200');
      if (dot) dot.classList.remove('translate-x-6');
    }
  }

  const hafeziSettingToggle = document.getElementById('settings-hafezi-mode');
  if (hafeziSettingToggle) {
    const dot = hafeziSettingToggle.querySelector('.dot');
    if (state.settings.hafeziMode) {
      hafeziSettingToggle.classList.add('bg-emerald-600');
      hafeziSettingToggle.classList.remove('bg-stone-200');
      if (dot) dot.style.left = '26px';
    } else {
      hafeziSettingToggle.classList.remove('bg-emerald-600');
      hafeziSettingToggle.classList.add('bg-stone-200');
      if (dot) dot.style.left = '4px';
    }
  }

  const wbwSettingToggle = document.getElementById('settings-word-by-word');
  if (wbwSettingToggle) {
    const dot = wbwSettingToggle.querySelector('.dot');
    if (state.settings.wordByWord) {
      wbwSettingToggle.classList.add('bg-emerald-600');
      wbwSettingToggle.classList.remove('bg-stone-200');
      if (dot) dot.style.left = '26px';
    } else {
      wbwSettingToggle.classList.remove('bg-emerald-600');
      wbwSettingToggle.classList.add('bg-stone-200');
      if (dot) dot.style.left = '4px';
    }
  }
}

// --- Favorites ---
window.toggleFavorite = function(type, id, subId = null) {
  let item;
  if (type === 'ayahs') {
    const surah = state.quranData.surahs.find(s => s.number === id);
    const ayahEl = document.querySelector(`.ayah-card[data-ayah-id="${subId}"]`);
    if (!ayahEl) return;
    
    item = {
      id: `${id}-${subId}`,
      surahId: id,
      ayahId: subId,
      surahName: surah.englishName,
      text: ayahEl.querySelector('.font-arabic').textContent,
      translation: ayahEl.querySelector('.text-stone-600').textContent
    };
  } else if (type === 'hadiths') {
    const h = state.hadithData.collections[0].hadiths.find(h => h.id === id);
    item = { ...h, id: id };
  } else if (type === 'duas') {
    const d = state.duaData.duas.find(d => d.id === id);
    item = { ...d, id: id };
  }

  const index = state.favorites[type].findIndex(f => f.id === item.id);
  if (index > -1) {
    state.favorites[type].splice(index, 1);
  } else {
    state.favorites[type].push(item);
  }
  
  localStorage.setItem('favorites', JSON.stringify(state.favorites));
  showToast('Favorites updated!');
};

// --- Search ---
function handleSearch(query) {
  if (!query) {
    if (state.currentSection === 'quran') renderSurahList();
    if (state.currentSection === 'hadith') renderHadiths();
    return;
  }
  
  query = query.toLowerCase();
  
  // If on dashboard, switch to Quran for search results
  if (state.currentSection === 'dashboard') {
    navigateTo('quran');
  }
  
  if (state.currentSection === 'quran' || state.currentSection === 'surah-detail') {
    if (state.currentSection === 'surah-detail') navigateTo('quran');
    
    // Check if query is a page number
    const pageNum = parseInt(query);
    const container = document.getElementById('surah-list-container');
    container.innerHTML = ''; // Clear container for results
    
    if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= 604) {
      const pageCard = document.createElement('div');
      pageCard.className = 'col-span-full bg-emerald-50 p-6 rounded-[2rem] border border-emerald-100 mb-6 cursor-pointer hover:bg-emerald-100 transition-all active:scale-95 shadow-lg shadow-emerald-900/5';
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

    const filteredSurahs = state.quranData.surahs.filter(s => 
      s.englishName.toLowerCase().includes(query) || 
      s.englishNameTranslation.toLowerCase().includes(query) ||
      s.name.includes(query) ||
      s.number.toString() === query
    );
    
    if (filteredSurahs.length === 0 && isNaN(pageNum)) {
       container.innerHTML = `<div class="col-span-full text-center py-20 bg-stone-50 rounded-[2rem] border border-stone-100"><p class="text-stone-400 font-bold">No surahs found for "${query}"</p></div>`;
    } else {
       renderFilteredSurahs(filteredSurahs, true); // Keep container
    }
  } else if (state.currentSection === 'hadith') {
    const filteredHadiths = state.hadithData.collections[0].hadiths.filter(h => 
      h.text_en.toLowerCase().includes(query) || 
      h.reference.toLowerCase().includes(query) ||
      h.category.toLowerCase().includes(query)
    );
    renderFilteredHadiths(filteredHadiths);
  } else if (state.currentSection === 'dua') {
    const filteredDuas = state.duaData.duas.filter(d => 
      d.title.toLowerCase().includes(query) || 
      d.text_en.toLowerCase().includes(query) ||
      d.text_bn.toLowerCase().includes(query)
    );
    renderFilteredDuas(filteredDuas);
  }
}

function renderFilteredSurahs(surahs, append = false) {
  const container = document.getElementById('surah-list-container');
  if (!container) return;
  if (!append) container.innerHTML = '';
  surahs.forEach(surah => {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-[2rem] border border-stone-200/60 shadow-sm hover:shadow-xl hover:border-emerald-500/30 transition-all cursor-pointer group active:scale-[0.98]';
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
  const container = document.getElementById('hadith-list-container');
  if (!container) return;
  container.innerHTML = '';
  hadiths.forEach(hadith => {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4';
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <span class="text-xs font-bold px-2 py-1 bg-stone-100 text-stone-500 rounded-lg uppercase tracking-wider">${hadith.category}</span>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('hadiths', ${hadith.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${hadith.text_ar}</p>
      <p class="text-stone-600 italic leading-relaxed">"${state.settings.language === 'English' ? hadith.text_en : hadith.text_bn}"</p>
      <div class="text-xs text-stone-400 font-medium">— ${hadith.reference}</div>
    `;
    container.appendChild(card);
  });
}

function renderFilteredDuas(duas) {
  const container = document.getElementById('dua-list-container');
  if (!container) return;
  container.innerHTML = '';
  duas.forEach(dua => {
    const card = document.createElement('div');
    card.className = 'bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4';
    card.innerHTML = `
      <div class="flex justify-between items-center">
        <h4 class="font-bold text-stone-800">${dua.title}</h4>
        <button class="text-stone-300 hover:text-emerald-600" onclick="toggleFavorite('duas', ${dua.id})">⭐</button>
      </div>
      <p class="text-xl font-arabic text-right text-stone-800" dir="rtl">${dua.text_ar}</p>
      <p class="text-sm text-stone-600 leading-relaxed">${state.settings.language === 'English' ? dua.text_en : dua.text_bn}</p>
    `;
    container.appendChild(card);
  });
}

window.renderFavorites = function renderFavorites(type = 'ayahs') {
  const container = document.getElementById('favorites-list-container');
  if (!container) return;
  container.innerHTML = '';
  
  const favs = state.favorites[type];
  if (!favs || favs.length === 0) {
    container.innerHTML = `
      <div class="text-center py-20 text-stone-400">
        <div class="text-5xl mb-3">⭐</div>
        <p class="font-bold text-stone-500">কোনো বুকমার্ক পাওয়া যায়নি</p>
        <p class="text-xs text-stone-400 mt-1">কুরআন, হাদিস বা দু'আ বুকমার্ক করতে ⭐ আইকনে ক্লিক করুন।</p>
      </div>
    `;
    return;
  }

  favs.forEach(item => {
    const card = document.createElement('div');
    card.className = 'bg-white dark:bg-stone-900 p-5 sm:p-6 rounded-3xl border border-stone-200/70 dark:border-stone-800 shadow-sm space-y-3';
    
    if (type === 'ayahs') {
      card.innerHTML = `
        <div class="flex justify-between items-center pb-2 border-b border-stone-100 dark:border-stone-800">
          <span class="text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 rounded-full">${item.surahName}: ${item.ayahId}</span>
          <div class="flex items-center gap-2">
            <button class="px-3 py-1 bg-emerald-600 text-white rounded-xl text-xs font-bold active:scale-95 transition-all flex items-center gap-1 shadow-sm" onclick="playAyah(${item.surahId}, ${item.ayahId})">▶ শুনুন</button>
            <button class="text-xs text-stone-400 hover:text-stone-600 px-2 py-1" onclick="copyAyah('${item.text.replace(/'/g, "\\'")}')">📋 কপি</button>
            <button class="w-7 h-7 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-400 hover:text-red-600 flex items-center justify-center text-xs" onclick="toggleFavorite('ayahs', ${item.surahId}, ${item.ayahId}); renderFavorites('ayahs')">✕</button>
          </div>
        </div>
        <p class="text-2xl font-arabic text-right text-stone-800 dark:text-stone-100 leading-relaxed" dir="rtl">${item.text}</p>
        <p class="text-sm text-stone-600 dark:text-stone-300">${item.translation}</p>
      `;
    } else if (type === 'hadiths') {
      card.innerHTML = `
        <div class="flex justify-between items-center pb-2 border-b border-stone-100 dark:border-stone-800">
          <span class="text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 rounded-full">${item.reference}</span>
          <div class="flex items-center gap-2">
            <button class="text-xs text-stone-400 hover:text-stone-600 px-2 py-1" onclick="copyAyah('${(item.text_bn || item.text_en).replace(/'/g, "\\'")}')">📋 কপি</button>
            <button class="w-7 h-7 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-400 hover:text-red-600 flex items-center justify-center text-xs" onclick="toggleFavorite('hadiths', ${item.id}); renderFavorites('hadiths')">✕</button>
          </div>
        </div>
        <p class="text-xl font-arabic text-right text-stone-800 dark:text-stone-100 leading-relaxed" dir="rtl">${item.text_ar}</p>
        <p class="text-stone-600 dark:text-stone-300 italic text-sm">"${state.settings.language === 'English' ? item.text_en : item.text_bn}"</p>
      `;
    } else if (type === 'duas') {
      card.innerHTML = `
        <div class="flex justify-between items-center pb-2 border-b border-stone-100 dark:border-stone-800">
          <span class="text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 rounded-full">${item.title}</span>
          <div class="flex items-center gap-2">
            <button class="text-xs text-stone-400 hover:text-stone-600 px-2 py-1" onclick="copyAyah('${(item.text_bn || item.text_en).replace(/'/g, "\\'")}')">📋 কপি</button>
            <button class="w-7 h-7 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-400 hover:text-red-600 flex items-center justify-center text-xs" onclick="toggleFavorite('duas', ${item.id}); renderFavorites('duas')">✕</button>
          </div>
        </div>
        <p class="text-xl font-arabic text-right text-stone-800 dark:text-stone-100 leading-relaxed" dir="rtl">${item.text_ar}</p>
        <p class="text-sm text-stone-600 dark:text-stone-300">${state.settings.language === 'English' ? item.text_en : item.text_bn}</p>
      `;
    }
    container.appendChild(card);
  });
}

function renderReadingProgress() {
  const progress = parseInt(localStorage.getItem('readingProgress')) || 0;
  const goalBar = document.getElementById('goal-bar');
  const goalText = document.getElementById('goal-percent');
  
  if (goalBar && goalText) {
    goalBar.style.width = `${progress}%`;
    goalText.textContent = `${progress}%`;
  }

  const dashGoalBar = document.getElementById('goal-bar-dashboard');
  const dashGoalText = document.getElementById('goal-percent-dashboard');
  if (dashGoalBar && dashGoalText) {
    dashGoalBar.style.width = `${progress}%`;
    dashGoalText.textContent = `${progress}% সম্পন্ন`;
  }
}

function incrementReadingProgress(amount) {
  let progress = parseInt(localStorage.getItem('readingProgress')) || 0;
  progress = Math.min(100, progress + amount);
  localStorage.setItem('readingProgress', progress);
  renderReadingProgress();
}

function startClock() {
  const clockEl = document.getElementById('live-clock');
  
  setInterval(() => {
    const now = new Date();
    if (clockEl) {
      clockEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    updateNextPrayerCountdown();
  }, 1000);
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  
  // Trigger animation
  setTimeout(() => toast.classList.add('show'), 10);
  
  // Remove after 3 seconds
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

async function renderHafeziPage(pageNumber) {
  const container = document.getElementById('hafezi-content');
  if (!container) return;

  container.innerHTML = '<div class="text-center py-20"><div class="w-10 h-10 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mx-auto mb-4"></div><p class="text-stone-400 font-bold">Loading Page...</p></div>';

  if (hafeziViewMode === 'image') {
    // Original Page Image Mode
    const imageUrl = `https://raw.githubusercontent.com/Ghafry/15-Lines-Mushaf-Images/master/images/${pageNumber}.png`;
    container.innerHTML = `
      <div class="quran-page max-w-2xl mx-auto rounded-xl shadow-2xl p-2 sm:p-4 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
        <img src="${imageUrl}" class="w-full h-auto rounded shadow-sm border border-stone-100 dark:border-stone-800" alt="Hafizi Quran Page ${pageNumber}" referrerPolicy="no-referrer" onerror="this.onerror=null; hafeziViewMode='text'; updateHafeziButtons(); renderHafeziPage(${pageNumber});">
      </div>
    `;
  } else {
    // Text Mode (Styled HTML)
    try {
      const res = await fetch(`https://api.alquran.cloud/v1/page/${pageNumber}/ar.indopak`);
      const data = await res.json();
      const ayahs = data.data.ayahs;

      let pageContent = '';
      ayahs.forEach(ayah => {
        pageContent += `
          <span class="hafezi-ayah inline text-right leading-[4] text-stone-800 dark:text-stone-100 font-indopak cursor-pointer hover:text-emerald-600 transition-colors" 
                data-surah-id="${ayah.surah.number}"
                data-ayah-id="${ayah.numberInSurah}"
                style="font-size: ${state.settings.fontSize}px"
                title="ক্লিক করে তিলাওয়াত শুনুন"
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
    const textBtn = document.getElementById('hafezi-view-text');
    const imageBtn = document.getElementById('hafezi-view-image');
    if (!textBtn || !imageBtn) return;

    if (hafeziViewMode === 'text') {
        textBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white shadow-sm';
        imageBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-bold text-stone-500 hover:bg-white transition-all';
    } else {
        imageBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white shadow-sm';
        textBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-bold text-stone-500 hover:bg-white transition-all';
    }
}

// Start the app
init();
