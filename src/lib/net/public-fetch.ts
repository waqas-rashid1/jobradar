import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Fetching user-supplied URLs from the server (career pages, company domains) must not reach
 * private networks or cloud metadata endpoints (SSRF). Every hop of a redirect chain is checked.
 */

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function inCidr4(ip: string, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    return [
      ["0.0.0.0", 8],
      ["10.0.0.0", 8],
      ["100.64.0.0", 10],
      ["127.0.0.0", 8],
      ["169.254.0.0", 16],
      ["172.16.0.0", 12],
      ["192.0.0.0", 24],
      ["192.168.0.0", 16],
      ["198.18.0.0", 15],
      ["224.0.0.0", 4],
      ["240.0.0.0", 4],
    ].some(([base, bits]) => inCidr4(ip, base as string, bits as number));
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(lower);
  }
  return true;
}

export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http(s) URLs are allowed");
  }
  if (url.username || url.password) throw new Error("Credentials in URLs are not allowed");
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Error("Only default web ports are allowed");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    (!host.includes(".") && !isIP(host))
  ) {
    throw new Error("Private hostnames are not allowed");
  }
  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new Error("URL resolves to a private network address");
  }
  return url;
}

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const MAX_BYTES = 2_000_000;

export async function fetchPublicText(
  rawUrl: string,
  timeoutMs: number = 8_000
): Promise<{ ok: boolean; status: number; text: string; finalUrl: string; error?: string }> {
  let current = rawUrl;
  try {
    for (let hop = 0; hop < 4; hop++) {
      const url = await assertPublicHttpUrl(current);
      const res = await fetch(url, {
        headers: BROWSER_HEADERS,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        if (!next) return { ok: false, status: res.status, text: "", finalUrl: current };
        current = new URL(next, url).toString();
        continue;
      }
      const text = (await res.text()).slice(0, MAX_BYTES);
      return { ok: res.ok, status: res.status, text, finalUrl: url.toString() };
    }
    return { ok: false, status: 0, text: "", finalUrl: current, error: "Too many redirects" };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      text: "",
      finalUrl: current,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
