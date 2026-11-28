import { describe, expect, it } from "vitest";
import { extractVisibleJobCards, buildBrowserBookmarklet } from "@/lib/bookmarklet";
import { parseClipMessage } from "@/lib/clip-receiver";

function el(partial: {
  text?: string;
  attrs?: Record<string, string>;
  heading?: string;
  company?: string;
  href?: string;
  inNav?: boolean;
}): {
  innerText: string;
  textContent: string;
  getAttribute: (name: string) => string | null;
  querySelector: (selector: string) => unknown;
  closest: (selector: string) => unknown;
} {
  const text = partial.text || partial.heading || "";
  return {
    innerText: text,
    textContent: text,
    getAttribute: (name) => partial.attrs?.[name] ?? (name === "href" ? partial.href || null : null),
    querySelector: (selector) => {
      if (/h3|h2|h4|h1/.test(selector) && partial.heading) {
        return { innerText: partial.heading, textContent: partial.heading };
      }
      if (/company/.test(selector) && partial.company) {
        return { innerText: partial.company, textContent: partial.company };
      }
      if (selector === "a[href]" && partial.href) {
        return {
          getAttribute: (name: string) => (name === "href" ? partial.href! : null),
          innerText: partial.heading || "",
          textContent: partial.heading || "",
        };
      }
      return null;
    },
    closest: () => (partial.inNav ? {} : null),
  };
}

describe("visible job cards", () => {
  it("reads Turing-style articles that have a heading and no link", () => {
    const cards = [
      el({
        heading: "Cybersecurity Expert",
        text: "Priority $750 Cybersecurity Expert Label and investigate cybersecurity data.",
        attrs: { "data-job-card-id": "120498" },
      }),
      el({
        heading: "Cookie Consent",
        text: "Cookie Consent We use cookies.",
        attrs: { "data-job-card-id": "1" },
      }),
    ];
    const doc = {
      querySelectorAll: (selector: string) => (selector.includes("article") ? cards : []),
    };
    const jobs = extractVisibleJobCards(doc as never, "https://work.turing.com/jobs");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toBe("Cybersecurity Expert");
    expect(jobs[0].sourceUrl).toBe("https://work.turing.com/jobs?job=120498");
    expect(jobs[0].descriptionHtmlOrText).toContain("$750");
  });

  it("keeps a real job link instead of inventing one", () => {
    const cards = [
      el({
        heading: "Analyst",
        text: "Analyst at Acme Remote",
        href: "/jobs/view/99",
        company: "Acme",
      }),
    ];
    const doc = {
      querySelectorAll: (selector: string) => (selector.includes("article") ? cards : []),
    };
    const jobs = extractVisibleJobCards(doc as never, "https://example.com/search");
    expect(jobs[0].sourceUrl).toBe("https://example.com/jobs/view/99");
    expect(jobs[0].company).toBe("Acme");
  });

  it("names Turing when a clip from that site has no company on the card", () => {
    const parsed = parseClipMessage({
      type: "globalpulse:clip",
      originHost: "work.turing.com",
      items: [
        {
          title: "Cybersecurity Expert",
          sourceUrl: "https://work.turing.com/jobs?job=120498",
        },
      ],
    });
    expect(parsed?.jobs[0].company).toBe("Turing");
    expect(parsed?.jobs[0].sourceLabel).toContain("Turing");
  });

  it("embeds the card reader in the bookmarklet", () => {
    const href = buildBrowserBookmarklet("https://globalpulse-scout.vercel.app");
    const source = decodeURIComponent(href);
    expect(source).toContain("data-job-card-id");
    expect(source).not.toContain("__name");
  });
});
