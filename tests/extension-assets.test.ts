import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractVisibleJobCards } from "../src/lib/bookmarklet";
import { buildBoardsJs, buildReaderJs, extensionBoards } from "../scripts/extension-assets";

const read = (name: string) => readFileSync(path.resolve(__dirname, "../extension", name), "utf8");

describe("browser extension files", () => {
  it("keeps the generated card reader behaving like the app's (run npm run build:extension)", () => {
    // Formatting differs between build tools, so compare what each reader returns for one page.
    const card = (id: string, title: string) => ({
      innerText: `${title} remote`,
      textContent: `${title} remote`,
      getAttribute: (n: string) => (n === "data-job-card-id" ? id : null),
      querySelector: (s: string) =>
        /h3|h2|h4|h1/.test(s) ? { innerText: title, textContent: title } : null,
      closest: () => null,
    });
    const doc = {
      title: "Roles",
      querySelectorAll: (s: string) => (s.includes("article") ? [card("5", "Reader Sync Engineer")] : []),
    };
    const sandbox: { __jobsRadarRead?: (d: unknown, u: string) => unknown } = {};
    new Function("window", read("reader.js"))(sandbox);
    const url = "https://example.com/jobs";
    expect(sandbox.__jobsRadarRead?.(doc, url)).toEqual(extractVisibleJobCards(doc as never, url));
    expect(read("reader.js")).not.toContain("__name");
    expect(buildReaderJs()).toContain("__jobsRadarRead");
  });

  it("keeps the generated board list in step with the worker (run npm run build:extension)", () => {
    expect(read("boards.js")).toBe(buildBoardsJs());
  });

  it("lists every browser-only board with a usable search address", () => {
    const boards = extensionBoards();
    const ids = boards.map((b) => b.id);
    for (const id of ["indeed", "ziprecruiter", "glassdoor", "monster", "careerbuilder", "simplyhired", "jobright", "hiring_cafe", "idealist", "theladders", "workforgood", "aapc", "turing"]) {
      expect(ids).toContain(id);
    }
    for (const board of boards) {
      expect(board.withQuery).toMatch(/^https:\/\//);
      expect(board.noQuery).toMatch(/^https:\/\//);
      expect(board.noQuery).not.toContain("JOBSRADAR_QUERY");
    }
  });

  it("asks for site access only for the boards, the app, and addresses the person adds", () => {
    const manifest = JSON.parse(read("manifest.json"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions.sort()).toEqual(["scripting", "storage", "tabs"]);
    const hosts: string[] = manifest.host_permissions;
    expect(hosts).toContain("*://*.indeed.com/*");
    expect(hosts).not.toContain("<all_urls>");
  });

  it("does not ship a captcha solver or check bypass", () => {
    const source = ["background.js", "popup.js", "reader.js"].map(read).join("\n");
    expect(source).not.toMatch(/2captcha|anticaptcha|capsolver|stealth|webdriver/i);
  });
});
