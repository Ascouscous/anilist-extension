let lastTrackedKey = null;
let hasUpdated = false;

let lastSentKey = null;

function sendCurrentShow() {
  const match = location.pathname.match(/^\/watch\/([^/]+)\/ep-(\d+)/i);
  if (!match) return;

  const rawSlug = match[1];
  const episode = parseInt(match[2], 10);

  // Strip the trailing random ID
  const title = rawSlug
    .replace(/-[a-z0-9]{4,6}$/i, '')
    .replace(/-/g, ' ')
    .trim();

  if (!title || !episode) return;

  const key = `${title}-ep${episode}`;
  if (key !== lastSentKey) {
    lastSentKey = key;
    console.log(`[AniList Tracker] Registering AnikotoTV tab: ${title} - Ep ${episode}`);
    chrome.runtime.sendMessage({
      action: 'REGISTER_MEDIA',
      platform: 'anikototv',
      title,
      episode,
    });
  }
}

sendCurrentShow();
setInterval(sendCurrentShow, 5000);