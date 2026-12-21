const CLIENT_ID = 60986;

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const tabMediaMap = new Map();

// Escape hatch for weird titles that wont be found with a usual search (manual)
// Key: normalized title -> Value: exact AniList Media ID
const MANUAL_ID_OVERRIDES = {
  // Example:
  // 'mushoku tensei jobless reincarnation season 2': 146065,
};

// Listen for messages from popup.js and content/
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'LOGIN_ANILIST') {
    handleLogin(sendResponse);
    return true;
  }

  if (message.action === 'UPDATE_PROGRESS') {
    handleUpdateProgress(message)
      .then((result) => sendResponse({ success: true, result }))
      .catch((err) => {
        console.error('[AniList Tracker] Update failed:', err);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }

  if (message.action === 'LOGOUT_ANILIST') {
    chrome.storage.local.remove(['anilistToken', 'anilistUsername'], () => {
      sendResponse({ success: true });
    });
    return true;
  }

  if (message.action === 'GET_USERNAME') {
    chrome.storage.local.get('anilistToken', async ({ anilistToken }) => {
      if (!anilistToken) {
        sendResponse({ username: null });
        return;
      }
      try {
        const username = await fetchAndSaveUsername(anilistToken);
        sendResponse({ username });
      } catch {
        sendResponse({ username: null });
      }
    });
    return true;
  }

  if (message.action === 'REGISTER_MEDIA' && sender.tab?.id) {
    const mediaInfo = {
      platform: message.platform,
      title: message.title,
      episode: message.episode,
    };
    tabMediaMap.set(sender.tab.id, mediaInfo);
    chrome.storage.local.set({ currentlyWatching: mediaInfo });
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'IFRAME_REACHED_80' && sender.tab?.id) {
    console.log('[AniList Tracker] Received IFRAME_REACHED_80 from tab', sender.tab.id);

    const mediaInfo = tabMediaMap.get(sender.tab.id);

    const runUpdate = (info) => {
      if (!info) {
        console.error('[AniList Tracker] No anime registered in memory or storage.');
        sendResponse({ success: false, error: 'No anime registered for this tab.' });
        return;
      }
      handleUpdateProgress(info)
        .then((result) => sendResponse({ success: true, result }))
        .catch((err) => {
          console.error('[AniList Tracker] Iframe update failed:', err);
          sendResponse({ success: false, error: err.message });
        });
    };

    if (mediaInfo) {
      runUpdate(mediaInfo);
    } else {
      // Service worker slept and cleared tabMediaMap — recover from storage
      chrome.storage.local.get('currentlyWatching', ({ currentlyWatching }) => {
        runUpdate(currentlyWatching);
      });
    }
    return true;
  }
});

// 1. OAuth 2.0 Implicit Grant Login
function handleLogin(sendResponse) {
  const authUrl = `https://anilist.co/api/v2/oauth/authorize?client_id=${CLIENT_ID}&response_type=token`;

  chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true }, (redirectUrl) => {
    if (chrome.runtime.lastError || !redirectUrl) {
      console.error('[AniList Tracker] Auth error:', chrome.runtime.lastError?.message);
      sendResponse({ success: false, error: chrome.runtime.lastError?.message });
      return;
    }

    const hash = new URL(redirectUrl).hash.substring(1);
    const params = new URLSearchParams(hash);
    const token = params.get('access_token');

    if (!token) {
      sendResponse({ success: false, error: 'No access token found in redirect URL.' });
      return;
    }

    chrome.storage.local.set({ anilistToken: token }, async () => {
      console.log('[AniList Tracker] Token saved successfully.');
      try {
        const username = await fetchAndSaveUsername(token);
        sendResponse({ success: true, username });
      } catch (err) {
        console.error('[AniList Tracker] Could not fetch username:', err);
        sendResponse({ success: true, username: null });
      }
    });
  });
}

// 2. Main handler for updating progress
async function handleUpdateProgress({ title, episode, season, platform }) {
  const { anilistToken } = await chrome.storage.local.get('anilistToken');
  if (!anilistToken) {
    throw new Error('Not logged in to AniList. Please connect your account in the popup.');
  }

  // Build search query
  const searchQuery = season && season > 1 ? `${title} Season ${season}` : title;
  const normalizedKey = normalize(searchQuery);

  let media;
  if (MANUAL_ID_OVERRIDES[normalizedKey]) {
    media = await getAnimeById(MANUAL_ID_OVERRIDES[normalizedKey]);
  } else {
    media = await getAnimeByTitle(searchQuery, episode);
  }

  if (!media) {
    throw new Error(`Could not find anime on AniList for "${searchQuery}"`);
  }

  // Mark as COMPLETED if this episode is the last one
  const isFinalEpisode = media.episodes && episode >= media.episodes;
  const status = isFinalEpisode ? 'COMPLETED' : 'CURRENT';

  const savedEntry = await saveMediaListEntry(media.id, episode, status, anilistToken);

  console.log(
    `[AniList Tracker] Updated "${media.title.english || media.title.romaji}" (${platform}) -> Ep ${savedEntry.progress} [${savedEntry.status}]`
  );

  return {
    title: media.title.english || media.title.romaji,
    progress: savedEntry.progress,
    status: savedEntry.status,
  };
}

// 3a. GraphQL Query: Direct lookup by ID
async function getAnimeById(id) {
  const query = `
    query ($id: Int) {
      Media(id: $id, type: ANIME) {
        id
        episodes
        title {
          romaji
          english
        }
      }
    }
  `;

  const res = await fetch(ANILIST_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query, variables: { id } }),
  });

  if (!res.ok) {
    throw new Error(`AniList ID lookup HTTP error: ${res.status}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(json.errors[0]?.message || 'AniList ID lookup GraphQL error');
  }

  return json.data?.Media || null;
}

// 3b. GraphQL Query: Multi-candidate search + smart scoring
async function getAnimeByTitle(search, targetEpisode = null) {
  const query = `
    query ($search: String) {
      Page(page: 1, perPage: 8) {
        media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
          id
          format
          episodes
          status
          title {
            romaji
            english
          }
          synonyms
        }
      }
    }
  `;

  const res = await fetch(ANILIST_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ query, variables: { search } }),
  });

  if (!res.ok) {
    throw new Error(`AniList search HTTP error: ${res.status}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(json.errors[0]?.message || 'AniList search GraphQL error');
  }

  const candidates = json.data?.Page?.media || [];
  if (candidates.length === 0) return null;

  return pickBestMatch(candidates, search, targetEpisode);
}

function normalize(str) {
  return (str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pickBestMatch(candidates, rawSearch, targetEpisode) {
  const query = normalize(rawSearch);

  const seasonMatch = query.match(/(?:season\s*|s)(\d+)|(\d+)(?:nd|rd|th)\s*season/);
  const targetSeason = seasonMatch ? Number(seasonMatch[1] || seasonMatch[2]) : null;
  const partMatch = query.match(/part\s*(\d+)/);
  const targetPart = partMatch ? Number(partMatch[1]) : null;

  let best = candidates[0];
  let bestScore = -Infinity;

  for (const media of candidates) {
    let score = 0;
    const titles = [
      media.title?.english,
      media.title?.romaji,
      ...(media.synonyms || []),
    ]
      .filter(Boolean)
      .map(normalize);

    // 1. Exact title
    if (titles.some((t) => t === query)) {
      score += 50;
    } else if (titles.some((t) => t.includes(query) || query.includes(t))) {
      score += 20;
    }

    // 2. Prioritize TV and ONA types over MOVIE and MVs
    if (media.format === 'TV') score += 15;
    else if (media.format === 'ONA') score += 10;
    else if (media.format === 'MOVIE' || media.format === 'SPECIAL') score -= 15;
    else if (media.format === 'MUSIC') score -= 30;

    // 3. Guardrail for Season / Part numbers
    const combinedTitles = titles.join(' | ');
    if (targetSeason && targetSeason > 1) {
      const seasonRegex = new RegExp(`(season\\s*${targetSeason}|${targetSeason}(nd|rd|th)\\s*season|\\bii+\\b)`);
      if (seasonRegex.test(combinedTitles)) score += 30;
      else score -= 15;
    }

    if (targetPart) {
      const partRegex = new RegExp(`part\\s*${targetPart}`);
      if (partRegex.test(combinedTitles)) score += 25;
      else score -= 10;
    }

    // 4. Episode count sanity check
    if (targetEpisode && media.episodes) {
      if (targetEpisode <= media.episodes) score += 5;
      else score -= 25;
    }

    if (score > bestScore) {
      bestScore = score;
      best = media;
    }
  }

  return best;
}

// 4. Save watch progress
async function saveMediaListEntry(mediaId, progress, status, token) {
  const query = `
    mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus) {
      SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status) {
        id
        progress
        status
      }
    }
  `;

  const res = await fetch(ANILIST_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      query,
      variables: { mediaId, progress, status },
    }),
  });

  if (!res.ok) {
    throw new Error(`AniList update HTTP error: ${res.status}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(json.errors[0]?.message || 'AniList update GraphQL error');
  }

  return json.data.SaveMediaListEntry;
}

// 5. Get the user's name from AniList
async function fetchAndSaveUsername(token) {
  const query = `
    query {
      Viewer {
        name
      }
    }
  `;

  const res = await fetch(ANILIST_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query }),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch user profile: HTTP ${res.status}`);
  }

  const json = await res.json();
  const username = json.data?.Viewer?.name || null;

  if (username) {
    await chrome.storage.local.set({ anilistUsername: username });
  }
  return username;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabMediaMap.has(tabId)) {
    tabMediaMap.delete(tabId);
    if (tabMediaMap.size === 0) {
      chrome.storage.local.remove('currentlyWatching');
    }
  }
});