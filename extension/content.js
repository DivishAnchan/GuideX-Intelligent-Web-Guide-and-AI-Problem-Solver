// Content script — runs on Salesforce pages.
// The actual guide injection is done via chrome.scripting.executeScript
// from the popup, so this file just acts as a ready signal.
console.log('[Guide Agent] content script loaded on', location.hostname);
