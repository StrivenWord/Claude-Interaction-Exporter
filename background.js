// The content script's files, in load order: utils.js defines the renderers
// api.js and deliver.js build on, and content.js wires them to a message.
const CONTENT_SCRIPT_FILES = ['utils.js', 'provenance.js', 'html.js', 'bundle.js', 'api.js', 'deliver.js', 'content.js'];

// markdown-it and Prism together are 140KB and only the HTML document needs
// them, so they are kept out of every claude.ai page load and injected into the
// asking tab when an export actually calls for them.
const MARKDOWN_FILES = ['vendor/markdown-it.min.js', 'vendor/prism-manual.js', 'vendor/prism.min.js'];

// A tab left open since before install or update never receives the content
// script until it is reloaded, so inject into the ones already showing
// claude.ai and the first export works without a manual reload.
chrome.runtime.onInstalled.addListener(() => {
  console.log('Claude Interaction Exporter installed');

  chrome.tabs.query({ url: 'https://claude.ai/*' }, (tabs) => {
    tabs.forEach(tab => {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: CONTENT_SCRIPT_FILES
      }).catch(err => console.log('Could not inject into tab', tab.id, err));
    });
  });
});

// The latest export's progress, kept in session storage so a popup that was
// closed mid-export can show it on reopening, and mirrored on the toolbar icon
// so it is visible without opening anything. The badge is cleared once the
// popup has been opened, which is when the outcome has been seen.
const BADGE_COLOURS = { info: '#1E376C', success: '#1f6f43', error: '#a12a2a' };

function showExportProgress({ message, tone, percent }) {
  chrome.storage.session.set({ exportState: { message, tone, updated: Date.now() } });

  const text = tone === 'error' ? '!' : tone === 'success' ? '✓' : percent != null ? `${percent}%` : '…';
  chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOURS[tone] || BADGE_COLOURS.info });
  chrome.action.setBadgeText({ text });
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'exportProgress') {
    showExportProgress(request);
    sendResponse({ success: true });
    return;
  }

  if (request.action === 'ensureContentScript') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0]) {
        // Always respond, even on this unlikely path -- otherwise the
        // waiting caller's message channel hangs instead of failing.
        sendResponse({ success: false, error: 'No active tab found' });
        return;
      }
      chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        files: CONTENT_SCRIPT_FILES
      }, () => {
        sendResponse({ success: !chrome.runtime.lastError, error: chrome.runtime.lastError?.message });
      });
    });
    return true;
  }

  if (request.action === 'ensureMarkdownSupport') {
    const tabId = sender.tab?.id;
    if (!tabId) {
      sendResponse({ success: false, error: 'No tab to load Markdown support into' });
      return true;
    }
    chrome.scripting.executeScript({
      target: { tabId },
      files: MARKDOWN_FILES
    }, () => {
      sendResponse({ success: !chrome.runtime.lastError, error: chrome.runtime.lastError?.message });
    });
    return true;
  }

  // JSZip is 95KB and only a batch export needs it, so it is kept out of the
  // manifest's content scripts and injected into the asking tab on demand.
  if (request.action === 'ensureZipSupport') {
    const tabId = sender.tab?.id;
    if (!tabId) {
      sendResponse({ success: false, error: 'No tab to load ZIP support into' });
      return true;
    }
    chrome.scripting.executeScript({
      target: { tabId },
      files: ['jszip.min.js']
    }, () => {
      sendResponse({ success: !chrome.runtime.lastError, error: chrome.runtime.lastError?.message });
    });
    return true;
  }
});
