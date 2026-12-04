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
    const synth = window.speechSynthesis;
    const available = synth && typeof window.SpeechSynthesisUtterance === 'function';
    const missingVoice = '当前浏览器没有可用的本机粤语声音。请在设备的朗读设置中下载「粤语（香港）」声音，再回来点朗读。';
    let text = '', active = null, timer;

    function finish(message = '') {
      const session = active;
      active = null;
      clearTimeout(timer);
      if (session?.utterance) synth.cancel();
      label.textContent = '粤语朗读';
      icon.setAttribute('href', '#icon-speaker');
      status.textContent = message;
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
        timer = setTimeout(() => finish('设备没有回应。请检查媒体音量和系统里的粤语声音，再点朗读。'),
          12000 + Array.from(chunk).length * 1000);
      };
      utterance.onend = () => {
        if (active !== session || session.utterance !== utterance) return;
        clearTimeout(timer);
        session.utterance = null;
        speakNext(session);
      };
      utterance.onerror = event => {
        if (active !== session || session.utterance !== utterance) return;
        finish(event.error === 'voice-unavailable' || event.error === 'language-unavailable'
          ? missingVoice : '朗读中断，请再点一次「粤语朗读」。');
      };
      timer = setTimeout(() => finish('声音未能启动，请再点一次，或检查设备的粤语声音设置。'), 10000);
      try { synth.speak(utterance); } catch { finish('未能开始朗读，请检查设备的粤语声音设置。'); }
    }

    function startWhenReady() {
      const session = active;
      if (!session || session.voice) return;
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
      if (!available) { finish('这个浏览器未提供语音朗读，请用设备上的其他浏览器打开本站。'); return; }
      active = { chunks:speechChunks(text), index:0, voice:null, utterance:null };
      label.textContent = '停止朗读';
      icon.setAttribute('href', '#icon-stop');
      status.textContent = '正在准备粤语声音…';
      timer = setTimeout(() => {
        startWhenReady();
        if (active && !active.voice) finish(missingVoice);
      }, 2400);
      startWhenReady();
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
