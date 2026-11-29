'use strict';

// View state that exists only while presenting. None of it is part of the
// deck, and entering the presentation starts it fresh.
// build is how many animation clicks of the current slide have played.
const presentView = { blank: '', laser: false, jump: '', overview: false, overviewIndex: 0, build: 0 };
const presentSlide = $('present-slide');
const presentOverview = $('present-overview');

// entering plays the entrance of the shapes whose click was just reached.
function renderPresent(entering = false) {
  const { width, height } = deckSize();
  const current = state.deck.slides[state.presentIndex];
  presentSlide.innerHTML = L.renderSlideSvg(current, {
    width,
    height,
    number: state.showNumbers ? state.presentIndex + 1 : 0,
    build: presentView.build,
    entering,
  });
  for (const group of presentSlide.querySelectorAll('[data-enter]')) {
    const { keyframes, duration } = L.entranceKeyframes(current.shapes[Number(group.dataset.enter)], width, height);
    if (!keyframes.length) continue;
    // CSSOM, not a style attribute: the CSP blocks inline styles.
    group.style.transformBox = 'fill-box';
    group.style.transformOrigin = 'center';
    group.animate(keyframes, { duration, easing: 'ease-out', fill: 'both' });
  }
  renderPresentChrome();
}

function renderPresentChrome() {
  const blank = $('present-blank');
  blank.hidden = !presentView.blank;
  blank.dataset.color = presentView.blank;
  const jump = $('present-jump');
  jump.hidden = !presentView.jump;
  jump.textContent = presentView.jump;
  present.classList.toggle('laser', presentView.laser);
  present.classList.toggle('overview', presentView.overview);
  presentOverview.hidden = !presentView.overview;
}

let presentationOwnsFullscreen = false;

async function enterPresent() {
  if (state.presenting) return;
  Object.assign(presentView, { blank: '', laser: false, jump: '', overview: false, build: 0 });
  state.presenting = true;
  state.presentIndex = state.current;
  present.hidden = false;
  renderPresent();
  try {
    await window.api.setFullscreen(true);
    presentationOwnsFullscreen = true;
  } catch (error) {
    state.presenting = false;
    present.hidden = true;
    await window.api.message(String(error), {
      title: 'Cannot start presentation',
      kind: 'error',
    });
  }
}

async function exitPresent(restoreWindow = true) {
  if (!state.presenting) return;
  state.presenting = false;
  present.hidden = true;
  presentOverview.innerHTML = '';
  const leaveFullscreen = presentationOwnsFullscreen;
  presentationOwnsFullscreen = false;
  if (restoreWindow && leaveFullscreen) {
    try {
      await window.api.setFullscreen(false);
    } catch (_) {}
  }
}

// Jumping to a slide starts it before its first animation click.
function presentGo(index, build = 0) {
  const next = Math.max(0, Math.min(state.deck.slides.length - 1, index));
  if (next === state.presentIndex && build === presentView.build) return;
  state.presentIndex = next;
  presentView.build = build;
  renderPresent();
}

// Forward plays the next animation click before leaving the slide; back
// undoes one click, and from a slide's start returns to the previous slide
// with all of its animations shown.
function presentStep(direction) {
  const clicks = L.slideClicks(state.deck.slides[state.presentIndex]);
  if (direction > 0 && presentView.build < clicks) {
    presentView.build += 1;
    renderPresent(true);
  } else if (direction < 0 && presentView.build > 0) {
    presentView.build -= 1;
    renderPresent();
  } else if (direction < 0) {
    const previous = Math.max(0, state.presentIndex - 1);
    if (previous !== state.presentIndex) presentGo(previous, L.slideClicks(state.deck.slides[previous]));
  } else if (direction > 0 && state.presentIndex < state.deck.slides.length - 1) {
    presentGo(state.presentIndex + 1);
  }
}

// --- overview grid ------------------------------------------------------------

function openOverview() {
  const { width, height } = deckSize();
  presentOverview.innerHTML = state.deck.slides
    .map((s, i) =>
      `<button type="button" data-index="${i}">${L.renderSlideSvg(s, { width, height, number: 0 })}` +
      `<span>${i + 1}</span></button>`)
    .join('');
  presentView.overview = true;
  presentView.overviewIndex = state.presentIndex;
  markOverview();
}

function closeOverview(index) {
  presentView.overview = false;
  presentOverview.innerHTML = '';
  if (index === undefined) renderPresentChrome();
  else {
    presentGo(index);
    renderPresentChrome();
  }
}

function markOverview() {
  renderPresentChrome();
  for (const button of presentOverview.children) {
    button.classList.toggle('current', Number(button.dataset.index) === presentView.overviewIndex);
  }
  presentOverview.children[presentView.overviewIndex]?.scrollIntoView({ block: 'nearest' });
}

function overviewColumns() {
  return getComputedStyle(presentOverview).gridTemplateColumns.split(' ').length || 1;
}

function overviewKey(key) {
  const last = state.deck.slides.length - 1;
  const moves = {
    ArrowRight: 1,
    ArrowLeft: -1,
    ArrowDown: overviewColumns(),
    ArrowUp: -overviewColumns(),
  };
  if (key in moves) {
    presentView.overviewIndex = Math.max(0, Math.min(last, presentView.overviewIndex + moves[key]));
    markOverview();
  } else if (key === 'Home' || key === 'End') {
    presentView.overviewIndex = key === 'Home' ? 0 : last;
    markOverview();
  } else if (key === 'Enter' || key === ' ') {
    closeOverview(presentView.overviewIndex);
  } else if (key === 'Escape' || key.toLowerCase() === 'o') {
    closeOverview();
  }
}

presentOverview.addEventListener('click', (event) => {
  event.stopPropagation();
  const button = event.target.closest('[data-index]');
  if (button) closeOverview(Number(button.dataset.index));
});

// --- keyboard -------------------------------------------------------------------

// Every key reaches here while presenting, and none of them leaks into the
// editor shortcuts. Digits build a slide number that Enter jumps to; any
// other key throws the half-typed number away.
function presentKey(event) {
  const { key } = event;
  if (presentView.overview) {
    overviewKey(key);
    return;
  }
  const letter = key.length === 1 ? key.toLowerCase() : '';
  // A blanked screen comes back on the next key without also acting on it,
  // so the audience sees the slide they left rather than the one after it.
  if (presentView.blank && key !== 'Escape' && letter !== 'b' && letter !== 'w') {
    presentView.blank = '';
    presentView.jump = '';
    renderPresentChrome();
    return;
  }
  if (/^[0-9]$/.test(key)) {
    presentView.jump = (presentView.jump + key).slice(-4);
    renderPresentChrome();
    return;
  }
  if (presentView.jump && key === 'Backspace') {
    presentView.jump = presentView.jump.slice(0, -1);
    renderPresentChrome();
    return;
  }
  const jump = presentView.jump;
  presentView.jump = '';
  if (jump && key === 'Enter') {
    presentGo(Number(jump) - 1);
    renderPresentChrome();
    return;
  }
  if (key === 'Escape') {
    exitPresent();
    return;
  }
  if (letter === 'b' || letter === 'w') {
    const color = letter === 'b' ? 'black' : 'white';
    presentView.blank = presentView.blank === color ? '' : color;
  } else if (letter === 'l') {
    presentView.laser = !presentView.laser;
  } else if (letter === 'o') {
    openOverview();
    return;
  } else if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(key)) {
    presentStep(1);
  } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key)) {
    presentStep(-1);
  } else if (key === 'Home') {
    presentGo(0);
  } else if (key === 'End') {
    presentGo(state.deck.slides.length - 1);
  }
  renderPresentChrome();
}

present.addEventListener('click', () => {
  if (presentView.blank) {
    presentView.blank = '';
    renderPresentChrome();
  } else {
    presentStep(1);
  }
});

present.addEventListener('pointermove', (event) => {
  if (!presentView.laser) return;
  $('present-laser').style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
});
window.api.onFullscreenChanged((fullscreen) => {
  if (fullscreen && state.presenting) {
    presentationOwnsFullscreen = true;
  } else if (!fullscreen && state.presenting && presentationOwnsFullscreen) {
    exitPresent(false);
  }
});

window.api.onGuidelinesChanged((enabled) => {
  state.showGuidelines = enabled;
  renderCanvas();
});

// --- toolbar and application menu ------------------------------------------------------------------

// Every menu item, by the data-command in the markup. The keyboard shortcuts
// call the same functions, so a command cannot behave one way from the menu
// and another from the key.
