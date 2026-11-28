/* JobsRadar Collector: visits job-board searches in the user's own browser and reads the cards.
 * It never solves or bypasses a check. When a page shows one, the tab is brought to the front and
 * the run waits until the person has passed it. */

importScripts("boards.js");

const CLIP_TYPE = "globalpulse:clip";
const CHECK_PATTERN =
  /captcha|are you (a )?human|verify (you|that you)|just a moment|access denied|unusual traffic|press (and|&) hold|not a robot|security check|checking your browser/i;

let current = null; // { stop: boolean }
let keepAlive = null;
let state = { running: false, message: "Idle", boards: {}, total: 0, done: 0 };

function publish(patch) {
  state = { ...state, ...patch };
  chrome.storage.local.set({ jobsradarState: state });
}

function setBoard(id, patch) {
  const boards = { ...state.boards, [id]: { ...(state.boards[id] || {}), ...patch } };
  publish({ boards });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function navigate(tabId, url, timeoutMs) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === "complete") finish();
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.update(tabId, { url }).catch(finish);
  });
}

async function scrollForLazyCards(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: async () => {
        for (let i = 0; i < 4; i++) {
          window.scrollTo(0, document.body.scrollHeight);
          await new Promise((r) => setTimeout(r, 700));
        }
        window.scrollTo(0, 0);
      },
    });
  } catch {
    // The page may have navigated; the read below reports what is there.
  }
}

async function readCards(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["reader.js"] });
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => ({
        cards: window.__jobsRadarRead(document, location.href),
        title: document.title || "",
        text: ((document.body && document.body.innerText) || "").slice(0, 1500),
        host: location.hostname,
      }),
    });
    const result = injection && injection.result;
    return result || { cards: [], title: "", text: "", host: "" };
  } catch (err) {
    return { cards: [], title: "", text: "", host: "", error: String((err && err.message) || err) };
  }
}

function cleanCards(cards) {
  const text = (value, max) => String(value || "").slice(0, max);
  return cards
    .filter((c) => c && /^https?:\/\//i.test(c.sourceUrl || "") && String(c.sourceUrl).length <= 2048)
    .map((c) => ({
      title: text(c.title, 300),
      company: text(c.company, 200),
      sourceUrl: text(c.sourceUrl, 2048),
      applyUrl: /^https?:\/\//i.test(c.applyUrl || "") ? text(c.applyUrl, 2048) : text(c.sourceUrl, 2048),
      locationRaw: text(c.locationRaw, 300),
      descriptionHtmlOrText: text(c.descriptionHtmlOrText, 4000),
      publishedRaw: c.publishedRaw ? text(c.publishedRaw, 100) : null,
    }))
    .filter((c) => c.title.length >= 2);
}

async function openAppTab(appUrl) {
  const origin = new URL(appUrl).origin;
  const tab = await chrome.tabs.create({ url: `${origin}/?clip=ext`, active: false });
  await navigate(tab.id, `${origin}/?clip=ext`, 20000);
  await sleep(2500);
  return tab.id;
}

async function deliver(appTabId, host, cards) {
  const items = cleanCards(cards);
  for (let i = 0; i < items.length; i += 200) {
    await chrome.scripting.executeScript({
      target: { tabId: appTabId },
      world: "MAIN",
      func: (payload) => window.postMessage(payload, window.location.origin),
      args: [{ type: CLIP_TYPE, originHost: host, items: items.slice(i, i + 200) }],
    });
  }
  return items.length;
}

async function scanPage(tabId, id, url) {
  setBoard(id, { status: "loading", count: 0, note: "" });
  await navigate(tabId, url, 25000);
  await sleep(2500);
  await scrollForLazyCards(tabId);

  let result = await readCards(tabId);
  if (result.cards.length > 0 || current.stop) return result;

  const blocked = CHECK_PATTERN.test(`${result.title} ${result.text}`);
  const waitMs = blocked ? 150000 : 20000;
  setBoard(id, {
    status: blocked ? "needs-you" : "waiting",
    note: blocked
      ? "This page shows a check. Complete it in the open tab and the run continues."
      : "No cards yet. Waiting a little for the page to finish loading.",
  });
  if (blocked) {
    try {
      const tab = await chrome.tabs.update(tabId, { active: true });
      if (tab && tab.windowId) await chrome.windows.update(tab.windowId, { focused: true });
    } catch {
      // Focus is a courtesy; the wait still runs.
    }
  }

  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline && !current.stop) {
    await sleep(3000);
    result = await readCards(tabId);
    if (result.cards.length > 0) break;
  }
  return result;
}

async function run(options) {
  current = { stop: false };
  const targets = options.targets;
  const boards = {};
  for (const t of targets) boards[t.id] = { label: t.label, status: "queued", count: 0, note: "" };
  publish({ running: true, message: "Starting", boards, total: targets.length, done: 0, captured: 0 });

  keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  let scanTabId = null;
  let appTabId = null;
  let captured = 0;

  try {
    appTabId = await openAppTab(options.appUrl);
    const scanTab = await chrome.tabs.create({ url: "about:blank", active: true });
    scanTabId = scanTab.id;

    for (const target of targets) {
      if (current.stop) break;
      publish({ message: `Reading ${target.label}` });
      try {
        const result = await scanPage(scanTabId, target.id, target.url);
        if (result.cards.length === 0) {
          setBoard(target.id, {
            status: "empty",
            note: result.error
              ? "The page could not be read."
              : "No job cards found. The site may need a login or a different search.",
          });
        } else {
          const host = result.host || new URL(target.url).hostname;
          const sent = await deliver(appTabId, host, result.cards);
          captured += sent;
          setBoard(target.id, { status: "done", count: sent, note: "" });
        }
      } catch (err) {
        setBoard(target.id, { status: "error", note: String((err && err.message) || err) });
      }
      publish({ done: state.done + 1, captured });
    }
    publish({
      running: false,
      message: current.stop ? `Stopped. ${captured} jobs sent to JobsRadar.` : `Finished. ${captured} jobs sent to JobsRadar.`,
    });
  } catch (err) {
    publish({ running: false, message: `Could not finish: ${String((err && err.message) || err)}` });
  } finally {
    clearInterval(keepAlive);
    if (scanTabId !== null) chrome.tabs.remove(scanTabId).catch(() => {});
    if (appTabId !== null) {
      try {
        const tab = await chrome.tabs.update(appTabId, { active: true });
        if (tab && tab.windowId) await chrome.windows.update(tab.windowId, { focused: true });
      } catch {
        // The app tab may have been closed; nothing else to do.
      }
    }
    current = null;
  }
}

// A browser restart ends any run, so a saved "running" flag would leave the popup stuck.
chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.set({ jobsradarState: { running: false, message: "Idle", boards: {}, total: 0, done: 0 } });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === "start") {
    if (current) {
      sendResponse({ ok: false, error: "A run is already in progress." });
      return;
    }
    run(message.options);
    sendResponse({ ok: true });
  } else if (message && message.type === "stop") {
    if (current) current.stop = true;
    sendResponse({ ok: true });
  }
});
