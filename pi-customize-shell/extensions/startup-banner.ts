import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir, VERSION } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveAnimationPolicy, type AnimationPolicy } from "../lib/animation-policy.ts";
import { PI_SUBCOMMANDS } from "../lib/gentle-shell-launcher.ts";
import { gentlePiConfigHome } from "../lib/agent-home.ts";
import { LOCKUP, type LockupGrid } from "../lib/quedena-lockup.ts";
import { isChildSession } from "../lib/child-session.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";


import { BANNER_COLORS, DEFAULT_BANNER_CONFIG, type BannerColor, type BannerConfig } from "../lib/banner-config.ts";
// The banner settings' shape lives in lib/banner-config.ts (shared with the
// Desktop config store); this module keeps exporting it for its callers.
export { BANNER_COLORS, DEFAULT_BANNER_CONFIG, type BannerColor, type BannerConfig };
const BANNER_PALETTES: Record<BannerColor, { rose: [number, number, number]; label: [number, number, number]; value: [number, number, number]; logoFresh: [number, number, number]; logoDim: [number, number, number] }> = {
  quedena: { rose: [37, 99, 235], label: [148, 163, 184], value: [248, 250, 252], logoFresh: [96, 165, 250], logoDim: [37, 99, 235] },
  pink: { rose: [255, 118, 195], label: [200, 100, 160], value: [255, 140, 210], logoFresh: [255, 138, 206], logoDim: [95, 30, 60] },
  cyan: { rose: [95, 210, 255], label: [85, 170, 205], value: [130, 225, 255], logoFresh: [105, 220, 255], logoDim: [25, 80, 100] },
  yellow: { rose: [255, 210, 95], label: [210, 165, 65], value: [255, 225, 135], logoFresh: [255, 215, 105], logoDim: [105, 75, 25] },
  green: { rose: [110, 220, 145], label: [85, 175, 115], value: [145, 240, 170], logoFresh: [120, 230, 150], logoDim: [30, 95, 50] },
};

type RGB = [number, number, number];
const TICK_MS = 25; // animation clock unit; frames follow wall time, not timer callbacks
const FRAME_MS = 16; // repaint check cadence (~60 fps); a repaint happens only when a frame changes
const FADE_TICKS = 5;
const FADE_LEVELS = 4; // quantized brightness: unchanged rows stay byte-identical for the TUI diff
const LOGO_SWEEP_TICKS = 10; // logo reveal, left to right
const LETTER_GAP_TICKS = 2; // delay between letters

function isLightTerminal(): boolean {
  const forced = process.env.QS_BANNER_THEME;
  if (forced === "light") return true;
  if (forced === "dark") return false;
  const bg = Number((process.env.COLORFGBG ?? "").split(";").pop());
  return bg === 7 || bg === 15;
}

// Brand colors from Figma; text colors swap to their slate counterparts on dark terminals.
function palette(light: boolean): Record<string, RGB> {
  const word: RGB = light ? [0x0f, 0x17, 0x2a] : [0xf8, 0xfa, 0xfc];
  const studio: RGB = light ? [0x47, 0x55, 0x69] : [0x94, 0xa3, 0xb8];
  const p: Record<string, RGB> = { R: [0x25, 0x63, 0xeb], S: [0x60, 0xa5, 0xfa] };
  for (const c of "abcdefg") p[c] = word;
  for (const c of "hijklm") p[c] = studio;
  return p;
}

// Letter order: a..g = Quedena, h..m = Studio.
const LETTERS = "abcdefghijklm";

function scale(c: RGB, k: number): RGB {
  return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];
}
const fgEsc = (c: RGB) => `\x1b[38;2;${c[0]};${c[1]};${c[2]}m`;
const bgEsc = (c: RGB) => `\x1b[48;2;${c[0]};${c[1]};${c[2]}m`;
const RESET = "\x1b[0m";

function pickGrid(width: number): LockupGrid | undefined {
  for (const key of ["large", "medium", "small"] as const) {
    if (LOCKUP[key].chars[0].length + 4 <= width) return LOCKUP[key];
  }
  return undefined;
}

/** Tick at which a cell starts fading in. */
function cellStart(label: string, x: number, logoCols: number): number {
  if (label === "R" || label === "S") return Math.round((x / Math.max(1, logoCols)) * LOGO_SWEEP_TICKS);
  return LOGO_SWEEP_TICKS + LETTERS.indexOf(label) * LETTER_GAP_TICKS;
}

const END_TICK = LOGO_SWEEP_TICKS + (LETTERS.length - 1) * LETTER_GAP_TICKS + FADE_TICKS;

/** Quantized fade-in level in [0, 1]. */
function brightness(tick: number, start: number): number {
  const k = Math.max(0, Math.min(1, (tick - start) / FADE_TICKS));
  return Math.ceil(k * FADE_LEVELS) / FADE_LEVELS;
}

/** One row with color escapes emitted only when the color changes (keeps frames small). */
function renderRow(grid: LockupGrid, y: number, tick: number, pal: Record<string, RGB>, logoCols: number): string {
  const chars = [...grid.chars[y]];
  let out = "";
  let curFg = "";
  let curBg = "";
  for (let x = 0; x < chars.length; x++) {
    const f = grid.fg[y][x];
    const b = grid.bg[y][x];
    const k = f === "." ? 0 : brightness(tick, cellStart(f, x, logoCols));
    if (k <= 0) {
      if (curBg) { out += RESET; curFg = ""; curBg = ""; }
      out += " ";
      continue;
    }
    const fg = fgEsc(scale(pal[f], k));
    const bg = b === "." ? "" : bgEsc(scale(pal[b], brightness(tick, cellStart(b, x, logoCols))));
    if (curBg && !bg) { out += RESET; curFg = ""; curBg = ""; }
    if (fg !== curFg) { out += fg; curFg = fg; }
    if (bg !== curBg) { out += bg; curBg = bg; }
    out += chars[x];
  }
  return curFg || curBg ? out + RESET : out;
}

function center(line: string, visible: number, width: number): string {
  return " ".repeat(Math.max(0, Math.floor((width - visible) / 2))) + line;
}

function rgb(r: number, g: number, b: number, text: string): string {
  return `\x1b[38;2;${r};${g};${b}m${text}\x1b[39m`;
}

function gentleAiConfigHome(): string {
  return gentlePiConfigHome(process.env);
}

function bannerConfigPath(configHome = gentleAiConfigHome()): string {
  return join(configHome, "banner.json");
}

function normalizeBannerConfig(value: unknown): BannerConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ...DEFAULT_BANNER_CONFIG };
  const record = value as Record<string, unknown>;
  return {
    showRose: typeof record.showRose === "boolean" ? record.showRose : DEFAULT_BANNER_CONFIG.showRose,
    showTextLogo: typeof record.showTextLogo === "boolean" ? record.showTextLogo : DEFAULT_BANNER_CONFIG.showTextLogo,
    color: BANNER_COLORS.includes(record.color as BannerColor) ? record.color as BannerColor : DEFAULT_BANNER_CONFIG.color,
  };
}

// Modal mutations must not turn an unreadable or malformed existing file into defaults.
// Legacy banner commands retain their original tolerant read behavior below.
export async function readBannerConfigForEdit(configHome = gentleAiConfigHome()): Promise<BannerConfig> {
  const path = bannerConfigPath(configHome);
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_BANNER_CONFIG };
    throw new Error(`Cannot edit unreadable banner file: ${path}`, { cause: error });
  }
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error(`Cannot edit malformed banner file: ${path}`); }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`Cannot edit malformed banner file: ${path}`);
  const config = value as Record<string, unknown>;
  if (typeof config.showRose !== "boolean" || typeof config.showTextLogo !== "boolean" || !BANNER_COLORS.includes(config.color as BannerColor)) {
    throw new Error(`Cannot edit malformed banner file: ${path}`);
  }
  return { showRose: config.showRose, showTextLogo: config.showTextLogo, color: config.color as BannerColor };
}

export async function readBannerConfig(configHome = gentleAiConfigHome()): Promise<BannerConfig> {
  try {
    return normalizeBannerConfig(JSON.parse(await readFile(bannerConfigPath(configHome), "utf8")));
  } catch {
    return { ...DEFAULT_BANNER_CONFIG };
  }
}

export async function writeBannerConfig(config: BannerConfig, configHome = gentleAiConfigHome()): Promise<void> {
  const path = bannerConfigPath(configHome);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

function paletteColor(color: BannerColor, key: keyof typeof BANNER_PALETTES[BannerColor], text: string): string {
  const [r, g, b] = BANNER_PALETTES[color][key];
  return rgb(r, g, b, text);
}

// Compatibility export for upstream callers; the Quedena mark has no rose pulse.
export function rosePulseTicks(policy: AnimationPolicy): number {
  return policy === "quality" ? 4 : 2;
}

type CellType = "label" | "value" | "dim" | "accent" | "none";
type LayoutCell = { char: string; type: CellType };

class LayoutBuilder {
  lines: LayoutCell[][] = [];

  addRow() {
    this.lines.push([]);
  }

  add(type: CellType, text: string) {
    const row = this.lines[this.lines.length - 1];
    for (const char of text) row.push({ char, type });
  }

  center(width: number) {
    const row = this.lines[this.lines.length - 1];
    const pad = Math.max(0, Math.floor((width - row.length) / 2));
    const prefix: LayoutCell[] = Array.from({ length: pad }, () => ({
      char: " ",
      type: "none" as const,
    }));
    this.lines[this.lines.length - 1] = prefix.concat(row);
  }
}

const FULL_INTRO_MIN_ROWS = 30;
const FULL_INTRO_MIN_COLS = 80;
const MINIMAL_INTRO_MIN_ROWS = 20;
const MINIMAL_INTRO_MIN_COLS = 40;
const RESIZE_DEBOUNCE_MS = 150;
const RESIZE_GRACE_PERIOD_MS = 300;

type IntroMode = "full" | "minimal" | "skip";

function pickIntroMode(rows: number, cols: number): IntroMode {
  if (rows >= FULL_INTRO_MIN_ROWS && cols >= FULL_INTRO_MIN_COLS) return "full";
  if (rows >= MINIMAL_INTRO_MIN_ROWS && cols >= MINIMAL_INTRO_MIN_COLS) return "minimal";
  return "skip";
}

function currentIntroMode(): IntroMode {
  // process.stdout.rows/columns reflejan el tamaño real del TTY del proceso;
  // el TUI no expone alto en render(width) y por eso lo leemos directo acá.
  const rows = process.stdout.rows ?? 0;
  const cols = process.stdout.columns ?? 0;
  return pickIntroMode(rows, cols);
}

async function countBackgroundAgents(): Promise<number> {
  try {
    const entries = await readdir(join(getAgentDir(), "agents"), { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && entry.name.endsWith(".md") && !/^sdd-/.test(entry.name)).length;
  } catch {
    return 0;
  }
}

function packageNameFromSpec(spec: unknown): string | undefined {
  if (typeof spec !== "string") return undefined;
  const clean = spec.replace(/^npm:/, "");
  if (clean.startsWith("@")) {
    const parts = clean.split("@");
    return parts.length > 2 ? `@${parts[1]}` : clean;
  }
  return clean.split("@")[0] || undefined;
}

async function countPackageExtensions(packages: unknown[]): Promise<number> {
  const npmDir = join(getAgentDir(), "npm", "node_modules");
  let count = 0;
  for (const spec of packages) {
    const name = packageNameFromSpec(spec);
    if (!name) continue;
    try {
      const raw = await readFile(join(npmDir, name, "package.json"), "utf8");
      const pkg = JSON.parse(raw);
      const extensions = pkg?.pi?.extensions;
      if (Array.isArray(extensions)) count += extensions.length;
    } catch {
      // Packages installed from non-npm sources may not live in the npm dir.
    }
  }
  return count;
}

// A repository rooted at HOME can make even this lookup crawl; a timeout reads
// as the ordinary failure instead of holding the banner stats.
const GIT_BRANCH_TIMEOUT_MS = 3000;

export function readGitBranch(cwd: string, run: typeof execFile = execFile, timeoutMs = GIT_BRANCH_TIMEOUT_MS): Promise<string> {
  return new Promise((resolve) => {
    run("git", ["-C", cwd, "branch", "--show-current"], {
      encoding: "utf8",
      shell: false,
      windowsHide: true,
      timeout: timeoutMs,
    }, (error, stdout) => {
      if (error) {
        resolve("Not a git repo");
        return;
      }
      const branch = String(stdout).trim();
      resolve(branch ? `On branch ${branch}` : "Detached HEAD");
    });
  });
}

// Pi dispatches its subcommands purely on the first argument, so only that
// token decides. Flag values such as the package directory the Gentle Shell
// launcher injects with `-e <dir>` must not be mistaken for a subcommand.
const GUIDE_COMMAND = "gentle:guide";
export const GUIDE_REMINDER = "Tip: run /gentle:guide for a guided tour of Gentle Shell";

export function isPiCliSubcommandInvocation(argv: readonly string[]): boolean {
  const first = argv[2];
  return first !== undefined && (PI_SUBCOMMANDS as readonly string[]).includes(first);
}

export default function (pi: ExtensionAPI) {
  // Delegated rpc children report hasUI=true but have no terminal (gentle-shell#1690, #3386).
  if (isChildSession()) return;
  let disposeHeader = () => {};
  pi.on("session_shutdown", () => disposeHeader());
  const notifyBannerConfig = (ctx: any, config: BannerConfig) => {
    ctx.ui.notify(
      [
        `Startup banner: rose=${config.showRose ? "on" : "off"}, text logo=${config.showTextLogo ? "on" : "off"}, color=${config.color}`,
        `Config: ${bannerConfigPath()}`,
        "Changes apply on the next startup banner render.",
      ].join("\n"),
      "info",
    );
  };

  const registerBannerCommand = (name: string) => {
    pi.registerCommand(name, {
      description: "Configure the Quedena startup banner (text logo toggles lockup; rose is legacy; color affects stats).",
      handler: async (_args, ctx) => {
        const config = await readBannerConfig();
        const selected = await ctx.ui.select("Startup banner", [
          `Rose: ${config.showRose ? "on" : "off"}`,
          `Text logo: ${config.showTextLogo ? "on" : "off"}`,
          `Color: ${config.color}`,
        ]);
        if (!selected) return;
        if (selected.startsWith("Rose:")) config.showRose = !config.showRose;
        else if (selected.startsWith("Text logo:")) config.showTextLogo = !config.showTextLogo;
        else if (selected.startsWith("Color:")) {
          const color = await ctx.ui.select("Startup banner color", [...BANNER_COLORS]);
          if (!color) return;
          config.color = color as BannerColor;
        }
        await writeBannerConfig(config);
        notifyBannerConfig(ctx, config);
      },
    });
  };
  const registerToggleCommand = (name: string, key: "showRose" | "showTextLogo") => {
    pi.registerCommand(name, {
      description: `Toggle startup banner ${key === "showRose" ? "legacy rose setting (no visual effect)" : "Quedena lockup"}.`,
      handler: async (_args, ctx) => {
        const config = await readBannerConfig();
        config[key] = !config[key];
        await writeBannerConfig(config);
        notifyBannerConfig(ctx, config);
      },
    });
  };
  const registerColorCommand = (name: string) => {
    pi.registerCommand(name, {
      description: "Set startup stats color preset (Quedena art uses QS_BANNER_THEME).",
      handler: async (args, ctx) => {
        const config = await readBannerConfig();
        const requested = String(args ?? "").trim() as BannerColor;
        if (BANNER_COLORS.includes(requested)) {
          config.color = requested;
        } else {
          const selected = await ctx.ui.select("Startup banner color", [...BANNER_COLORS]);
          if (!selected) return;
          config.color = selected as BannerColor;
        }
        await writeBannerConfig(config);
        notifyBannerConfig(ctx, config);
      },
    });
  };
  registerBannerCommand("gentle:banner");
  registerToggleCommand("gentle:toggle-rose", "showRose");
  registerToggleCommand("gentle:toggle-text-logo", "showTextLogo");
  registerColorCommand("gentle:banner-color");

  pi.on("session_start", async (_event, ctx) => {
    disposeHeader();
    if (!ctx.hasUI) return;
    // Delegated rpc children report hasUI=true but have no terminal to paint
    // (gentle-shell#1690); do not rely on a piped stdout lacking rows/columns.
    if (isChildSession()) return;

    // CLI subcommands such as `pi update` or `pi install` skip the animated intro.
    if (isPiCliSubcommandInvocation(process.argv)) return;

    // /reload re-fires session_start with reason "reload". The splash is a
    // first-start experience, so the intro must not run again; but the
    // disposeHeader() above already dropped the previous header, and banner
    // changes are documented to apply on the next session or /reload. Returning
    // early here would leave the editor without a header, so a reload repaints
    // the complete static artwork instead (see the header factory below).
    const reload = (_event as { reason?: string })?.reason === "reload";
    if (currentIntroMode() === "skip") return;

    // Pi has already started its renderer. Let setHeader schedule the paint;
    // clearing stdout here would leave its previous-frame cache out of sync.
    const bannerConfig = await readBannerConfig();
    const pal = palette(isLightTerminal());

    let gitBranch = "Not a git repo";
    let mcpServersCount = 0;
    let extensionsCount = 0;
    let packagesCount = 0;
    let backgroundAgentsCount = 0;

    const allCommands = pi.getCommands();
    // A one-line reminder under the banner on every start, while the tour exists.
    const guideReminder = allCommands.some((c) => c.name === GUIDE_COMMAND) ? GUIDE_REMINDER : undefined;
    const skills = allCommands.filter((c) => c.source === "skill");
    const allTools = pi.getAllTools();
    const customTools = allTools.filter(
      (t) => !["builtin", "sdk"].includes(t.sourceInfo.source),
    );

    setTimeout(() => {
      readGitBranch(ctx.cwd)
        .then((branch) => { gitBranch = branch; })
        .finally(() => refreshStats());
    }, 100);

    setTimeout(() => {
      (async () => {
        try {
          // Same global mcp.json Pi itself loads: <agentDir>/mcp.json, which
          // follows PI_CODING_AGENT_DIR (for example the Gentle Shell home).
          const raw = await readFile(
            join(getAgentDir(), "mcp.json"),
            "utf8",
          );
          const cfg = JSON.parse(raw);
          mcpServersCount = Object.keys(cfg.mcpServers || {}).length;
        } catch {
          mcpServersCount = 0;
        }
        refreshStats();
      })();
    }, 150);

    setTimeout(() => {
      (async () => {
        try {
          backgroundAgentsCount = await countBackgroundAgents();
          // Active agent dir settings, like mcp.json above.
          const raw = await readFile(
            join(getAgentDir(), "settings.json"),
            "utf8",
          );
          const cfg = JSON.parse(raw);
          const packages = Array.isArray(cfg.packages) ? cfg.packages : [];
          packagesCount = packages.length;
          extensionsCount = await countPackageExtensions(packages);
        } catch {
          extensionsCount = 0;
          packagesCount = 0;
        }
        refreshStats();
      })();
    }, 200);

    let tick = 0;
    let refreshStats = () => {};
    let headerCache: { key: string; out: string[] } | null = null;
    const state = {
      timer: null as NodeJS.Timeout | null,
      boot: null as NodeJS.Timeout | null,
      disposed: false,
      mode: currentIntroMode() as IntroMode,
      resizeHandler: null as (() => void) | null,
      resizeDebounceTimer: null as NodeJS.Timeout | null,
    };

    const cleanup = () => {
      state.disposed = true;
      if (state.boot) clearTimeout(state.boot);
      state.boot = null;
      refreshStats = () => {};
      if (state.timer) {
        clearInterval(state.timer);
        state.timer = null;
      }
      if (state.resizeHandler) {
        process.stdout.off("resize", state.resizeHandler);
        state.resizeHandler = null;
      }
      if (state.resizeDebounceTimer) {
        clearTimeout(state.resizeDebounceTimer);
        state.resizeDebounceTimer = null;
      }
    };

    disposeHeader = cleanup;
    state.boot = setTimeout(() => {
      state.boot = null;
      if (state.disposed) return;
      ctx.ui.setHeader((tui, theme) => {
        if (state.timer) clearInterval(state.timer);
        headerCache = null;

        refreshStats = () => tui.requestRender();
        // Capture once: a command changes the live prompt, not this intro.
        const animationPolicy = resolveAnimationPolicy().policy;
        if (reload || animationPolicy === "potato") {
          tick = END_TICK;
          state.timer = null;
        } else {
          const start = performance.now();
          state.timer = setInterval(() => {
            const next = Math.min(END_TICK, Math.floor((performance.now() - start) / TICK_MS));
            if (next === tick) return;
            tick = next;
            if (tick >= END_TICK) {
              clearInterval(state.timer!);
              state.timer = null;
            }
            try { tui.requestRender(); } catch { cleanup(); }
          }, FRAME_MS);
        }

        // Grace period: pi-tui emite resizes transitorios mientras compone su layout inicial.
        const bootStart = Date.now();
        const resizeHandler = () => {
          if (Date.now() - bootStart < RESIZE_GRACE_PERIOD_MS) return;
          if (state.resizeDebounceTimer) clearTimeout(state.resizeDebounceTimer);
          state.resizeDebounceTimer = setTimeout(() => {
            state.resizeDebounceTimer = null;
            const next = currentIntroMode();
            if (next === state.mode) return;
            state.mode = next;
            // Pi owns removal in skip mode; keep listening for later expansion.
            try {
              tui.requestRender();
            } catch {
              cleanup();
            }
          }, RESIZE_DEBOUNCE_MS);
        };
        state.resizeHandler = resizeHandler;
        process.stdout.on("resize", resizeHandler);

        return {
          /** Renders the persistent header grid; memoized per width, tick, mode and stats so static passes reuse the built lines. */
          render(width: number): string[] {
            if (state.mode === "skip") return [];
            const headerKey = `${width}|${tick}|${state.mode}|${gitBranch}|${mcpServersCount}|${extensionsCount}|${packagesCount}|${backgroundAgentsCount}|${ctx.cwd}|${skills.length}|${customTools.length}`;
            if (headerCache?.key === headerKey) return headerCache.out;

            // Lockup and stats share one centered width, rather than centering
            // each stats row independently.
            const grid = bannerConfig.showTextLogo ? pickGrid(width) : undefined;
            const blockWidth = grid?.chars[0].length ?? (bannerConfig.showTextLogo ? Math.min(16, width) : Math.max(1, width - 4));
            const left = Math.max(0, Math.floor((width - blockWidth) / 2));
            const b = new LayoutBuilder();
            b.addRow();

            if (state.mode === "full" || (!bannerConfig.showRose && !bannerConfig.showTextLogo)) {
              b.addRow(); // breathing room after the lockup
              const pairs: Array<[string, string]> = [
                ["GIT:", gitBranch],
                ["PATH:", ctx.cwd],
                ["MCP:", `${mcpServersCount} server(s)`],
                ["AGENTS:", `${backgroundAgentsCount} agents`],
                ["PLUGINS:", `${packagesCount} package(s)`],
                ["SKILLS:", `${skills.length} loaded`],
                ["EXTENSIONS:", `${extensionsCount} active`],
                ["VER:", `v${VERSION}`],
                ["TOOLS:", `${customTools.length} custom`],
              ].map(([label, value]) => [label, value.replace(/\s+/g, " ").trim()]);
              const gapMin = 4;
              const columnsFor = (count: number) => {
                const rows = Math.ceil(pairs.length / count);
                return Array.from({ length: count }, (_, col) => {
                  const cells = pairs.slice(col * rows, (col + 1) * rows);
                  const labelWidth = Math.max(...cells.map(([label]) => label.length));
                  const desired = Math.max(...cells.map(([, value]) => visibleWidth(value)));
                  return { cells, labelWidth, desired, valueWidth: Math.min(8, desired) };
                });
              };
              let columns = columnsFor(3);
              for (const count of [3, 2, 1]) {
                columns = columnsFor(count);
                const minimum = columns.reduce((sum, col) => sum + col.labelWidth + 2 + col.valueWidth, 0) + gapMin * (count - 1);
                if (minimum <= blockWidth || count === 1) break;
              }
              const fixed = columns.reduce((sum, col) => sum + col.labelWidth + 2, 0) + gapMin * (columns.length - 1);
              let remaining = Math.max(0, blockWidth - fixed);
              // Share the value budget fairly, then spend any spare space on
              // equal gutters. Long paths/branches cannot crowd out a column.
              for (const col of columns) col.valueWidth = 0;
              while (remaining > 0) {
                let grew = false;
                for (const col of columns) {
                  if (remaining && col.valueWidth < col.desired) {
                    col.valueWidth++;
                    remaining--;
                    grew = true;
                  }
                }
                if (!grew) break;
              }
              const gap = gapMin + (columns.length > 1 ? Math.floor(remaining / (columns.length - 1)) : 0);
              for (let row = 0; row < columns[0].cells.length; row++) {
                b.addRow();
                b.add("none", " ".repeat(left));
                columns.forEach((col, index) => {
                  if (index) b.add("none", " ".repeat(gap));
                  const pair = col.cells[row];
                  if (!pair) {
                    b.add("none", " ".repeat(col.labelWidth + 2 + col.valueWidth));
                    return;
                  }
                  b.add("label", pair[0].padEnd(col.labelWidth));
                  b.add("none", "  ");
                  // Truncation may append an ANSI reset; cells are plain text
                  // and receive their palette only in the output pass below.
                  const value = stripAnsi(truncateToWidth(pair[1], col.valueWidth, ""));
                  b.add("value", value);
                  b.add("none", " ".repeat(Math.max(0, col.valueWidth - visibleWidth(value))));
                });
              }

              b.addRow();
              b.center(width);
            }

            const out: string[] = [""];
            const layout = b.lines.slice(1);

            // showTextLogo controls the whole lockup. showRose is retained only
            // for config compatibility; color still controls the stats below.
            if (bannerConfig.showTextLogo) {
              if (grid) {
                const visible = grid.chars[0].length;
                const logoCols = Math.max(...grid.fg.map(r => Math.max(r.lastIndexOf("S"), r.lastIndexOf("R")) + 1));
                for (let y = 0; y < grid.chars.length; y++) {
                  out.push(truncateToWidth(center(renderRow(grid, y, tick, pal, logoCols), visible, width), Math.max(1, width), ""));
                }
              } else {
                const k = brightness(tick, 0);
                out.push(truncateToWidth(center(`${fgEsc(scale(pal.R, k))}●${RESET} ${fgEsc(scale(pal.a, k))}\x1b[1mQuedena${RESET} ${fgEsc(scale(pal.h, k))}Studio${RESET}`, 16, width), Math.max(1, width), ""));
              }
            }

            for (let y = 0; y < layout.length; y++) {
              const row = layout[y] || [];
              let line = "";
              for (const cell of row) {
                if (cell.char === " ") { line += " "; continue; }
                switch (cell.type) {
                  case "label":
                    line += paletteColor(bannerConfig.color, "label", cell.char);
                    break;
                  case "value":
                    line += paletteColor(bannerConfig.color, "value", cell.char);
                    break;
                  case "dim":
                    line += theme.fg("dim", cell.char);
                    break;
                  case "accent":
                    line += theme.fg("accent", cell.char);
                    break;
                  default:
                    line += cell.char;
                }
              }

              out.push(truncateToWidth(line, Math.max(1, width), ""));
            }

            if (guideReminder) {
              if (out.at(-1)?.trim()) out.push("");
              const pad = " ".repeat(Math.max(0, Math.floor((width - guideReminder.length) / 2)));
              out.push(truncateToWidth(paletteColor(bannerConfig.color, "label", pad + guideReminder), Math.max(1, width), ""));
            }
            headerCache = { key: headerKey, out };
            return out;
          },
          invalidate() { headerCache = null; },
          dispose() {
            cleanup();
          },
        };
      });
    }, 0); // next tick: with quietStartup true Pi paints an empty header first, so a longer delay is visible
  });
}
