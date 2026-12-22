'use strict';

// The YouTube sheet: one overlay that shows one step at a time.
//
//   setup    — once: the OAuth client, then "Connect channel"
//   waiting  — the browser is open on Google's sign in
//   form     — channel, file, title, description, visibility; the rest folded
//   progress — the bar while uploading, then the result
//
// What decides the step and checks the fields is youtube.js. Tokens never
// reach this file: Rust hands over channel names and ids only.

(function (root, factory) {
  const exported = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.youtubeUiLib = exported;
})(globalThis, function () {
  function createYoutubeUi(deps) {
    const { api, el, lib, openSheet, closeSheet, reportError, project, storage } = deps;
    const DRAFT_PREFIX = 'makevideo.youtube.draft:';

    const ui = {
      view: null,
      path: '',
      waiting: false,
      adding: false,
      uploading: false,
      finished: null,
      // What was asked for, kept to describe the result.
      sent: null,
      // The upload ended while the sheet was closed, so its result has not
      // been read yet and the next open shows it instead of a fresh form.
      unseen: false,
    };

    const draftKey = () => `${DRAFT_PREFIX}${project().path || ''}`;

    function readDraft() {
      try {
        return JSON.parse(storage.getItem(draftKey()) || 'null') || {};
      } catch (_error) {
        return {};
      }
    }

    function saveDraft() {
      const draft = {
        title: el('yt-title').value,
        description: el('yt-description').value,
        tags: el('yt-tags').value,
        privacy: el('yt-privacy').value,
        synthetic: el('yt-synthetic').checked,
        kids: el('yt-kids').checked,
      };
      try {
        storage.setItem(draftKey(), JSON.stringify(draft));
      } catch (_error) {
        // A full or disabled store loses the draft, not the upload.
      }
    }

    function fields() {
      return {
        path: ui.path,
        title: el('yt-title').value,
        description: el('yt-description').value,
        tags: el('yt-tags').value,
      };
    }

    function selectedChannel() {
      const id = el('yt-channel').value;
      return (ui.view ? ui.view.channels : []).find((channel) => channel.id === id) || null;
    }

    function fillChannels(wanted) {
      const select = el('yt-channel');
      select.textContent = '';
      for (const channel of ui.view.channels) {
        const option = document.createElement('option');
        option.value = channel.id;
        option.textContent = channel.isDefault && ui.view.channels.length > 1 ? `${channel.title} — default` : channel.title;
        select.append(option);
      }
      const add = document.createElement('option');
      add.value = lib.ADD_CHANNEL;
      add.textContent = 'Add another channel…';
      select.append(add);
      select.value = lib.chosenChannel(ui.view, wanted);
      syncChannelExtras();
    }

    function syncChannelExtras() {
      const channel = selectedChannel();
      el('yt-default').checked = Boolean(channel && channel.isDefault);
      // With one channel there is no choice to make, so the question is not asked.
      el('yt-default-row').hidden = ui.view.channels.length < 2;
    }

    function showProblem(text) {
      el('yt-problem').textContent = text || '';
      el('yt-problem').hidden = !text;
    }

    function render() {
      const step = lib.step(ui.view, {
        waiting: ui.waiting,
        adding: ui.adding,
        uploading: ui.uploading,
        finished: Boolean(ui.finished),
      });
      for (const name of ['setup', 'waiting', 'form', 'progress']) {
        el(`yt-${name}`).hidden = name !== step;
      }
      el('yt-heading').textContent =
        step === 'setup' || step === 'waiting' ? 'Connect a YouTube channel'
          : ui.finished ? (ui.finished.ok ? 'Uploaded' : ui.finished.cancelled ? 'Upload cancelled' : 'Upload failed')
            : step === 'progress' ? 'Uploading to YouTube' : 'Upload to YouTube';
      if (step === 'setup') {
        const configured = Boolean(ui.view && ui.view.configured);
        // Once a client is saved the two fields are noise: connecting another
        // channel is one button.
        el('yt-client-fields').hidden = configured && !el('yt-client-fields').dataset.editing;
        el('yt-client-edit').hidden = !configured || Boolean(el('yt-client-fields').dataset.editing);
        el('yt-client-id').value = (ui.view && ui.view.clientId) || '';
        el('yt-client-secret').placeholder = ui.view && ui.view.hasSecret ? 'Saved' : 'Optional';
        // Back and Cancel would be two ways out of the same place.
        const canGoBack = Boolean(ui.view && ui.view.channels.length);
        el('yt-setup-back').hidden = !canGoBack;
        el('yt-setup-close').hidden = canGoBack;
      }
      if (step === 'form') {
        el('yt-file').textContent = ui.path ? lib.baseName(ui.path) : 'No file chosen';
        el('yt-file').title = ui.path;
        const markers = project().markers;
        el('yt-chapters').hidden = !markers.some((marker) => String(marker.name || '').trim());
      }
      if (step === 'progress') {
        const done = ui.finished;
        el('yt-cancel-upload').hidden = Boolean(done);
        // Always a way out: the upload carries on with the sheet hidden.
        el('yt-close').textContent = done ? 'Close' : 'Hide';
        el('yt-close').classList.toggle('primary', Boolean(done));
        el('yt-open-studio').hidden = !(done && done.ok);
        el('yt-retry').hidden = !(done && !done.ok);
        if (done) {
          el('yt-status').textContent = lib.doneText(done, ui.sent);
          if (done.ok) el('yt-bar').style.width = '100%';
        }
      }
    }

    async function refresh() {
      ui.view = await api.youtubeState();
    }

    /** Open the sheet. `path` is the file to offer, normally the render that
     *  just finished. */
    async function open(path) {
      const showResult = ui.finished && ui.unseen;
      ui.unseen = false;
      if (!ui.uploading && !showResult) {
        ui.finished = null;
        ui.adding = false;
        delete el('yt-client-fields').dataset.editing;
        if (path) ui.path = path;
        try {
          await refresh();
        } catch (error) {
          reportError(error, 'youtube:state');
          ui.view = { configured: false, clientId: '', hasSecret: false, channels: [] };
        }
        const draft = readDraft();
        el('yt-title').value = draft.title || project().name;
        el('yt-description').value = draft.description || '';
        el('yt-tags').value = draft.tags || '';
        el('yt-privacy').value = lib.PRIVACY_LABEL[draft.privacy] ? draft.privacy : 'private';
        el('yt-synthetic').checked = Boolean(draft.synthetic);
        el('yt-kids').checked = Boolean(draft.kids);
        el('yt-more').open = false;
        showProblem('');
        showSetupProblem('');
        if (ui.view.channels.length) fillChannels();
      }
      render();
      openSheet('youtube-sheet');
    }

    async function connect() {
      showSetupProblem('');
      const id = el('yt-client-id').value.trim();
      const secret = el('yt-client-secret').value.trim();
      if (!id) {
        showSetupProblem('Enter the OAuth client ID.');
        return;
      }
      try {
        // Only when something was typed: a saved secret is never sent back to
        // the page, so an untouched form must not overwrite it with nothing.
        if (!ui.view.configured || id !== ui.view.clientId || secret) {
          ui.view = await api.youtubeSetClient(id, secret);
          el('yt-client-secret').value = '';
        }
        await api.youtubeConnect();
        ui.waiting = true;
        render();
      } catch (error) {
        showSetupProblem(String(error));
      }
    }

    function showSetupProblem(text) {
      el('yt-setup-problem').textContent = text || '';
      el('yt-setup-problem').hidden = !text;
    }

    function onConnected(payload) {
      ui.waiting = false;
      ui.view = payload.state;
      if (payload.ok) {
        ui.adding = false;
        fillChannels(payload.channelId);
      } else {
        // A cancelled or failed "add another" goes back to the form it came
        // from, so the reason is said there; a first connection stays on setup.
        const backToForm = ui.view.channels.length > 0;
        if (backToForm) {
          ui.adding = false;
          fillChannels();
        }
        if (!payload.cancelled) {
          if (backToForm) showProblem(payload.message);
          else showSetupProblem(payload.message);
          reportError(payload.message, 'youtube:connect');
        }
      }
      render();
    }

    async function start() {
      const problem = lib.problem(fields());
      showProblem(problem);
      const channel = selectedChannel();
      if (problem || !channel) return;
      saveDraft();
      const privacy = el('yt-privacy').value;
      ui.sent = { title: el('yt-title').value.trim(), channel: channel.title, privacy };
      // Set before the call: a file that fails at once can answer with
      // youtube:done before the call itself returns.
      ui.uploading = true;
      ui.finished = null;
      el('yt-bar').style.width = '0%';
      el('yt-status').textContent = `Starting the upload to ${channel.title}…`;
      try {
        await api.youtubeUpload(channel.id, ui.path, {
          title: el('yt-title').value,
          description: el('yt-description').value,
          tags: lib.parseTags(el('yt-tags').value),
          privacy,
          madeForKids: el('yt-kids').checked,
          syntheticMedia: el('yt-synthetic').checked,
        });
      } catch (error) {
        ui.uploading = false;
        showProblem(String(error));
        return;
      }
      render();
    }

    function onProgress(payload) {
      if (!ui.uploading) return;
      const progress = lib.progressText(payload.sentBytes, payload.totalBytes);
      el('yt-bar').style.width = `${progress.percent}%`;
      el('yt-status').textContent = progress.text;
    }

    function onDone(payload) {
      ui.uploading = false;
      ui.finished = payload;
      ui.unseen = el('youtube-sheet').hidden;
      if (!payload.ok && !payload.cancelled) reportError(payload.message || 'Upload failed', 'youtube:upload');
      render();
    }

    async function channelChanged() {
      if (el('yt-channel').value === lib.ADD_CHANNEL) {
        ui.adding = true;
        showSetupProblem('');
        render();
        return;
      }
      syncChannelExtras();
    }

    async function defaultChanged() {
      const channel = selectedChannel();
      if (!channel || !el('yt-default').checked) {
        // A default cannot be unset, only moved, so the box goes back.
        syncChannelExtras();
        return;
      }
      try {
        ui.view = await api.youtubeSetDefault(channel.id);
        fillChannels(channel.id);
      } catch (error) {
        showProblem(String(error));
      }
    }

    async function disconnect() {
      const channel = selectedChannel();
      if (!channel) return;
      const sure = await api.ask(`Disconnect “${channel.title}”? Uploads to it will need a new sign in.`, {
        title: 'Disconnect channel',
        kind: 'warning',
      });
      if (!sure) return;
      try {
        ui.view = await api.youtubeDisconnect(channel.id);
        if (ui.view.channels.length) fillChannels();
        render();
      } catch (error) {
        showProblem(String(error));
      }
    }

    function addChapters() {
      const { markers, framesPerSecond, durationFrames } = project();
      const result = lib.chapters(markers, framesPerSecond, durationFrames);
      showProblem(result.problem);
      if (result.problem) return;
      el('yt-description').value = lib.withChapters(el('yt-description').value, result.text);
    }

    function close() {
      if (ui.waiting) api.youtubeCancelConnect();
      // An upload keeps running with the sheet closed; opening it again shows
      // the same progress.
      closeSheet('youtube-sheet');
    }

    function wire() {
      el('yt-connect').addEventListener('click', () => void connect());
      el('yt-client-edit').addEventListener('click', () => {
        el('yt-client-fields').dataset.editing = 'true';
        render();
      });
      el('yt-credentials').addEventListener('click', () => void api.youtubeOpen('credentials', ''));
      el('yt-setup-back').addEventListener('click', () => {
        ui.adding = false;
        fillChannels();
        render();
      });
      el('yt-waiting-cancel').addEventListener('click', () => api.youtubeCancelConnect());
      el('yt-channel').addEventListener('change', () => void channelChanged());
      el('yt-default').addEventListener('change', () => void defaultChanged());
      el('yt-disconnect').addEventListener('click', () => void disconnect());
      el('yt-file-pick').addEventListener('click', async () => {
        const picked = await api.pickVideoFile();
        if (picked) {
          ui.path = picked;
          showProblem('');
          render();
        }
      });
      el('yt-chapters').addEventListener('click', addChapters);
      // A message about a field goes away once that field is being fixed.
      el('yt-form').addEventListener('input', () => showProblem(''));
      el('yt-start').addEventListener('click', () => void start());
      el('yt-cancel-upload').addEventListener('click', () => api.youtubeCancelUpload());
      el('yt-open-studio').addEventListener('click', () => void api.youtubeOpen('studio', ui.finished.videoId));
      el('yt-retry').addEventListener('click', () => {
        ui.finished = null;
        render();
      });
      for (const id of ['yt-setup-close', 'yt-form-close', 'yt-close']) {
        el(id).addEventListener('click', close);
      }
      api.onYoutubeConnected(onConnected);
      api.onYoutubeProgress(onProgress);
      api.onYoutubeDone(onDone);
    }

    return { open, wire, onConnected, onProgress, onDone, state: ui };
  }

  return { createYoutubeUi };
});
