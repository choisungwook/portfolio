'use strict';

// The decisions the YouTube sheet makes, without the DOM: which step to show,
// whether the fields would be accepted, and chapter lines from the timeline's
// markers. Loaded as a script on the page and through require in the tests.

(function (root, factory) {
  const exported = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.youtubeLib = exported;
})(globalThis, function () {
  const ADD_CHANNEL = '__add';

  /** The one step the sheet shows. A person sees setup once, then only the
   *  form: nothing about OAuth is on screen after a channel is connected. */
  function step(view, { waiting = false, uploading = false, finished = false, adding = false } = {}) {
    if (uploading || finished) return 'progress';
    if (waiting) return 'waiting';
    if (!view || !view.configured || !view.channels.length || adding) return 'setup';
    return 'form';
  }

  /** The channel to preselect: the one asked for if it is still connected,
   *  otherwise the default. */
  function chosenChannel(view, wanted) {
    const channels = (view && view.channels) || [];
    const found = channels.find((channel) => channel.id === wanted) || channels.find((channel) => channel.isDefault);
    return found ? found.id : channels.length ? channels[0].id : '';
  }

  function parseTags(text) {
    const seen = [];
    for (const part of String(text || '').split(',')) {
      const tag = part.trim();
      if (tag && !seen.includes(tag)) seen.push(tag);
    }
    return seen;
  }

  /** The first thing wrong with what is about to be uploaded, or ''. The same
   *  limits are enforced again in Rust; this is the copy that answers while
   *  typing. */
  function problem({ path, title, description, tags }) {
    if (!path) return 'Choose the video file to upload.';
    const name = String(title || '').trim();
    if (!name) return 'Enter a title.';
    if ([...name].length > 100) return 'The title is over 100 characters.';
    if ([...String(description || '')].length > 5000) return 'The description is over 5,000 characters.';
    if (/[<>]/.test(name) || /[<>]/.test(String(description || ''))) {
      return 'YouTube does not accept < or > in a title or description.';
    }
    const list = parseTags(tags);
    const length = list.reduce((sum, tag) => sum + [...tag].length + (tag.includes(' ') ? 2 : 0), 0) + Math.max(0, list.length - 1);
    if (length > 500) return 'The tags are over 500 characters in total.';
    return '';
  }

  function timestamp(seconds, withHours) {
    const whole = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    const rest = String(whole % 60).padStart(2, '0');
    return withHours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
  }

  /** Chapter lines from named markers, or the reason YouTube would ignore
   *  them. YouTube's rules: the first chapter starts at 0:00, there are at
   *  least three, and each lasts at least ten seconds. */
  function chapters(markers, framesPerSecond, durationFrames) {
    const fps = framesPerSecond > 0 ? framesPerSecond : 30;
    const named = (markers || [])
      .filter((marker) => String(marker.name || '').trim())
      .map((marker) => ({ seconds: Math.floor(marker.frame / fps), name: String(marker.name).trim() }))
      .sort((a, b) => a.seconds - b.seconds);
    if (named.length < 3) return { text: '', problem: 'Chapters need at least three named markers.' };
    if (named[0].seconds !== 0) return { text: '', problem: 'The first named marker must be at the start of the timeline.' };
    const end = durationFrames > 0 ? durationFrames / fps : Infinity;
    for (let index = 0; index < named.length; index += 1) {
      const next = index + 1 < named.length ? named[index + 1].seconds : end;
      if (next - named[index].seconds < 10) {
        return { text: '', problem: `The chapter “${named[index].name}” is shorter than 10 seconds.` };
      }
    }
    const withHours = named[named.length - 1].seconds >= 3600;
    return { text: named.map((chapter) => `${timestamp(chapter.seconds, withHours)} ${chapter.name}`).join('\n'), problem: '' };
  }

  /** Put chapter lines into a description, replacing the block this function
   *  added before so pressing the button twice does not stack two lists. */
  function withChapters(description, text) {
    const lines = String(description || '').split('\n');
    const isChapter = (line) => /^\d+:\d{2}(:\d{2})? \S/.test(line);
    const kept = lines.filter((line) => !isChapter(line));
    while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
    return kept.length ? `${kept.join('\n')}\n\n${text}` : text;
  }

  function megabytes(bytes) {
    return bytes >= 1024 * 1024 * 1024
      ? `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function progressText(sent, total) {
    const percent = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
    return { percent, text: `${megabytes(sent)} of ${megabytes(total)} — ${percent}%` };
  }

  const PRIVACY_LABEL = { private: 'Private', unlisted: 'Unlisted', public: 'Public' };

  /** What to say when the upload is over. YouTube's answer wins over what was
   *  asked for, and a difference is said out loud. */
  function doneText(payload, { title, channel, privacy }) {
    if (!payload.ok) return payload.message || 'The upload failed.';
    const actual = PRIVACY_LABEL[payload.privacy] || PRIVACY_LABEL[privacy] || 'Private';
    const changed = payload.privacy && payload.privacy !== privacy
      ? ` You asked for ${PRIVACY_LABEL[privacy]}; YouTube made it ${actual}.`
      : '';
    return `“${title}” is on ${channel} as ${actual}.${changed} YouTube is still processing it.`;
  }

  function baseName(path) {
    return String(path || '').split(/[\\/]/).pop();
  }

  return { ADD_CHANNEL, step, chosenChannel, parseTags, problem, timestamp, chapters, withChapters, progressText, doneText, baseName, PRIVACY_LABEL };
});
