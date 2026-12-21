let cachedInfo = null;
let lastTrackedKey = null;
let hasUpdated = false;

function getNetflixInfo() {
  const titleContainer = document.querySelector('[data-uia="video-title"]');
  if (!titleContainer) return cachedInfo;

  // Netflix episode format (e.g. "E12" or "S1:E12")
  const showEl = titleContainer.querySelector('h4');
  const spans = Array.from(titleContainer.querySelectorAll('span'));

  const showTitle = showEl?.textContent?.trim();
  let episode = null;
  let season = null;

  for (const span of spans) {
    const text = span.textContent.trim();
    // Match "S1:E12" or "E12"
    const seMatch = text.match(/(?:S(\d+)\s*:\s*)?E(\d+)/i);
    if (seMatch) {
      season = seMatch[1] ? parseInt(seMatch[1], 10) : null;
      episode = parseInt(seMatch[2], 10);
      break;
    }
  }

  if (showTitle && episode) {
    cachedInfo = { title: showTitle, season, episode };
  }

  return cachedInfo;
}

function checkProgress() {
  const video = document.querySelector('video');
  const info = getNetflixInfo();

  if (!video || !info || !video.duration || Number.isNaN(video.duration)) return;

  const currentKey = `${info.title}-s${info.season || 1}-ep${info.episode}`;
  if (currentKey !== lastTrackedKey) {
    lastTrackedKey = currentKey;
    hasUpdated = false;
    console.log(`[AniList Tracker] Watching Netflix: ${info.title} (S${info.season || 1}E${info.episode})`);
  }

  const percentWatched = (video.currentTime / video.duration) * 100;

  if (percentWatched >= 80 && !hasUpdated) {
    hasUpdated = true;
    console.log(`[AniList Tracker] 80% reached! Sending update for ${info.title} Ep ${info.episode}`);

    chrome.runtime.sendMessage({
      action: 'UPDATE_PROGRESS',
      platform: 'netflix',
      title: info.title,
      season: info.season,
      episode: info.episode,
    });
  }
}

// Check every 5 seconds
setInterval(checkProgress, 5000);