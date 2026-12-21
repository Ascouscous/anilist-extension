let lastTrackedKey = null;
let hasUpdated = false;

function getCrunchyrollInfo() {
  // Primary selectors
  const titleEl = document.querySelector('a[href*="/series/"] h4, .show-title-link h4, h4');
  const episodeEl = document.querySelector('h1.title, h1');

  let showTitle = titleEl?.textContent?.trim() || '';
  let epText = episodeEl?.textContent?.trim() || '';

  if (!showTitle && document.title) {
    // Crunchyroll episode format: "Name E12 - Episode Title - Watch on Crunchyroll"
    const cleanTitle = document.title.replace(/ - Watch on Crunchyroll$/i, '').trim();
    const match = cleanTitle.match(/^(.*?)\s+(?:E|Ep\.?\s*)(\d+)/i);
    if (match) {
      return { title: match[1].trim(), episode: parseInt(match[2], 10) };
    }
  }

  // Extract episode number
  const epMatch = epText.match(/(?:E|Ep\.?|Episode)\s*(\d+)/i);
  const episode = epMatch ? parseInt(epMatch[1], 10) : null;

  if (!showTitle || !episode) return null;
  return { title: showTitle, episode };
}

function checkProgress() {
  const video = document.querySelector('video');
  const info = getCrunchyrollInfo();

  if (!video || !info || !video.duration || Number.isNaN(video.duration)) return;

  const currentKey = `${info.title}-ep${info.episode}`;
  if (currentKey !== lastTrackedKey) {
    // Reset update flag
    lastTrackedKey = currentKey;
    hasUpdated = false;
    console.log(`[AniList Tracker] Watching Crunchyroll: ${info.title} - Ep ${info.episode}`);
  }

  const percentWatched = (video.currentTime / video.duration) * 100;

  if (percentWatched >= 80 && !hasUpdated) {
    hasUpdated = true;
    console.log(`[AniList Tracker] 80% reached! Sending update for ${info.title} Ep ${info.episode}`);

    chrome.runtime.sendMessage({
      action: 'UPDATE_PROGRESS',
      platform: 'crunchyroll',
      title: info.title,
      episode: info.episode,
    });
  }
}

// Check every 5 seconds
setInterval(checkProgress, 5000);