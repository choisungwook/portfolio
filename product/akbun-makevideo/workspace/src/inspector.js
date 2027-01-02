'use strict';

(function () {

function findClip(project, clipId) {
  for (const track of (project && project.tracks) || []) {
    const clip = (track.clips || []).find((entry) => entry.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

function findAsset(project, assetId) {
  return ((project && project.assets) || []).find((asset) => asset.id === assetId) || null;
}

function clipTargets(project, clipId) {
  const selected = findClip(project, clipId);
  if (!selected) return null;
  const linked = selected.clip.linkGroup
    ? project.tracks.flatMap((track) => (track.clips || [])
      .filter((clip) => clip.linkGroup === selected.clip.linkGroup)
      .map((clip) => ({ track, clip })))
    : [selected];
  const video = linked.find((entry) => entry.track.kind === 'video') || null;
  let audio = linked.find((entry) => entry.track.kind === 'audio') || null;
  if (!audio && video) {
    const asset = findAsset(project, video.clip.assetId);
    if (asset && asset.kind === 'video' && asset.hasAudio) audio = video;
  }
  return { selected, video, audio };
}

function activeTab(targets, preferred) {
  if (!targets) return null;
  if (preferred === 'video' && targets.video) return 'video';
  if (preferred === 'audio' && targets.audio) return 'audio';
  const selectedKind = targets.selected.track.kind;
  if (selectedKind === 'video' && targets.video) return 'video';
  if (selectedKind === 'audio' && targets.audio) return 'audio';
  return targets.video ? 'video' : targets.audio ? 'audio' : null;
}

/** The property groups a selection has, in the order the tab bar shows them. A
 *  layer has one; a clip has a Video and an Audio group when it carries them. */
function availableTabs({ item, targets, transition }) {
  if (item) return ['video'];
  if (!targets) return [];
  const tabs = [];
  if (targets.video) tabs.push('video');
  if (targets.audio) tabs.push('audio');
  if (transition) tabs.push('transition');
  return tabs;
}

function inspectorTitle({ item, subtitle, targets }) {
  if (item) {
    const kind = item.content && item.content.kind;
    if (kind === 'text') return subtitle ? 'Subtitle' : 'Text';
    if (kind === 'shape') return 'Shape';
    if (kind === 'videoOverlay') return 'Picture in Picture';
    return 'Inspector';
  }
  if (!targets) return 'Inspector';
  return targets.selected.track.kind === 'audio' ? 'Audio clip' : 'Video clip';
}

function subtitleShade(background) {
  const color = (background && background.color) || '#0e1116d9';
  const alpha = color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1;
  return { on: Boolean(background), color: color.slice(0, 7), opacity: Math.round(alpha * 100) };
}

function subtitleBackground(on, color, opacity, fontSize, previous) {
  if (!on) return null;
  const alpha = Math.round(Math.max(0, Math.min(100, opacity)) * 2.55).toString(16).padStart(2, '0');
  if (previous) return { ...previous, color: `${color}${alpha}` };
  return {
    color: `${color}${alpha}`,
    paddingX: Math.round(fontSize * 0.5),
    paddingY: Math.round(fontSize * 0.2),
    radius: Math.round(fontSize * 0.15),
  };
}

const NEUTRAL_PICTURE = Object.freeze({ flipH: false, flipV: false, brightness: 0, contrast: 0, saturation: 0 });

/** A clip's picture settings with every field present. A clip that was never
 *  mirrored or corrected has no `picture` at all in the project file. */
function pictureOf(clip) {
  return { ...NEUTRAL_PICTURE, ...((clip && clip.picture) || {}) };
}

function hasColor(picture) {
  return picture.brightness !== 0 || picture.contrast !== 0 || picture.saturation !== 0;
}

/** A slider value as the model stores it: a number in -1..1, and 0 for
 *  anything that is not a number. */
function colorValue(raw) {
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

/** Whether loudness levelling has changed the clip. A project file leaves the
 *  gain out when it is 1. */
function isLevelled(clip) {
  const gain = clip && Number.isFinite(clip.gain) ? clip.gain : 1;
  // Half a hundredth of a decibel: below it the meter's own rounding is larger.
  return Math.abs(gain - 1) > 5e-4;
}

/** The levelling gain as the decibels it adds or takes away, "+5.2 dB". Empty
 *  when the clip is not levelled, so the label takes no room until it says
 *  something. */
function levelLabel(clip) {
  if (!isLevelled(clip)) return '';
  const decibels = 20 * Math.log10(clip.gain);
  const rounded = Math.round(decibels * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

const DEFAULT_FONT = 'sans-serif';

/** What the family and weight lists show for a saved font value. A font this
 *  machine lacks stays in the list and says so, because the text is drawn in
 *  another one and nothing else on screen would tell. */
function fontChoice(fonts, value) {
  const wanted = value || DEFAULT_FONT;
  const names = fonts.map((font) => font.name);
  const found = fonts.find((font) => font.name === wanted) ||
    fonts.find((font) => font.faces.some((face) => face.value === wanted));
  if (found) {
    const exact = found.faces.some((face) => face.value === wanted);
    return {
      families: [DEFAULT_FONT, ...names],
      family: found.name,
      faces: found.faces,
      value: exact ? wanted : found.faces[0].value,
    };
  }
  // Before the list has loaded nothing can be called missing.
  const missing = wanted !== DEFAULT_FONT && fonts.length > 0;
  return {
    families: [...(wanted === DEFAULT_FONT ? [] : [wanted]), DEFAULT_FONT, ...names],
    family: wanted,
    faces: [{ value: wanted, label: missing ? 'Not installed' : 'Regular' }],
    value: wanted,
  };
}

const exported = {
  fontChoice, clipTargets, activeTab, availableTabs, inspectorTitle, subtitleShade, subtitleBackground,
  pictureOf, hasColor, colorValue, isLevelled, levelLabel,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = exported;
} else {
  globalThis.inspectorLib = exported;
}
})();
