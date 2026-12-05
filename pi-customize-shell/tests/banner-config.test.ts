import assert from "node:assert/strict";
import test from "node:test";
import { BANNER_COLORS, DEFAULT_BANNER_CONFIG, isBannerConfig } from "../lib/banner-config.ts";
test("Quedena is the default and all previous presets remain selectable", () => {
 assert.equal(DEFAULT_BANNER_CONFIG.color, "quedena");
 assert.deepEqual(BANNER_COLORS, ["quedena", "pink", "cyan", "yellow", "green"]);
 for (const color of BANNER_COLORS) assert.equal(isBannerConfig({ ...DEFAULT_BANNER_CONFIG, color }), true);
});
