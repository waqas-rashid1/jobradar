const DEFAULT_APP = "https://globalpulse-scout.vercel.app";
const $ = (id) => document.getElementById(id);

function boardUrl(board, query) {
  const q = query.trim();
  if (!q) return board.noQuery;
  const value = board.mode === "slug" ? q.toLowerCase().replace(/\s+/g, "-") : encodeURIComponent(q);
  return board.withQuery.replace(new RegExp(self.JOBSRADAR_QUERY_TOKEN, "gi"), value);
}

function renderBoards(selected) {
  const holder = $("boards");
  holder.textContent = "";
  for (const board of self.JOBSRADAR_BOARDS) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = board.id;
    box.checked = !selected || selected.includes(board.id);
    label.append(box, ` ${board.label}`);
    holder.append(label);
  }
}

function renderState(state) {
  if (!state) return;
  $("message").textContent = state.message || "";
  $("start").disabled = Boolean(state.running);
  $("stop").disabled = !state.running;
  const list = $("progress");
  list.textContent = "";
  for (const [id, info] of Object.entries(state.boards || {})) {
    const item = document.createElement("li");
    const status = info.status === "done" ? `${info.count} jobs` : info.status;
    const head = document.createElement("span");
    head.className = info.status;
    head.textContent = `${info.label}: ${status}`;
    item.append(head);
    if (info.note) {
      const note = document.createElement("span");
      note.className = "note";
      note.textContent = info.note;
      item.append(note);
    }
    list.append(item);
  }
}

function parseExtra(text) {
  return text
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s))
    .slice(0, 12);
}

async function start() {
  const query = $("query").value;
  let appUrl = $("appUrl").value.trim() || DEFAULT_APP;
  let appOrigin;
  try {
    appOrigin = new URL(appUrl).origin;
  } catch {
    $("message").textContent = "The JobsRadar address is not a valid web address.";
    return;
  }
  const chosen = [...document.querySelectorAll("#boards input:checked")].map((b) => b.value);
  const extra = parseExtra($("extra").value);
  const targets = [
    ...self.JOBSRADAR_BOARDS.filter((b) => chosen.includes(b.id)).map((b) => ({
      id: b.id,
      label: b.label,
      url: boardUrl(b, query),
    })),
    ...extra.map((url, i) => {
      const parsed = new URL(url);
      const path = parsed.pathname === "/" ? "" : parsed.pathname;
      return { id: `extra${i}`, label: `${parsed.hostname}${path}`.slice(0, 40), url };
    }),
  ];
  if (targets.length === 0) {
    $("message").textContent = "Choose at least one board or add a page.";
    return;
  }

  // Pages outside the built-in list need the browser's permission, asked once here.
  const origins = [...new Set([appOrigin, ...extra.map((u) => new URL(u).origin)])].map((o) => `${o}/*`);
  const granted = await chrome.permissions.contains({ origins });
  if (!granted) {
    const ok = await chrome.permissions.request({ origins });
    if (!ok) {
      $("message").textContent = "Permission was declined for one of the addresses.";
      return;
    }
  }

  await chrome.storage.local.set({ jobsradarPrefs: { query, appUrl: appOrigin, extra: $("extra").value, boards: chosen } });
  const response = await chrome.runtime.sendMessage({ type: "start", options: { appUrl: appOrigin, targets } });
  if (response && !response.ok) $("message").textContent = response.error;
}

(async function init() {
  const stored = await chrome.storage.local.get(["jobsradarPrefs", "jobsradarState"]);
  const prefs = stored.jobsradarPrefs || {};
  $("query").value = prefs.query || "";
  $("appUrl").value = prefs.appUrl || DEFAULT_APP;
  $("extra").value = prefs.extra || "";
  renderBoards(prefs.boards);
  renderState(stored.jobsradarState);

  $("start").addEventListener("click", start);
  $("stop").addEventListener("click", () => chrome.runtime.sendMessage({ type: "stop" }));
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.jobsradarState) renderState(changes.jobsradarState.newValue);
  });
})();
