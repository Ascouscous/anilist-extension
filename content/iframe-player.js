if (window !== window.top) {
  let lastDuration = null;
  let hasUpdated = false;

  function checkVideo() {
    const video = document.querySelector('video');
    if (!video || !video.duration || Number.isNaN(video.duration)) return;

    // Reset the flag if a new video/episode loads into the same iframe
    if (lastDuration !== null && Math.abs(video.duration - lastDuration) > 5) {
      hasUpdated = false;
    }
    lastDuration = video.duration;

    const percentWatched = (video.currentTime / video.duration) * 100;

    if (percentWatched >= 80 && !hasUpdated) {
      hasUpdated = true;
      console.log(
        `[AniList Tracker] 80% reached in iframe (${percentWatched.toFixed(1)}%) on ${location.hostname}`
      );

      chrome.runtime.sendMessage({ action: 'IFRAME_REACHED_80' }, (response) => {
        if (chrome.runtime.lastError) {
          console.error('[AniList Tracker] Message failed:', chrome.runtime.lastError.message);
        } else {
          console.log('[AniList Tracker] Background response:', response);
        }
      });
    }
  }

  setInterval(checkVideo, 5000);
}