(() => {
  const video = document.querySelector('video');
  const navigation = document.querySelector('.video-chapters');
  const trackElement = video?.querySelector('track[kind="chapters"]');
  if (!video || !navigation || !trackElement) return;

  const formatTime = seconds => {
    const total = Math.floor(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };
  const menu = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Chapters';
  const list = document.createElement('ol');
  menu.append(summary, list);
  navigation.replaceChildren(menu);
  let chapters = [];
  let buttons = [];

  function update() {
    const ready = video.readyState >= 1 && Number.isFinite(video.duration) && !video.error;
    const active = chapters.findIndex(chapter => chapter.startTime <= video.currentTime && video.currentTime < chapter.endTime);
    summary.textContent = active >= 0 ? `Chapters · ${chapters[active].text}` : 'Chapters';
    buttons.forEach((button, index) => {
      button.disabled = !ready || chapters[index].startTime >= video.duration;
      if (ready && index === active) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
  }

  function loadChapters() {
    chapters = Array.from(trackElement.track.cues || []);
    const items = chapters.map(chapter => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${formatTime(chapter.startTime)} · ${chapter.text}`;
      button.addEventListener('click', () => {
        video.currentTime = chapter.startTime;
        menu.open = false;
        summary.focus();
        update();
      });
      item.append(button);
      return item;
    });
    buttons = items.map(item => item.firstElementChild);
    list.replaceChildren(...items);
    navigation.hidden = chapters.length === 0;
    update();
  }

  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      menu.open = false;
      summary.focus();
    }
  });
  document.addEventListener('click', event => {
    if (!navigation.contains(event.target)) menu.open = false;
  });
  trackElement.addEventListener('load', loadChapters);
  trackElement.addEventListener('error', () => { navigation.hidden = true; });
  // Load chapter cues without displaying their titles as captions.
  trackElement.track.mode = 'hidden';
  if (trackElement.readyState === 2) loadChapters();
  for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'seeked', 'emptied', 'error']) {
    video.addEventListener(event, update);
  }
})();
