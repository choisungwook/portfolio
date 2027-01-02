'use strict';

// The bins and timelines beside the media list. A bin is a name over some of
// the files; a timeline is one cut of the project. Both live in the document,
// so everything here is an edit that can be undone.

(function (root, factory) {
  const exported = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.mediaPoolLib = exported;
})(globalThis, function () {
  /** `base`, or `base 2`, `base 3`… when it is taken. */
  function freeName(taken, base) {
    const names = new Set(taken);
    if (!names.has(base)) return base;
    let number = 2;
    while (names.has(`${base} ${number}`)) number += 1;
    return `${base} ${number}`;
  }

  /** The commands that put files in `to` ('' takes them out of every bin). A
   *  file moved here is in one bin at a time, which is what dragging it from
   *  one folder to another means. */
  function moveToBin(bins, assetIds, to) {
    const moving = new Set(assetIds);
    const commands = [];
    for (const [name, ids] of Object.entries(bins || {})) {
      const next = ids.filter((id) => !moving.has(id));
      if (name === to) next.push(...assetIds);
      if (next.length !== ids.length || name === to) {
        commands.push({ op: 'setBin', name, assetIds: next });
      }
    }
    return commands;
  }

  const timelineNames = (project) =>
    [project.timelineName || 'Timeline 1', ...Object.keys(project.timelines || {})].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }));

  function createMediaPool(deps) {
    const { state, el, L, edit, renderAssets, inlineEdit, openContextMenu, afterTimelineChange } = deps;

    const bins = () => state.project.bins || {};
    const icon = (name) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 20 20');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', `#icon-${name}`);
      svg.appendChild(use);
      return svg;
    };

    function row(iconName, label, detail, current) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      if (current) button.setAttribute('aria-current', 'true');
      const text = document.createElement('span');
      text.textContent = label;
      const count = document.createElement('span');
      count.className = 'dim';
      count.textContent = detail;
      button.append(icon(iconName), text, count);
      item.appendChild(button);
      return item;
    }

    function render() {
      if (state.activeBin && !Object.hasOwn(bins(), state.activeBin)) state.activeBin = '';
      const all = row('folder', 'All media', state.project.assets.length, !state.activeBin);
      all.dataset.bin = '';
      el('bin-list').replaceChildren(all, ...Object.entries(bins()).map(([name, ids]) => {
        const item = row('folder', name, ids.length, name === state.activeBin);
        item.dataset.bin = name;
        return item;
      }));
      el('pool-heading').textContent = state.activeBin || 'All media';
      const current = state.project.timelineName;
      el('timeline-list').replaceChildren(...timelineNames(state.project).map((name) => {
        const item = row('timeline', name, '', name === current);
        item.dataset.timeline = name;
        return item;
      }));
      el('program-heading').textContent = current || 'Program Monitor';
    }

    function showBin(name) {
      state.activeBin = name;
      render();
      renderAssets();
    }

    const rowOf = (key, name) => [...document.querySelectorAll(`[data-${key}]`)]
      .find((node) => node.dataset[key] === name);

    async function newBin() {
      const name = freeName(Object.keys(bins()), 'Bin');
      if (await edit({ op: 'setBin', name, assetIds: [] }) === null) return;
      showBin(name);
      renameBin(name);
    }

    function renameBin(name) {
      inlineEdit(rowOf('bin', name), name, false, async (typed) => {
        const next = typed.trim();
        if (!next || Object.hasOwn(bins(), next)) return;
        if (state.activeBin === name) state.activeBin = next;
        await edit(
          { op: 'setBin', name: next, assetIds: bins()[name] },
          { op: 'setBin', name, assetIds: null },
        );
      });
    }

    async function changeTimeline(command) {
      if (await edit(command) === null) return false;
      afterTimelineChange();
      return true;
    }

    async function newTimeline(settings) {
      const name = freeName(timelineNames(state.project), 'Timeline');
      if (await changeTimeline({ op: 'createTimeline', name, settings })) renameTimeline(name);
    }

    function renameTimeline(name) {
      inlineEdit(rowOf('timeline', name), name, false, async (typed) => {
        const to = typed.trim();
        if (to) await edit({ op: 'renameTimeline', name, to });
      });
    }

    function openTimeline(name) {
      if (name === state.project.timelineName) return Promise.resolve(true);
      return changeTimeline({ op: 'switchTimeline', name });
    }

    async function duplicateTimeline(name) {
      const copy = freeName(timelineNames(state.project), `${name} copy`);
      // A copy is always of the timeline being edited, so go there first.
      if (await openTimeline(name)) await edit({ op: 'saveTimeline', name: copy });
    }

    function newTimelineMenu(event) {
      const { width, height, rate } = state.project.settings;
      const sizes = [[width, height, 'Same size'], [1920, 1080, 'Wide'], [1080, 1920, 'Vertical'], [1080, 1080, 'Square']]
        .filter(([w, h], index) => index === 0 || w !== width || h !== height);
      openContextMenu(event, sizes.map(([w, h, label]) => ({
        label: `${label} (${w} × ${h})`,
        run: () => newTimeline({ width: w, height: h, rate }),
      })));
    }

    /** What an asset can be asked to do besides being dragged. */
    function assetMenu(assetId) {
      const inBin = Object.values(bins()).some((ids) => ids.includes(assetId));
      return [
        ...Object.keys(bins()).filter((name) => !bins()[name].includes(assetId))
          .map((name) => ({ label: `Move to ${name}`, run: () => edit(...moveToBin(bins(), [assetId], name)) })),
        ...(inBin ? [{ label: 'Take Out of Bin', run: () => edit(...moveToBin(bins(), [assetId], '')) }] : []),
        { label: 'Remove from Project', run: () => edit({ op: 'removeAsset', assetId }) },
      ];
    }

    /** A file let go over a bin. True when it was, so the timeline is not asked. */
    function dropAsset(assetId, x, y) {
      const target = binAt(x, y);
      if (!target) return false;
      const commands = moveToBin(bins(), [assetId], target.dataset.bin);
      if (commands.length) void edit(...commands);
      return true;
    }

    function binAt(x, y) {
      const hit = document.elementFromPoint(x, y);
      return hit ? hit.closest('[data-bin]') : null;
    }

    function markDropTarget(target) {
      for (const node of el('bin-list').children) node.classList.toggle('drop-target', node === target);
    }

    function wire() {
      el('btn-new-bin').addEventListener('click', newBin);
      el('btn-new-timeline').addEventListener('click', newTimelineMenu);
      el('bin-list').addEventListener('click', (event) => {
        const item = event.target.closest('[data-bin]');
        if (item) showBin(item.dataset.bin);
      });
      el('timeline-list').addEventListener('click', (event) => {
        const item = event.target.closest('[data-timeline]');
        if (item) void openTimeline(item.dataset.timeline);
      });
      el('bin-list').addEventListener('contextmenu', (event) => {
        const name = event.target.closest('[data-bin]')?.dataset.bin;
        event.preventDefault();
        openContextMenu(event, name
          ? [
            { label: 'Rename Bin', run: () => renameBin(name) },
            { label: 'Delete Bin, Keep Files', run: () => edit({ op: 'setBin', name, assetIds: null }) },
          ]
          : [{ label: 'New Bin', run: newBin }]);
      });
      el('timeline-list').addEventListener('contextmenu', (event) => {
        const name = event.target.closest('[data-timeline]')?.dataset.timeline;
        if (!name) return;
        event.preventDefault();
        openContextMenu(event, [
          { label: 'Rename Timeline', run: () => renameTimeline(name) },
          { label: 'Duplicate Timeline', run: () => duplicateTimeline(name) },
          ...(name === state.project.timelineName
            ? []
            : [{ label: 'Delete Timeline', run: () => edit({ op: 'deleteTimeline', name }) }]),
        ]);
      });
      el('asset-list').addEventListener('contextmenu', (event) => {
        const item = event.target.closest('.asset');
        if (!item || !L.findAsset(state.project, item.dataset.id)) return;
        event.preventDefault();
        openContextMenu(event, assetMenu(item.dataset.id));
      });
    }

    return { render, wire, binAt, dropAsset, markDropTarget, showBin };
  }

  return { createMediaPool, freeName, moveToBin, timelineNames };
});
