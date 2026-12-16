'use strict';
const mediaOrigin = 'https://huggingface.co/datasets/ZhongWG/Lived-In-by-Design/resolve/main/';
const get = id => document.getElementById(id);
const all = selector => Array.from(document.querySelectorAll(selector));
const pad = id => String(id).padStart(3, '0');
const findRoom = id => collection.rooms.find(room => room.id === Number(id));

function pressed(buttons, selected) {
  buttons.forEach(button => button.setAttribute('aria-pressed', String(button === selected)));
}
function webmSource(src) {
  return mediaOrigin + 'videos/webm/' + src.split('/').pop().replace(/\.mp4$/, '.webm');
}

for (const video of all('.overview video')) {
  const supportsWebm = video.canPlayType('video/webm; codecs="vp9"');
  if (!supportsWebm) continue;
  function tryWebm() {
    const src = video.getAttribute('src');
    if (!src.endsWith('.mp4')) return;
    video.src = webmSource(src);
    if (video.autoplay && video.hasAttribute('src')) video.play().catch(() => {});
  }
  video.addEventListener('error', tryWebm);
  if (video.error || !video.canPlayType('video/mp4; codecs="avc1.640028"')) tryWebm();
}

const videoFiles = new Map();
function videoURL(player, src) {
  const mp4 = mediaOrigin + 'videos/mp4/' + src.split('/').pop();
  return !player.canPlayType('video/mp4; codecs="avc1.640028"') &&
    player.canPlayType('video/webm; codecs="vp9"') ? webmSource(mp4) : mp4;
}
function preloadClip(url) {
  if (!videoFiles.has(url)) {
    const request = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const response = await fetch(url, {credentials:'omit'});
          if (!response.ok) throw new Error('Video unavailable');
          const blob = await response.blob();
          if (!blob.size || blob.type.includes('text/html')) throw new Error('Invalid video');
          return URL.createObjectURL(blob);
        } catch {
          if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
        }
      }
      return url;
    })();
    videoFiles.set(url, request);
  }
  return videoFiles.get(url);
}
function media(video, src, poster, label) {
  const url = videoURL(video, src);
  video.setAttribute('aria-label', label);
  if (video.dataset.active === url) return;
  video.dataset.active = url;
  video.poster = poster;
  video.pause();
  video.onerror = null;
  video.removeAttribute('src');
  video.load();
  const attach = async source => {
    const local = await preloadClip(source);
    if (video.dataset.active !== url) return;
    video.onerror = () => {
      if (video.dataset.active !== url || !video.error) return;
      if (video.src.startsWith('blob:')) {
        video.src = source;
        if (video.autoplay && video.hasAttribute('src')) video.play().catch(() => {});
      } else if (source.endsWith('.mp4') && video.canPlayType('video/webm; codecs="vp9"')) {
        attach(webmSource(source));
      }
    };
    video.src = local;
    if (video.autoplay && video.hasAttribute('src')) video.play().catch(() => {});
  };
  attach(url);
}
for (const player of all('video[data-src]')) {
  media(player, player.dataset.src, player.poster, player.getAttribute('aria-label'));
}

const menu = document.querySelector('.menu-btn');
function showMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  get('links').classList.toggle('open', open);
}
menu.onclick = () => showMenu(menu.getAttribute('aria-expanded') !== 'true');
all('#links a').forEach(link => link.onclick = () => showMenu(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    showMenu(false);
    menu.focus();
  }
});
const links = all('#links a');
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries.filter(e => e.isIntersecting)) {
      links.forEach(link => {
        if (link.hash === '#' + entry.target.id) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }
  }, {rootMargin:'-12% 0px -60% 0px'});
  links.forEach(link => observer.observe(document.querySelector(link.hash)));
}


function playlist(video, buttons, render) {
  let index = 0;
  let direction = 1;
  function select(next) {
    index = next;
    if (index === 0) direction = 1;
    if (index === buttons.length - 1) direction = -1;
    pressed(buttons, buttons[index]);
    render(index);
    if (video.autoplay && video.hasAttribute('src')) video.play().catch(() => {});
  }
  buttons.forEach((button, i) => button.onclick = () => select(i));
  video.onended = () => select(index + direction);
  select(0);
}

const robotData = {
  'glass-to-coffee-table': ['Bar cart to coffee table','A mobile Franka Panda grasps a glass on the bar cart, carries it across the living room, and sets it on the coffee table.'],
  'mug-to-dining-table': ['Sideboard to dining table','A Franka Panda on a mobile lift grips a mug by its sides and moves it from the sideboard to the dining table.'],
  'cup-to-plate': ['Breakfast tray to plate','A fixed-base KUKA iiwa lifts a cup from the breakfast tray and releases it once it rests on the plate.']
};
const tasks = all('[data-robot]');
playlist(get('robot-video'), tasks, index => {
  const button = tasks[index];
  const id = button.dataset.robot, [title, note] = robotData[id];

  const base = 'edition/films/' + id;
  media(get('robot-video'), base + '.mp4', base + '-poster.webp', title + ', three synchronized views');
  get('robot-note').textContent = note;
});

const mobileViewer = window.LivedRoom?.mobile ?? (/Android|iPhone|iPad|Mobile|HarmonyOS/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1);
if (mobileViewer) get('mobile-model-note').hidden = false;
let currentRoom = 181, viewer, selectionVersion = 0;
const atlas = document.querySelector('.atlas');
const models = Object.fromEntries(collection.rooms.map(room => [String(room.id),{src:new URL(room.model, mediaOrigin).href}]));
const hd = get('hd-status'), hdBar = get('hd-bar'), hdLabel = get('hd-label');
const hdTime = get('hd-time'), hdRetry = get('hd-retry');
let hdTimer, hdDismiss;
function clearHD() {
  clearInterval(hdTimer);
  clearTimeout(hdDismiss);
  hd.hidden = true;
}
async function loadHD() {
  const id = String(currentRoom), version = selectionVersion;
  if (viewer?.currentId !== id || !viewer.root?.isPreview || viewer.hdRequest) return;
  clearHD();
  const start = performance.now();
  let percent = -1;
  const tick = () => {
    const elapsed = Math.floor((performance.now() - start) / 1000);
    hdTime.textContent = (percent >= 0 && percent < 100 ? percent + '% · ' : '') + elapsed + ' s';
  };
  hdLabel.textContent = 'Loading details';
  hdRetry.hidden = true;
  hdTime.hidden = hdBar.hidden = hd.hidden = false;
  hdBar.removeAttribute('value');
  tick();
  hdTimer = setInterval(tick, 1000);
  try {
    await viewer.refine(id, value => {
      if (version !== selectionVersion || percent === value) return;
      percent = value;
      hdBar.value = value;
      if (value === 100) {
        hdLabel.textContent = 'Preparing details';
        hdBar.hidden = true;
      }
      tick();
    });
    if (version !== selectionVersion) return;
    hdLabel.textContent = 'Scene ready';
    hdTime.textContent = ((performance.now() - start) / 1000).toFixed(1) + ' s';
    hdBar.hidden = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (version === selectionVersion) hdDismiss = setTimeout(clearHD, 3000);
    }));
  } catch {
    if (version !== selectionVersion) return;
    hdLabel.textContent = 'Preview only';
    hdBar.hidden = hdTime.hidden = true;
    hdRetry.hidden = false;
  } finally {
    if (version === selectionVersion) clearInterval(hdTimer);
  }
}
hdRetry.onclick = loadHD;
function previewRoom(id) {
  clearHD();
  const room = findRoom(id);
  currentRoom = room.id;
  const tab = get('room-tab');
  tab.href = location.pathname + '?room=' + encodeURIComponent(room.id) + '#room-scenes';
  tab.hidden = window.self === window.top;
  get('viewer-error').textContent = '';
  selectionVersion++;
  if (viewer) {
    viewer.loadingToken = Symbol();
    viewer.hdRequest?.abort();
    viewer.hdRequest = null;
  }
  get('room-select').value = String(id);
  get('model-title').textContent = room.title;
  get('model-prompt').textContent = room.prompt;
  const img = get('viewer-poster-image');
  img.src = room.poster;
  img.alt = room.title + ' interior';
  get('viewer-poster').hidden = !!viewer?.ready;
  get('load-model').hidden = true;
  get('viewer-error').hidden = true;
  get('viewer-progress').hidden = true;
  get('reset-model').disabled = true;
  get('show-all').disabled = true;
  get('load-model').disabled = false;
  if (viewer) { viewer.renderer.domElement.hidden = !viewer.ready; viewer.select(null); }
  get('selected-object').textContent = 'Click an object in the scene.';
}
async function openRoom() {
  const version = selectionVersion, id = currentRoom;
  get('viewer-error').hidden = true;
  get('load-model').hidden = true;
  get('viewer-progress').textContent = 'Loading ' + findRoom(id).title + '…';
  get('viewer-progress').hidden = true;
  const hint = setTimeout(() => {
    if (version === selectionVersion) get('viewer-progress').hidden = false;
  }, 350);
  get('load-model').disabled = true;
  let stage = 'script';
  try {
    if (!window.LivedRoom) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'edition/room-viewer.js?v=20&retry=1';
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
    if (!window.LivedRoom) throw new Error('script');
    if (version !== selectionVersion) return;
    stage = 'graphics';
    if (!viewer) {
      viewer = new window.LivedRoom.SceneViewer(get('three-stage'), models);
      viewer.onPick = setupInspector;
      const canvas = viewer.renderer.domElement;
      canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        clearHD();
        viewer.hdRequest?.abort();
        get('viewer-error').textContent = '3D rendering paused. Restoring the scene…';
        get('viewer-error').hidden = false;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        get('viewer-error').hidden = true;
        viewer.draw();
      });
    }
    stage = 'download';
    await viewer.load(String(id));
    if (version !== selectionVersion) return;
    stage = 'graphics';
    viewer.renderer.domElement.hidden = false;
    if (viewer.renderer.domElement.clientWidth !== get('three-stage').clientWidth) viewer.resize();
    get('reset-model').disabled = false;
    get('show-all').disabled = !viewer.hiddenIds.size;
    setupInspector();
    if (!conserveData) window.LivedRoom.warmAll(models);
    setTimeout(() => {
      if (version === selectionVersion && !document.hidden && inView)
        loadHD();
    }, 450);
  } catch (error) {
    if (version !== selectionVersion) return;
    const status = error?.response?.status;
    let message = 'The room download failed. Try opening the scene in a new tab.';
    if (stage === 'script') {
      message = 'The 3D viewer script could not start. Reload the page to retry.';
    } else if (stage === 'graphics' || /WebGL|context creation/i.test(error?.message)) {
      message = 'WebGL 2 could not start. Check hardware acceleration in your browser.';
    } else if ([401, 403].includes(status) || error?.message === 'access') {
      message = 'The model is temporarily unavailable. Please retry.';
    } else if (status) {
      message = 'Room download failed (HTTP ' + status + '). Please retry.';
    } else if (error?.message === 'decode') {
      message = 'The room downloaded, but its geometry or textures could not be decoded.';
    } else if (error?.message === 'invalid') {
      message = 'The room file is incomplete. Please retry the download.';
    }
    get('room-tab').hidden = false;
    get('load-model').hidden = false;
    get('viewer-error').textContent = message;
    get('viewer-error').hidden = false;
    get('viewer-poster').hidden = false;
    if (viewer) viewer.renderer.domElement.hidden = true;
  } finally {
    clearTimeout(hint);
    if (version === selectionVersion) {
      get('viewer-progress').hidden = true;
      get('load-model').disabled = false;
    }
  }
}
const conserveData = mobileViewer || !!navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);
let started = false, inView = !('IntersectionObserver' in window);
get('room-select').onchange = event => {
  started = true;
  previewRoom(Number(event.target.value));
  openRoom();
};
get('load-model').onclick = openRoom;
get('cutaway-toggle').onchange = () => { viewer?.updateVisibility(); viewer?.draw(); };
get('reset-model').onclick = () => viewer?.reset();
get('hide-object').onclick = () => {
  viewer.hideSelected();
  get('show-all').disabled = false;
};
get('frame-object').onclick = () => viewer?.frameSelected();
get('show-all').onclick = () => {
  viewer.showAll();
  get('show-all').disabled = true;
};
function setupInspector() {
  if (mobileViewer && !viewer?.selected) return;
  if (!get('object-details').open || !viewer?.ready || window.__objectViewer) return;
  try {
    window.__objectViewer = new window.LivedRoom.MiniObjectViewer(get('object-mini-stage'));
    window.__objectViewer.setMeshes(viewer.selected);
  } catch {
    window.__objectViewer = null;
    get('object-mini-stage').textContent = 'Object preview unavailable. Use Focus to inspect it in the room.';
  }
}
get('object-details').ontoggle = setupInspector;
if (!atlas.requestFullscreen) get('fullscreen-model').hidden = true;
get('fullscreen-model').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : atlas.requestFullscreen()).catch(() => {});
document.addEventListener('fullscreenchange', () => {get('fullscreen-model').textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';});
get('room-select').replaceChildren(...collection.rooms.map(room => new Option(room.title, room.id)));
const linkedRoom = findRoom(new URLSearchParams(location.search).get('room'));
previewRoom(linkedRoom?.id ?? currentRoom);
if (linkedRoom) { started = true; openRoom(); }
if (!conserveData && window.LivedRoom) {
  const warm = () => {
    if (!started) window.LivedRoom.warmRoom(models[currentRoom].src)
      .then(() => window.LivedRoom.warmAll(models)).catch(() => {});
  };
  setTimeout(warm, 500);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    window.LivedRoom.warmAll(models);
    if (inView && viewer?.currentId === String(currentRoom)) loadHD();
  });
}
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView && viewer?.ready && viewer.currentId === String(currentRoom))
      loadHD();
    if (inView && !started) { started = true; openRoom(); }
  }, {rootMargin:mobileViewer ? '320px 0px' : '1550px 0px'}).observe(atlas);
} else if (!started) { started = true; openRoom(); }

const nav = get('nav-video'), navPath = document.querySelector('.route-line');
let route, routeLength = 0, animation = 0;
function marker() {
  const duration = (route.frames - 1) / route.fps;
  const d = routeLength * Math.min(1, nav.currentTime / duration);
  const p = navPath.getPointAtLength(d), a = navPath.getPointAtLength(Math.max(0, d-2)), b = navPath.getPointAtLength(Math.min(routeLength, d+2));
  document.querySelector('.route-marker').setAttribute('transform', 'translate('+p.x+' '+p.y+') rotate('+Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI+')');
}
function track() {
  marker();
  if (!nav.paused && !nav.ended) animation = requestAnimationFrame(track);
}
nav.onplay = () => {cancelAnimationFrame(animation); track();};
nav.onpause = () => cancelAnimationFrame(animation);
nav.ontimeupdate = nav.onseeked = marker;
function setNavigation(spec) {
  route = routes[String(spec.id)];
  const base = 'assets/simulation/navigation/case-' + pad(spec.id);
  media(nav, base + '-rgb-depth.mp4', base + '-poster.webp', spec.title + ', robot-view RGB and depth');
  get('nav-map').src = base + '-map-hd.webp'; get('nav-map').alt = spec.title + ' overhead route';
  const points = route.points.map(([x,y]) => [1000*x,1125*y]);
  const path = points.map(([x,y],i) => (i ? 'L':'M') + x.toFixed(2)+' '+y.toFixed(2)).join(' ');
  navPath.setAttribute('d', path); document.querySelector('.route-halo').setAttribute('d',path);
  for (const [name, p] of [['.route-start',points[0]],['.route-end',points[points.length-1]]]) {
    const dot = document.querySelector(name); dot.setAttribute('cx',p[0]); dot.setAttribute('cy',p[1]);
  }
  routeLength = navPath.getTotalLength();
  marker();
}
for (const spec of collection.navigation) {
  const button = document.createElement('button');
  button.textContent = spec.title;
  get('nav-choices').append(button);
}
playlist(nav, all('#nav-choices button'), index => setNavigation(collection.navigation[index]));

get('copy-bib').onclick = async () => {
  const value=get('bib-code').textContent.trim();
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(value);
    get('copy-status').textContent='Citation copied.';
  } catch {
    const range=document.createRange(); range.selectNodeContents(get('bib-code'));
    const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
    const ok=document.execCommand('copy');
    get('copy-status').textContent=ok?'Citation copied.':'Citation selected. Use your copy shortcut.';
  }
};

for (const video of all('.overview video')) {
  function resume() {
    if (!document.hidden && video.paused && !video.error && video.readyState >= 2) {
      video.play().catch(() => {});
    }
  }
  video.addEventListener('pause', resume);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pageshow', resume);
}

const demoObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => {
      for (const {target: video, isIntersecting} of entries) {
        if (isIntersecting) {
          video.autoplay = true;
          if (video.hasAttribute('src')) video.play().catch(() => {});
        } else if (video.autoplay) {
          video.autoplay = false;
          video.pause();
        }
      }
    }, {rootMargin: '240px 0px'})
  : null;

function bufferCase(player, src) {
  preloadClip(videoURL(player, src));
}
for (const spec of collection.navigation.slice(1)) {
  bufferCase(nav, 'assets/simulation/navigation/case-' + pad(spec.id) + '-rgb-depth.mp4');
}
for (const button of tasks.slice(1)) {
  bufferCase(get('robot-video'), 'edition/films/' + button.dataset.robot + '.mp4');
}

for (const video of all('video[controls]')) {
  if (demoObserver) demoObserver.observe(video);
  else {
    video.autoplay = true;
    video.play().catch(() => {});
  }
}
