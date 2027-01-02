'use strict';

(function () {

function visible(settings) {
  return Boolean(settings && (
    settings.showActionSafeArea ||
    settings.showTitleSafeArea ||
    settings.showRuleOfThirds ||
    settings.showCenterLines ||
    settings.showSubtitleArea
  ));
}

function lines(settings, width, height) {
  const output = [];
  if (!visible(settings) || width <= 0 || height <= 0) return output;
  if (settings.showActionSafeArea) output.push({ kind: 'action', x: width * 0.035, y: height * 0.035, width: width * 0.93, height: height * 0.93 });
  if (settings.showTitleSafeArea) output.push({ kind: 'title', x: width * 0.05, y: height * 0.05, width: width * 0.9, height: height * 0.9 });
  if (settings.showRuleOfThirds) {
    output.push({ kind: 'third', x1: width / 3, y1: 0, x2: width / 3, y2: height });
    output.push({ kind: 'third', x1: (width * 2) / 3, y1: 0, x2: (width * 2) / 3, y2: height });
    output.push({ kind: 'third', x1: 0, y1: height / 3, x2: width, y2: height / 3 });
    output.push({ kind: 'third', x1: 0, y1: (height * 2) / 3, x2: width, y2: (height * 2) / 3 });
  }
  if (settings.showCenterLines) {
    output.push({ kind: 'center', x1: width / 2, y1: 0, x2: width / 2, y2: height });
    output.push({ kind: 'center', x1: 0, y1: height / 2, x2: width, y2: height / 2 });
  }
  if (settings.showSubtitleArea) {
    // A wide picture keeps its subtitle 10 to 15% above the bottom. On an
    // upright one the phone covers the top 270 and the bottom 490 of 1920.
    output.push(width >= height
      ? { kind: 'subtitle', x: width * 0.05, y: height * 0.85, width: width * 0.9, height: height * 0.05 }
      : { kind: 'subtitle', x: width * 0.05, y: height * 0.14, width: width * 0.9, height: height * 0.605 });
  }
  return output;
}

const COLORS = { title: '#f7d154', subtitle: '#7fd1ff' };

const CHOICES = [
  ['showActionSafeArea', 'Action safe area, 93%'],
  ['showTitleSafeArea', 'Title safe area, 90%'],
  ['showSubtitleArea', 'Subtitle area'],
  ['showRuleOfThirds', 'Rule of thirds'],
  ['showCenterLines', 'Centre lines'],
];

function draw(context, settings, width, height) {
  for (const guide of lines(settings, width, height)) {
    context.save();
    context.strokeStyle = COLORS[guide.kind] || '#e8eef7';
    context.lineWidth = guide.kind === 'center' ? 1.5 : 1;
    context.setLineDash('width' in guide ? [6, 4] : [3, 3]);
    if ('width' in guide) context.strokeRect(guide.x, guide.y, guide.width, guide.height);
    else {
      context.beginPath();
      context.moveTo(guide.x1, guide.y1);
      context.lineTo(guide.x2, guide.y2);
      context.stroke();
    }
    context.restore();
  }
}

const exported = { CHOICES, visible, lines, draw };
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
else globalThis.guideLib = exported;

})();
