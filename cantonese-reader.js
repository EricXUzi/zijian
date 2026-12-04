(() => {
  'use strict';

  function cantoneseVoice(voices) {
    const candidates = voices.filter(voice => {
      if (!voice.localService) return false;
      const lang = voice.lang.replaceAll('_', '-').toLowerCase();
      return /^(?:zh-)?yue(?:-|$)/.test(lang) || /^zh-(?:hant-)?(?:hk|mo)(?:-|$)/.test(lang) ||
        (/^zh(?:-|$)/.test(lang) && /cantonese|粵語|粤语|廣東話|广东话/i.test(voice.name));
    });
    return candidates.find(v => /[-_]hk(?:[-_]|$)/i.test(v.lang)) || candidates[0];
  }

  // Give the voice the whole sentence, including punctuation. Bound very long passages for mobile engines.
  function speechChunks(text) {
    const chars = Array.from(text);
    const chunks = [];
    const limit = 140;
    for (let start = 0; start < chars.length;) {
      let end = Math.min(start + limit, chars.length);
      if (end < chars.length) {
        let sentenceEnd = 0, phraseEnd = 0;
        for (let i = start; i < end; i++) {
          if (/[。！？!?；;\n]/u.test(chars[i])) sentenceEnd = i + 1;
          else if (/[，,、：:\s]/u.test(chars[i])) phraseEnd = i + 1;
        }
        end = sentenceEnd || phraseEnd || end;
        while (end < chars.length && /[」』”）】。！？!?…]/u.test(chars[end])) end++;
      }
      const chunk = chars.slice(start, end).join('');
      if (chunk.trim()) chunks.push(chunk);
      start = end;
    }
    return chunks;
  }

  window.createCantoneseReader = function () {
    const button = document.getElementById('sentence-read');
    const label = document.getElementById('read-label');
    const icon = document.getElementById('read-icon');
    const status = document.getElementById('read-status');
    const preference = document.getElementById('read-voice');
    const siteAudio = window.createCantoneseAudio();
    try { if (localStorage.getItem('zijian.voice') === 'device') preference.value = 'device'; } catch { /* Optional preference. */ }
    const synth = window.speechSynthesis;
    const available = synth && typeof window.SpeechSynthesisUtterance === 'function';
    let text = '', active = null, timer;

    function finish(message = '') {
      const session = active;
      active = null;
      clearTimeout(timer);
      if (session) siteAudio.stop();
      if (session?.utterance) synth.cancel();
      label.textContent = '粤语朗读';
      icon.setAttribute('href', '#icon-speaker');
      status.textContent = message;
    }

    async function useSiteVoice(session, reason = '') {
      if (active !== session || session.site) return;
      session.site = true;
      clearTimeout(timer);
      if (session.utterance) {
        session.utterance = null;
        synth.cancel();
        session.index--; // Restart only the unfinished chunk.
      }
      document.dispatchEvent(new Event('zijian-sentence-audio'));
      status.textContent = reason || '正在准备站内声音，首次播放需要载入语音…';
      try {
        while (active === session && session.index < session.chunks.length) {
          await siteAudio.play(session.chunks[session.index++], () => active === session, () => {
            if (active === session) status.textContent = '正在用站内粤语朗读…';
          });
        }
        if (active === session) finish('朗读完毕。');
      } catch (error) {
        if (active === session) finish(error.message || '未能播放站内声音，请重试或切换设备声音。');
      }
    }

    function speakNext(session) {
      const chunk = session.chunks[session.index++];
      if (chunk === undefined) { finish('朗读完毕。'); return; }
      const utterance = new SpeechSynthesisUtterance(chunk);
      session.utterance = utterance;
      utterance.voice = session.voice;
      utterance.lang = session.voice.lang;
      utterance.rate = 0.95;
      utterance.onstart = () => {
        if (active !== session || session.utterance !== utterance) return;
        clearTimeout(timer);
        status.textContent = '正在用粤语朗读…';
        // Some devices report a start even when their audio service never finishes.
        timer = setTimeout(() => useSiteVoice(session, '设备没有回应，正在切换到站内粤语…'),
          12000 + Array.from(chunk).length * 1000);
      };
      utterance.onend = () => {
        if (active !== session || session.utterance !== utterance) return;
        clearTimeout(timer);
        session.utterance = null;
        speakNext(session);
      };
      utterance.onerror = () => {
        if (active !== session || session.utterance !== utterance) return;
        useSiteVoice(session, '设备声音未能播放，正在切换到站内粤语…');
      };
      timer = setTimeout(() => useSiteVoice(session, '设备声音未启动，正在切换到站内粤语…'), 7000);
      try { synth.speak(utterance); } catch { useSiteVoice(session); }
    }

    function startWhenReady() {
      const session = active;
      if (!session || session.voice || session.site) return;
      const voice = cantoneseVoice(synth.getVoices());
      if (!voice) return;
      clearTimeout(timer);
      session.voice = voice;
      document.dispatchEvent(new Event('zijian-sentence-audio'));
      speakNext(session);
    }
    if (available) {
      synth.addEventListener('voiceschanged', startWhenReady);
      synth.getVoices(); // Some browsers populate the voice list asynchronously after the first request.
    }
    button.addEventListener('click', () => {
      if (active) { finish('已停止朗读。'); return; }
      const session = { chunks:speechChunks(text), index:0, voice:null, utterance:null, site:false };
      active = session;
      label.textContent = '停止朗读';
      icon.setAttribute('href', '#icon-stop');
      // Unlock on the tap so mobile browsers can play after the recordings finish loading.
      siteAudio.unlock().catch(() => {});
      if (preference.value === 'site' || !available) { useSiteVoice(session); return; }
      status.textContent = '正在准备粤语声音…';
      timer = setTimeout(() => {
        startWhenReady();
        if (active === session && !session.voice) useSiteVoice(session, '这台设备没有可用的粤语声音，正在使用站内声音…');
      }, 2400);
      startWhenReady();
    });
    preference.addEventListener('change', () => {
      finish();
      try { localStorage.setItem('zijian.voice', preference.value); } catch { /* Optional preference. */ }
    });
    document.addEventListener('zijian-dictionary-audio', () => { if (active) finish(); });
    window.addEventListener('pagehide', () => finish());
    return {
      setText(value) {
        finish();
        text = value.trim();
        button.disabled = !/[\p{L}\p{N}]/u.test(text);
      }
    };
  };
})();
