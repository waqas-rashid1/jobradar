export const CLIP_MESSAGE = "globalpulse:clip";
export const CLIP_READY = "globalpulse:ready";
export const CLIP_ACK = "globalpulse:ack";

export interface ClipCard {
  title: string;
  company: string;
  sourceUrl: string;
  applyUrl: string;
  locationRaw: string;
  descriptionHtmlOrText: string;
  publishedRaw: string | null;
}

interface ClipElement {
  innerText?: string;
  textContent?: string | null;
  getAttribute?(name: string): string | null;
  querySelector?(selector: string): ClipElement | null;
  querySelectorAll?(selector: string): ArrayLike<ClipElement>;
  closest?(selector: string): ClipElement | null;
}

interface ClipDocument {
  title?: string;
  querySelector?(selector: string): ClipElement | null;
  querySelectorAll(selector: string): ArrayLike<ClipElement>;
}

/**
 * Reads the job cards the user can already see. Self-contained on purpose: the bookmarklet
 * copies this function onto the job site, so it must not call anything else in this file.
 */
export function extractVisibleJobCards(doc: ClipDocument, pageUrl: string): ClipCard[] {
  const CARD_SELECTOR =
    "article, [data-job-card-id], [data-job-id], [data-jk], [data-test='jobListing'], [data-testid='job-card'], [data-testid='svx-job-card']";
  const SKIP_TITLE =
    /^(home|jobs|applications|explore roles|cookie consent|notifications|load more roles?|sign in|log in|share & earn|filters?)$/i;

  function textOf(el: ClipElement | null | undefined): string {
    return (el?.innerText || el?.textContent || "").replace(/\s+/g, " ").trim();
  }

  function absoluteUrl(href: string, pageUrl: string): string {
    try {
      return new URL(href, pageUrl).href;
    } catch {
      return "";
    }
  }

  const jobs: ClipCard[] = [];
  const seen = new Set<string>();

  function push(card: ClipCard) {
    const title = card.title.replace(/\s+/g, " ").trim();
    if (title.length < 4 || title.length > 180 || SKIP_TITLE.test(title)) return;
    const sourceUrl = card.sourceUrl || pageUrl;
    const key = `${title.toLowerCase()}|${sourceUrl}`;
    if (seen.has(key)) return;
    seen.add(key);
    jobs.push({ ...card, title, sourceUrl, applyUrl: card.applyUrl || sourceUrl });
  }

  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (let i = 0; i < scripts.length; i++) {
    try {
      const data = JSON.parse(scripts[i].textContent || "{}");
      const arr = Array.isArray(data) ? data : data["@graph"] || [data];
      for (const item of arr) {
        const kind = item && item["@type"];
        const isJob = kind === "JobPosting" || (Array.isArray(kind) && kind.indexOf("JobPosting") > -1);
        if (!isJob) continue;
        const org = item.hiringOrganization && item.hiringOrganization.name;
        const loc = item.jobLocation;
        const list = Array.isArray(loc) ? loc : loc ? [loc] : [];
        const where = list
          .map((entry: { address?: { addressLocality?: string; addressRegion?: string; addressCountry?: { name?: string } | string } }) => {
            const address = entry && entry.address;
            if (!address) return "";
            if (typeof address === "string") return address;
            const country = address.addressCountry;
            return [address.addressLocality, address.addressRegion, typeof country === "string" ? country : country && country.name]
              .filter(Boolean)
              .join(", ");
          })
          .filter(Boolean)
          .join(" | ");
        const remote = item.jobLocationType === "TELECOMMUTE" ? "Remote" : "";
        push({
          title: String(item.title || item.name || doc.title || ""),
          company: String(org || ""),
          sourceUrl: String(item.url || pageUrl),
          applyUrl: String(item.url || pageUrl),
          locationRaw: [remote, where].filter(Boolean).join(" - "),
          descriptionHtmlOrText: String(item.description || "").slice(0, 4000),
          publishedRaw: item.datePosted ? String(item.datePosted) : null,
        });
      }
    } catch {
      // A broken JSON-LD block should not hide the visible cards.
    }
  }

  if (jobs.length === 0) {
    const cards = doc.querySelectorAll(CARD_SELECTOR);
    for (let i = 0; i < cards.length && jobs.length < 80; i++) {
      const card = cards[i];
      if (card.closest && card.closest("nav, header, footer")) continue;
      const body = textOf(card);
      if (body.length < 8 || body.length > 2500) continue;
      const heading =
        card.querySelector?.("h3") ||
        card.querySelector?.("h2") ||
        card.querySelector?.("h4") ||
        card.querySelector?.("h1");
      const title = textOf(heading) || body.split(" ").slice(0, 12).join(" ");
      const link = card.querySelector?.("a[href]");
      const href = link?.getAttribute?.("href") || "";
      let sourceUrl = href && !href.startsWith("#") && !/^javascript:/i.test(href) ? absoluteUrl(href, pageUrl) : "";
      if (!sourceUrl) {
        const id =
          card.getAttribute?.("data-job-card-id") ||
          card.getAttribute?.("data-job-id") ||
          card.getAttribute?.("data-jk") ||
          "";
        if (id) {
          const base = pageUrl.split("#")[0];
          sourceUrl = `${base}${base.includes("?") ? "&" : "?"}job=${encodeURIComponent(id)}`;
        } else {
          sourceUrl = pageUrl;
        }
      }
      const company = textOf(
        card.querySelector?.(
          "[data-testid='company-name'], [data-testid='company'], [data-test='employer-name']"
        ) || null
      );
      const locationRaw = textOf(
        card.querySelector?.(
          "[data-testid='text-location'], [data-testid='job-card-location'], [data-test='emp-location'], [data-testid='location']"
        ) || null
      );
      push({
        title,
        company,
        sourceUrl,
        applyUrl: sourceUrl,
        locationRaw,
        descriptionHtmlOrText: body.slice(0, 800),
        publishedRaw: null,
      });
    }
  }

  if (jobs.length === 0) {
    const links = doc.querySelectorAll("a[href]");
    for (let i = 0; i < links.length && jobs.length < 40; i++) {
      const link = links[i];
      if (link.closest && link.closest("nav, header, footer")) continue;
      const href = link.getAttribute?.("href") || "";
      const full = absoluteUrl(href, pageUrl);
      if (!/^https?:/i.test(full) || !/(job|career|opening|position|role)/i.test(full)) continue;
      const raw = (link.innerText || link.textContent || "").trim();
      const firstLine = raw.split("\n").map((line) => line.trim()).filter(Boolean)[0] || "";
      if (firstLine.length < 6 || firstLine.length > 140) continue;
      push({
        title: firstLine,
        company: "",
        sourceUrl: full,
        applyUrl: full,
        locationRaw: "",
        descriptionHtmlOrText: raw.replace(/\s+/g, " ").slice(0, 800),
        publishedRaw: null,
      });
    }
  }

  return jobs.slice(0, 200);
}

/**
 * The bookmarklet runs on the job board's page. Posting straight to our API would be blocked by
 * those sites' CSP and would need an open write endpoint, so it opens this app in a tab and hands
 * the captured cards over with postMessage; the app normalizes and stores them in the browser.
 */
/**
 * Source text of the card reader, safe to run on any job site (the bookmark and the browser
 * extension both inject it). Bundlers add a `__name(...)` helper to keep function names, and that
 * helper does not exist on the job site, so it is removed here.
 */
export function cardReaderSource(): string {
  return extractVisibleJobCards.toString().replace(/__name\([^;]*\);/g, "");
}

export function buildBrowserBookmarklet(appOrigin: string): string {
  const origin = appOrigin.replace(/\/$/, "");
  const reader = cardReaderSource();
  const script = `
(function(){
  var extract=${reader};
  var jobs=extract(document, location.href);
  if(jobs.length===0){alert('JobsRadar: no job cards detected on this page.');return;}
  var APP=${JSON.stringify(origin)};
  var w=window.open(APP+'/?clip=1','jobsradar_clip');
  if(!w){alert('JobsRadar: allow pop-ups for this site so the jobs can be handed to the app.');return;}
  var payload={type:'${CLIP_MESSAGE}',originHost:location.hostname,items:jobs.slice(0,200)};
  var sent=false;
  function onMsg(e){
    if(e.origin!==APP||!e.data)return;
    if(e.data.type==='${CLIP_READY}'&&!sent){sent=true;w.postMessage(payload,APP);}
    if(e.data.type==='${CLIP_ACK}'){window.removeEventListener('message',onMsg);}
  }
  window.addEventListener('message',onMsg);
  setTimeout(function(){
    window.removeEventListener('message',onMsg);
    if(!sent)alert('JobsRadar: the app tab did not respond. Make sure '+APP+' loads, then click the bookmarklet again.');
  },30000);
})();
  `
    .replace(/\s+/g, " ")
    .trim();

  return `javascript:${encodeURIComponent(script)}`;
}
