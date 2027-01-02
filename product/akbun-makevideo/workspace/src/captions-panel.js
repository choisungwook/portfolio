'use strict';

// Every caption on the timeline as one list, to read through and correct.
(function (root, factory) {
  const exported = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.makevideoCaptionsPanel = exported;
})(globalThis, function () {
  const $ = (id) => document.getElementById(id);
  let options = {};

  function projectRate() {
    const rate = options.project?.()?.settings?.rate || { num: 30, den: 1 };
    return Number(rate.num) / Math.max(1, Number(rate.den));
  }

  function captionItems() {
    const items = [];
    for (const track of options.project?.()?.tracks || []) {
      if (track.kind !== 'subtitle') continue;
      for (const item of track.visualItems || []) {
        if (item.content?.kind === 'text') items.push({ track, item });
      }
    }
    return items.sort((left, right) => left.item.start - right.item.start);
  }

  function timeInput(value, field, label) {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = '0.001';
    input.value = value.toFixed(3);
    input.dataset[field] = '';
    input.setAttribute('aria-label', label);
    return input;
  }

  function renderCaptions() {
    if ($('captions-view').hidden) return;
    const list = $('caption-editor-list');
    if (!list) return;
    const captions = captionItems();
    const framesPerSecond = projectRate();
    list.replaceChildren();
    for (const { track, item } of captions) {
      const row = document.createElement('article');
      row.className = 'caption-editor-row';
      row.dataset.captionId = item.id;
      const heading = document.createElement('div');
      heading.className = 'caption-editor-heading';
      const trackName = document.createElement('span');
      trackName.textContent = track.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'small danger-text';
      remove.dataset.captionDelete = '';
      remove.textContent = 'Delete';
      heading.append(trackName, remove);
      const time = document.createElement('div');
      time.className = 'caption-editor-time';
      time.append(
        timeInput(item.start / framesPerSecond, 'captionStart', 'Caption start in seconds'),
        timeInput((item.start + item.duration) / framesPerSecond, 'captionEnd', 'Caption end in seconds'),
      );
      const text = document.createElement('textarea');
      text.rows = 2;
      text.dataset.captionText = '';
      text.setAttribute('aria-label', 'Caption text');
      text.value = item.content.text || '';
      row.append(heading, time, text);
      list.append(row);
    }
    $('caption-count').textContent = captions.length ? `${captions.length} caption${captions.length === 1 ? '' : 's'}` : '';
    $('caption-editor-empty').hidden = captions.length > 0;
  }

  async function updateCaption(row) {
    const found = captionItems().find(({ item }) => item.id === row.dataset.captionId);
    if (!found) return;
    const framesPerSecond = projectRate();
    const start = Math.max(0, Math.round(Number(row.querySelector('[data-caption-start]').value) * framesPerSecond));
    const enteredEnd = Math.round(Number(row.querySelector('[data-caption-end]').value) * framesPerSecond);
    const end = Math.max(start + 1, enteredEnd);
    const text = row.querySelector('[data-caption-text]').value;
    await options.edit?.(
      { op: 'setVisualContent', itemId: found.item.id, content: { ...found.item.content, text } },
      { op: 'setVisualTiming', itemId: found.item.id, start, duration: end - start },
    );
    renderCaptions();
  }

  async function removeCaption(row) {
    await options.edit?.({ op: 'removeVisualItem', itemId: row.dataset.captionId });
    renderCaptions();
  }

  function initialize(given) {
    options = given;
    $('caption-editor-list').addEventListener('change', (event) => {
      const row = event.target.closest('[data-caption-id]');
      if (row) void updateCaption(row);
    });
    $('caption-editor-list').addEventListener('click', (event) => {
      const row = event.target.closest('[data-caption-delete]')?.closest('[data-caption-id]');
      if (row) void removeCaption(row);
    });
  }

  return { initialize, renderCaptions };
});
