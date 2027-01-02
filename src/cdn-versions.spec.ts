import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("assets/style.css", "utf8");
const html = readFileSync("index.html", "utf8");
const packages = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;

const cdnVersion = (text: string, file: RegExp) => text.match(file)?.[1];

// The website loads these from a CDN, and the iOS build bundles the npm packages.
describe("CDN versions match the npm packages", () => {
  const bootstrap = packages["node_modules/bootstrap"].version;
  const icons = packages["node_modules/bootstrap-icons"].version;

  it("Bootstrap CSS", () => {
    expect(cdnVersion(css, /\/bootstrap@([^/]+)\/dist\/css\/bootstrap\.min\.css/)).toBe(bootstrap);
  });

  it("Bootstrap JavaScript", () => {
    expect(cdnVersion(html, /\/bootstrap@([^/]+)\/dist\/js\/bootstrap\.bundle\.min\.js/)).toBe(bootstrap);
  });

  it("Bootstrap Icons", () => {
    expect(cdnVersion(css, /\/bootstrap-icons@([^/]+)\/font\/bootstrap-icons\.css/)).toBe(icons);
  });
});
