const statusEl = document.getElementById('status');
const watchingEl = document.getElementById('watching');
const loginBtn = document.getElementById('login-btn');
const logoutBtn = document.getElementById('logout-btn');

function updateWatchingUI(currentlyWatching) {
  if (currentlyWatching?.title) {
    const epText = currentlyWatching.episode ? ` EP${currentlyWatching.episode}` : '';
    const platformText = currentlyWatching.platform ? ` on ${currentlyWatching.platform}` : '';
    watchingEl.textContent = `Currently watching ${currentlyWatching.title}${epText}${platformText}`;
    watchingEl.style.display = 'block';
  } else {
    watchingEl.style.display = 'none';
  }
}

function updateUI(isLoggedIn, username = null) {
  if (isLoggedIn) {
    statusEl.textContent = username
      ? `Connected to AniList as ${username}`
      : 'Connected to AniList';
    loginBtn.style.display = 'none';
    logoutBtn.style.display = 'block';
  } else {
    statusEl.textContent = 'Not connected';
    loginBtn.style.display = 'block';
    logoutBtn.style.display = 'none';
  }
}

chrome.storage.local.get(
  ['anilistToken', 'anilistUsername', 'currentlyWatching'],
  ({ anilistToken, anilistUsername, currentlyWatching }) => {
    updateWatchingUI(currentlyWatching);

    if (!anilistToken) {
      updateUI(false);
      return;
    }

    if (anilistUsername) {
      updateUI(true, anilistUsername);
    } else {
      updateUI(true);
      chrome.runtime.sendMessage({ action: 'GET_USERNAME' }, (res) => {
        if (res?.username) updateUI(true, res.username);
      });
    }
  }
);


chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.currentlyWatching) {
    updateWatchingUI(changes.currentlyWatching.newValue);
  }
});

loginBtn.addEventListener('click', () => {
  statusEl.textContent = 'Connecting...';
  chrome.runtime.sendMessage({ action: 'LOGIN_ANILIST' }, (response) => {
    if (response?.success) {
      updateUI(true, response.username);
    } else {
      statusEl.textContent = 'Login failed';
      console.error('Login failed:', response?.error);
    }
  });
});

logoutBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ action: 'LOGOUT_ANILIST' }, (response) => {
    if (response?.success) {
      updateUI(false);
    }
  });
});