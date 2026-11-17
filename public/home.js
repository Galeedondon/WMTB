const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const hero = $('.home-hero');
const stage = $('.hero-video-stage');
const film = $('#film-dialog');
const archive = $('#archive-video');
const loading = $('#film-loading');
const motionButton = $('[data-motion-toggle]');
const videoId = 'SrugNpFB3Ps'; // Original site's Calvin Klein / Justin Bieber film.
let motionPaused = reducedMotion.matches || Boolean(navigator.connection?.saveData);
let heroVisible = true, heroPlayer, filmPlayer, heroReady = false, filmReady = false;
let selectedFilm = 'youtube', filmRequest = 0, apiPromise, heroStarting = false;

function youtubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('YouTube is unavailable.')), 12000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); resolve(window.YT); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('YouTube could not load.')); });
    document.head.append(script);
  });
  return apiPromise;
}
function safelyPause(player, ready) { if (ready) player.pauseVideo(); }
function fitBackground() {
  const iframe = stage.querySelector('iframe');
  if (!iframe) return;
  const width = Math.max(hero.clientWidth, hero.clientHeight * 16 / 9);
  iframe.style.width = `${Math.ceil(width)}px`;
  iframe.style.height = `${Math.ceil(width * 9 / 16)}px`;
}
function syncPlayback() {
  const suspended = document.hidden || film.open;
  document.body.classList.toggle('motion-suspended', suspended);
  if (!heroReady) return;
  if (!motionPaused && heroVisible && !suspended) heroPlayer.playVideo();
  else heroPlayer.pauseVideo();
}
function updateMotionControl() {
  document.body.classList.toggle('motion-paused', motionPaused);
  motionButton.setAttribute('aria-pressed', String(motionPaused));
  motionButton.setAttribute('aria-label', motionPaused ? 'Play background video and resume page motion' : 'Pause background video and page motion');
  $('[data-motion-label]').textContent = motionPaused ? 'PLAY MOTION' : 'PAUSE MOTION';
  $('[data-motion-symbol]').textContent = motionPaused ? '▷' : 'Ⅱ';
}
async function startHero() {
  if (heroPlayer || heroStarting) return;
  heroStarting = true;
  try {
    const YT = await youtubeAPI();
    if (motionPaused) return;
    heroPlayer = new YT.Player('hero-youtube', {
      host: 'https://www.youtube-nocookie.com', videoId,
      playerVars: { autoplay:0, mute:1, controls:0, playsinline:1, loop:1, playlist:videoId, disablekb:1, origin:location.origin },
      events: {
        onReady(event) {
          heroReady = true;
          const iframe = event.target.getIframe();
          iframe.title = 'Justin Bieber — Calvin Klein background film, muted';
          iframe.tabIndex = -1;
          iframe.setAttribute('aria-hidden','true');
          iframe.setAttribute('referrerpolicy','strict-origin-when-cross-origin');
          event.target.mute(); fitBackground(); syncPlayback();
        },
        onStateChange(event) {
          if (event.data === 1) { stage.classList.add('is-playing'); $('#hero-media-status').textContent = 'JUSTIN BIEBER / CALVIN KLEIN'; }
        },
        onError() { stage.classList.remove('is-playing'); $('#hero-media-status').textContent = 'CAMPAIGN PREVIEW / WATCH THE FILM'; },
        onAutoplayBlocked() { motionPaused = true; updateMotionControl(); $('#hero-media-status').textContent = 'CAMPAIGN PREVIEW / PRESS PLAY MOTION'; }
      }
    });
  } catch { $('#hero-media-status').textContent = 'CAMPAIGN PREVIEW / WATCH ON YOUTUBE'; }
  finally { heroStarting = false; }
}
motionButton.addEventListener('click', () => {
  motionPaused = !motionPaused; updateMotionControl();
  if (!motionPaused) startHero();
  syncPlayback(); scheduleParallax();
});
reducedMotion.addEventListener('change', () => {
  motionPaused = reducedMotion.matches; updateMotionControl();
  if (!motionPaused) startHero();
  syncPlayback(); scheduleParallax();
});
new IntersectionObserver(entries => { heroVisible = entries[0].isIntersecting; syncPlayback(); }, { threshold:.05 }).observe(hero);
new ResizeObserver(fitBackground).observe(hero);

function filmStatus(message = '', error = false) {
  loading.textContent = message; loading.hidden = !message; loading.dataset.error = String(error);
}
const filmNames = {
  youtube: ['Justin Bieber × Calvin Klein', 'Justin Bieber — Calvin Klein Underwear Spring 2015. Original film by Calvin Klein.'],
  '1': ['The original cut', 'Original local campaign archive / 00:16.'],
  '2': ['The campaign edit', 'Original local campaign archive / 01:00.'],
  '3': ['From the archive', 'Original local campaign archive / 00:31.']
};
async function chooseFilm(choice) {
  if (!Object.hasOwn(filmNames, choice)) return;
  const request = ++filmRequest;
  selectedFilm = choice;
  archive.pause(); safelyPause(filmPlayer, filmReady);
  const youtubeElement = $('#film-youtube');
  youtubeElement.hidden = choice !== 'youtube';
  archive.hidden = choice === 'youtube';
  $('#film-title').textContent = filmNames[choice][0];
  $('#film-caption').textContent = filmNames[choice][1];
  $$('[data-film-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filmChoice === choice)));
  filmStatus('Loading the film…');
  if (choice !== 'youtube') {
    const source = `/video/${choice}.mp4`;
    if (archive.getAttribute('src') !== source) { archive.src = source; archive.load(); }
    archive.currentTime = 0;
    try { await archive.play(); if (request === filmRequest && film.open) filmStatus(); }
    catch { if (request === filmRequest) filmStatus('Press play to watch the film.'); }
    return;
  }
  if (filmReady) { filmStatus(); filmPlayer.playVideo(); return; }
  if (filmPlayer) return; // Its onReady handler follows the current selection.
  try {
    const YT = await youtubeAPI();
    if (request !== filmRequest || !film.open) return;
    filmPlayer = new YT.Player('film-youtube', {
      host:'https://www.youtube-nocookie.com', videoId,
      playerVars: { autoplay:0, controls:1, playsinline:1, origin:location.origin, rel:0 },
      events: {
        onReady(event) {
          filmReady = true;
          event.target.getIframe().title = 'Justin Bieber — Calvin Klein Underwear Spring 2015';
          event.target.getIframe().setAttribute('referrerpolicy','strict-origin-when-cross-origin');
          if (film.open && selectedFilm === 'youtube') { filmStatus(); event.target.playVideo(); }
        },
        onStateChange(event) { if (event.data === 1 && selectedFilm === 'youtube') filmStatus(); },
        onError() { if (selectedFilm === 'youtube') filmStatus('This video cannot play here. Open the original on YouTube, or choose a local archive film below.', true); },
        onAutoplayBlocked() { if (selectedFilm === 'youtube') filmStatus('Press play in the video to watch.'); }
      }
    });
  } catch { if (request === filmRequest && film.open) filmStatus('YouTube could not load. Open the original on YouTube, or choose a local archive film below.', true); }
}
$$('[data-open-film]').forEach(button => button.addEventListener('click', () => {
  if (!film.open) film.showModal();
  syncPlayback(); chooseFilm(button.dataset.openFilm);
}));
$$('[data-film-choice]').forEach(button => button.addEventListener('click', () => chooseFilm(button.dataset.filmChoice)));
$('[data-close-film]').addEventListener('click', () => film.close());
film.addEventListener('close', () => {
  ++filmRequest; archive.pause(); safelyPause(filmPlayer, filmReady); syncPlayback();
});
archive.addEventListener('error', () => { if (selectedFilm !== 'youtube') filmStatus('This archive film could not load. Please choose another film.', true); });
archive.addEventListener('playing', () => { if (selectedFilm !== 'youtube') filmStatus(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { archive.pause(); safelyPause(filmPlayer, filmReady); }
  syncPlayback();
});

// Scroll owns the position: no timer-driven movement, and no accumulating transforms.
const layers = $$('[data-parallax]').map(element => ({ element, section:element.closest('[data-parallax-section]'), speed:Number(element.dataset.parallax) }));
let parallaxFrame = 0;
function renderParallax() {
  parallaxFrame = 0;
  for (const {element, section, speed} of layers) {
    if (reducedMotion.matches) { element.style.setProperty('--parallax-y','0px'); continue; }
    if (motionPaused) continue;
    const rect = section.getBoundingClientRect();
    if (rect.bottom < -100 || rect.top > innerHeight + 100) continue;
    const distance = innerHeight / 2 - (rect.top + rect.height / 2);
    element.style.setProperty('--parallax-y', `${Math.max(-52, Math.min(52, distance * speed)).toFixed(2)}px`);
  }
}
function scheduleParallax() { if (!parallaxFrame) parallaxFrame = requestAnimationFrame(renderParallax); }
window.addEventListener('scroll', scheduleParallax, { passive:true });
window.addEventListener('resize', scheduleParallax, { passive:true });
window.addEventListener('load', scheduleParallax, { once:true });
updateMotionControl(); scheduleParallax();
if (!motionPaused) startHero();
