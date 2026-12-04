// On-device continuous speech from licensed tonal recordings. See credits/cantonese-audio.txt.
(() => {
  'use strict';
  const digits = '零一二三四五六七八九';

  function expandNumber(value, year) {
    if (year || value.length > 4 || value.startsWith('0')) return Array.from(value, d => digits[d]).join('');
    let result = '', zero = false;
    for (let i = 0; i < value.length; i++) {
      const n = Number(value[i]), power = value.length - i - 1;
      if (!n) { zero = true; continue; }
      if (zero) result += '零';
      if (!(n === 1 && power === 1 && !result)) result += digits[n];
      result += ['', '十', '百', '千'][power];
      zero = false;
    }
    return result;
  }

  function sequence(text, data) {
    const normalized = text.normalize('NFKC')
      .replace(/([0-9]+)\.([0-9]+)/g, (_, whole, fraction) => expandNumber(whole, false) + '點' + expandNumber(fraction, true))
      .replace(/[0-9]+/g, (v, i, s) => expandNumber(v, s[i + v.length] === '年'));
    const chars = Array.from(normalized);
    const units = [];
    let pause = 0;
    for (let i = 0; i < chars.length;) {
      const char = chars[i];
      if (/[。.!?;；\n…]/u.test(char)) { pause = Math.max(pause, 0.32); i++; continue; }
      if (/[，,、:：\s]/u.test(char)) { pause = Math.max(pause, 0.15); i++; continue; }
      if (/[\p{P}\p{S}\p{M}]/u.test(char)) { i++; continue; }
      if (units.length && pause) units.push(-Math.round(pause * data.rate));
      pause = 0;
      let reading, length = Math.min(data.maxWordLength, chars.length - i);
      while (length > 1) {
        reading = data.words[chars.slice(i, i + length).join('')];
        if (Array.isArray(reading)) break;
        length--;
      }
      if (length > 1) units.push(...reading);
      else {
        const syllable = data.characters[char];
        if (syllable === undefined) throw new Error('站内声音暂未收录「' + char + '」，可切换设备声音朗读。');
        units.push(syllable);
      }
      i += length;
    }
    return units;
  }

  window.createCantoneseAudio = function () {
    const Context = window.AudioContext || window.webkitAudioContext;
    const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    let context, loading, source;
    function unlock() {
      if (!Context) return Promise.reject(new Error('这个浏览器不支持站内语音播放。'));
      if (!context) context = new Context();
      return context.state === 'running' ? Promise.resolve() : context.resume();
    }
    async function load() {
      const [table, audio] = await Promise.all([
        fetch('assets/cantonese-readings.json'), fetch('assets/cantonese-clips.mp3')
      ]);
      if (!table.ok || !audio.ok) throw new Error();
      const [data, bytes] = await Promise.all([table.json(), audio.arrayBuffer()]);
      data.maxWordLength = Object.keys(data.words).reduce((n, w) => Math.max(n, Array.from(w).length), 1);
      const decoder = OfflineContext ? new OfflineContext(1, 1, data.rate) : context;
      const recording = await decoder.decodeAudioData(bytes);
      return { data, recording };
    }
    async function play(text, isCurrent, started) {
      await unlock();
      if (!loading) loading = load().catch(() => { loading = null; throw new Error('站内声音载入失败，请联网再试。'); });
      const { data, recording } = await loading;
      if (!isCurrent()) return;
      const units = sequence(text, data);
      if (!units.length) return;
      const scale = recording.sampleRate / data.rate;
      const spans = units.map(unit => {
        if (unit < 0) return { length: Math.round(-unit * scale), silence:true };
        const [offset, length] = data.clips[unit];
        return { offset:Math.round(offset * scale), length:Math.round(length * scale) };
      });
      // Blend the edges of adjacent sounds, then send a single waveform to the speaker.
      const overlap = Math.round(recording.sampleRate * 0.003);
      let frames = 0, previousLength = 0;
      for (const span of spans) {
        if (!span.silence) frames -= Math.min(overlap, previousLength, span.length);
        span.start = frames; frames += span.length;
        previousLength = span.silence ? 0 : span.length;
      }
      const buffer = context.createBuffer(1, frames, recording.sampleRate);
      const out = buffer.getChannelData(0), samples = recording.getChannelData(0);
      for (const span of spans) {
        if (span.silence) continue;
        for (let j = 0; j < span.length; j++) out[span.start+j] += samples[span.offset+j] || 0;
      }
      const node = context.createBufferSource();
      source = node; node.buffer = buffer; node.connect(context.destination);
      return new Promise((resolve, reject) => {
        node.onended = () => { if (source === node) source = null; node.disconnect(); resolve(); };
        try { node.start(); started(); } catch (error) { node.disconnect(); source = null; reject(error); }
      });
    }
    function stop() { if (source) { source.stop(); source = null; } }
    return { unlock, play, stop };
  };
})();
