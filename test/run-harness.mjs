// Local harness: renders the packaged bundle (.tmp/drop, produced by `pbiviz package`) in headless Chrome with EXAMPLE DATA.
//   PUPPETEER=/path/to/puppeteer-core CHROME=/usr/bin/google-chrome FONTCONFIG_FILE=test/fonts.conf node test/run-harness.mjs [screenshotDir]
import { createRequire } from "module";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER || "puppeteer-core");
const here = path.dirname(fileURLToPath(import.meta.url));
const shotDir = process.argv[2] || path.join(here, "screenshots");
fs.mkdirSync(shotDir, { recursive: true });
const caps = JSON.parse(fs.readFileSync(path.join(here, "..", "capabilities.json"), "utf8"));

// ---------- EXAMPLE DATA (made up, sales-program style) ----------
const BANKERS = ["Thandi Mokoena", "Kabelo Dlamini", "Ayesha Khan", "Lebo Nkosi", "Sipho Zulu", "Nomsa Pillay", "Ravi Singh", "Zinhle Tshabalala", "Pieter van Wyk", "Jabu Khumalo"];
const ACT = [4.8e6, 3.1e6, 5.6e6, 2.2e6, 4.1e6, 6.3e6, 3.6e6, 1.9e6, 5.0e6, 4.4e6];
const TGT = [5.0e6, 4.5e6, 5.0e6, 4.0e6, 4.2e6, 5.5e6, 4.0e6, 3.0e6, 4.8e6, 5.2e6];
const FC = [5.2e6, 3.9e6, 5.9e6, 3.0e6, 4.4e6, 6.0e6, 3.8e6, 2.6e6, 5.1e6, 4.9e6];
function spec({ names = BANKERS, act = ACT, tgt = TGT, fc = null, ranges = null, fmt = '"R" #,0', tips = false, cat = true, target = true } = {}) {
  const columns = [];
  if (cat) columns.push({ name: "Banker", roles: ["category"], type: "text", values: names });
  columns.push({ name: "Sales", roles: ["actual"], measure: true, type: "number", format: fmt, values: act });
  if (target) columns.push({ name: "Sales Target", roles: ["target"], measure: true, type: "number", format: fmt, values: tgt });
  if (ranges) ["range1", "range2", "range3"].slice(0, ranges.length).forEach((r, i) => columns.push({ name: "Band " + (i + 1), roles: [r], measure: true, type: "number", format: fmt, values: ranges[i] }));
  if (fc) columns.push({ name: "Sales Forecast", roles: ["comparative"], measure: true, type: "number", format: fmt, values: fc });
  if (tips) columns.push({ name: "Active Clients", roles: ["tooltips"], measure: true, type: "number", format: "#,0", values: names.map((_, i) => 40 + i * 3) });
  return { columns };
}
const many = n => { const names = Array.from({ length: n }, (_, i) => "Banker " + (i + 1)); const tgt = names.map((_, i) => 3e6 + (i % 7) * 4e5); const act = tgt.map((t, i) => Math.round(t * (0.45 + ((i * 37) % 100) / 100))); return { names, act, tgt }; };
const withObjects = (s, objects) => ({ ...s, objects: { ...(s.objects || {}), ...objects } });

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--font-render-hinting=none"], headless: "new" });
const page = await browser.newPage();
await page.setViewport({ width: 1700, height: 1000, deviceScaleFactor: 2 });
const pageErrors = []; page.on("pageerror", e => pageErrors.push(String(e))); page.on("console", m => { if (m.type() === "error") pageErrors.push(m.text()); });
page.on("request", r => { const u = r.url(); if (!u.startsWith("file:") && !u.startsWith("data:")) pageErrors.push("external request: " + u); });
await page.goto("file://" + path.join(here, "harness.html"));
let fail = 0, pass = 0; const ok = (c, msg) => { console.log((c ? "PASS " : "FAIL ") + msg); if (c) pass++; else fail++; };
const render = (s, vp = { width: 900, height: 520 }, opts = {}) => page.evaluate((s, v, o) => window.render(s ? window.makeTable(s, o) : null, v, o), s, vp, opts);
const shot = async name => { const el = await page.$("#host"); await el.screenshot({ path: path.join(shotDir, name) }); console.log("  screenshot " + path.join(shotDir, name)); };

// ---- 0. format pane model matches capabilities ----
await render(spec(), { width: 600, height: 400 });
const fm = await page.evaluate(() => window.formattingModelInfo());
const capProps = new Set(Object.entries(caps.objects).flatMap(([o, v]) => Object.keys(v.properties).map(p => o + "." + p)));
const missing = fm.props.filter(p => !capProps.has(p)), unused = [...capProps].filter(p => !fm.props.includes(p));
ok(missing.length === 0, "every format pane slice is declared in capabilities (" + fm.props.length + " slices)" + (missing.length ? " missing: " + missing.join(",") : ""));
ok(unused.length === 0, "every capabilities property has a slice" + (unused.length ? " unused: " + unused.join(",") : ""));
console.log("  cards:", fm.cards.join(" | "));
ok(caps.dataRoles.every(r => r.kind === "GroupingOrMeasure"), "all data roles are GroupingOrMeasure (" + caps.dataRoles.map(r => r.name).join(",") + ")");
ok(!!caps.dataViewMappings[0].table, "table dataViewMapping");
const sizeProps = Object.entries(caps.objects.textSizes.properties).filter(([k]) => k.endsWith("Size")).length;
ok(sizeProps === 5, "text size slices present");

// ---- 1. default horizontal, bands default 50/75/100 ----
let r = await render(spec(), { width: 900, height: 480 });
console.log("  default:", JSON.stringify({ n: r.n, v: r.values.slice(0, 3), p: r.pcts.slice(0, 3), ticks: r.ticks }));
ok(r.n === 10 && r.targets === 10 && r.bars.length === 10, "10 bankers: 10 bars and 10 target markers");
ok(r.bands.every(b => b.length === 3), "default bands: 3 bands per row (50% / 75% / 100% of target)");
ok(r.pcts[0] === "96%" && /R/.test(r.values[0]), "data labels show value and % of target (" + r.values[0] + " | " + r.pcts[0] + ")");
ok(r.minFont >= 10 && r.fams.length === 1 && r.fams[0] === "Calibri", "Calibri, min font " + r.minFont);
ok(!r.svgNaN && r.errors.length === 0, "no NaN in svg/css, no errors");
ok(r.ticks.length >= 3, "axis ticks: " + r.ticks.join(" "));
await shot("01_horizontal_default.png");

// colours by threshold
const colourOf = (res, i) => res.bars[i].bg;
const c0 = colourOf(r, 0), c3 = colourOf(r, 3), c5 = colourOf(r, 5); // 96% warn, 55% poor, 115% good
ok(new Set([c0, c3, c5]).size === 3, "threshold colours differ for 96% / 55% / 115% (" + [c0, c3, c5].join(" ; ") + ")");
ok(/192, 57, 43/.test(c3) && /46, 139, 87/.test(c5) && /224, 161, 0/.test(c0), "poor / warning / good colours correct");

// ---- 2. explicit ranges + forecast ----
const rg = [TGT.map(t => t * 0.6), TGT.map(t => t * 0.85), TGT.map(t => t * 1.2)];
r = await render(spec({ fc: FC, ranges: rg, tips: true }), { width: 900, height: 480 });
ok(r.comps === 10, "comparative marker drawn for every row");
ok(r.bands.every(b => b.length === 3), "bound ranges: 3 bands");
const partial = spec({ fc: FC, ranges: [rg[0]] });
r = await render(partial, { width: 900, height: 480 });
ok(r.bands.every(b => b.length === 3), "only Range 1 bound: the other bands fall back to 75% / 100%");
await shot("02_ranges_and_forecast.png");
r = await render(withObjects(spec({ fc: FC }), { legend: { show: true, position: "top" } }), { width: 900, height: 480 });
ok(r.legend.length >= 4, "legend: " + r.legend.join(" / "));
await shot("03_legend_forecast_diamond.png");

// ---- 3. vertical ----
r = await render(withObjects(spec({ fc: FC }), { layout: { orientation: "vertical", columnWidth: 84 }, legend: { show: true, position: "bottom" } }), { width: 900, height: 480 });
ok(r.n === 10 && r.bars.every(b => b.b !== undefined) && r.bars[0].h !== "", "vertical orientation draws bars upwards (height %)");
ok(r.ticks.length >= 3 && r.values.length === 10 && r.pcts.length === 10, "vertical: axis, value and % labels");
await shot("04_vertical.png");

// ---- 4. sorting ----
const order = async by => (await render(withObjects(spec(), { layout: { sortBy: by } }), { width: 900, height: 480 })).names;
const byActual = await order("actualDesc"); ok(byActual[0] === "Nomsa Pillay" && byActual[9] === "Zinhle Tshabalala", "sort by actual high to low");
const byActualAsc = await order("actualAsc"); ok(byActualAsc[0] === "Zinhle Tshabalala", "sort by actual low to high");
const byPct = await order("pctDesc"); ok(byPct[0] === "Nomsa Pillay" && byPct[1] === "Ayesha Khan", "sort by % of target high to low (" + byPct.slice(0, 3) + ")");
const byPctAsc = await order("pctAsc"); ok(byPctAsc[0] === "Kabelo Dlamini" || byPctAsc[0] === "Lebo Nkosi", "sort by % of target low to high (" + byPctAsc[0] + ")");
const byName = await order("nameAz"); ok(byName[0] === "Ayesha Khan" && byName[9] === "Zinhle Tshabalala", "sort by name A to Z");
const byNameZa = await order("nameZa"); ok(byNameZa[0] === "Zinhle Tshabalala", "sort by name Z to A");
const byNone = await order("none"); ok(byNone[0] === "Thandi Mokoena", "no sorting keeps the data order");
r = await render(withObjects(spec(), { layout: { sortBy: "pctDesc" } }), { width: 900, height: 480 });
await shot("05_sorted_by_pct_of_target.png");

// ---- 5. data labels ----
r = await render(withObjects(spec(), { labels: { showPct: false } }), { width: 900, height: 400 });
ok(r.values.length === 10 && r.pcts.length === 0, "labels: value only");
r = await render(withObjects(spec(), { labels: { showValue: false } }), { width: 900, height: 400 });
ok(r.values.length === 0 && r.pcts.length === 10, "labels: % of target only");
r = await render(withObjects(spec(), { labels: { show: false } }), { width: 900, height: 400 });
ok(r.values.length === 0 && r.pcts.length === 0, "labels hidden");
r = await render(withObjects(spec(), { labels: { showTarget: true }, numbers: { displayUnits: "M", autoDecimals: false, decimals: 1 } }), { width: 900, height: 400 });
console.log("  labels with target, M:", r.values.slice(0, 2));
ok(/M/.test(r.values[0]) && /\//.test(r.values[0]), "display units M and 'value / target' label");
r = await render(withObjects(spec(), { labels: { position: "bar" } }), { width: 900, height: 400 });
await shot("06_labels_at_bar_end.png");

// ---- 6. conditional colours ----
r = await render(withObjects(spec(), { bar: { colorMode: "single", color: { solid: { color: "#123456" } } } }), { width: 900, height: 400 });
ok(r.bars.every(b => /18, 52, 86/.test(b.bg)), "single colour mode");
const fx = { ...spec(), rowObjects: { 3: { bar: { color: { solid: { color: "#7A3E9D" } } } } } };
r = await render(fx, { width: 900, height: 400 });
ok(/122, 62, 157/.test(r.bars[3].bg) && !/122, 62, 157/.test(r.bars[2].bg), "fx rule colour overrides the thresholds for that row");
r = await render(withObjects(spec(), { bar: { lowThreshold: 50, highThreshold: 120 } }), { width: 900, height: 400 });
ok(!/192, 57, 43/.test(r.bars[3].bg) && /224, 161, 0/.test(r.bars[3].bg), "configurable thresholds (55% is now a warning)");
const lowAct = [20, 30, 25, 40, 18, 22, 35, 28, 24, 26], lowTgt = Array(10).fill(30);
r = await render(withObjects(spec({ act: lowAct, tgt: lowTgt, fmt: "0.0" }), { bar: { lowerIsBetter: true } }), { width: 900, height: 400 });
const r2 = await render(spec({ act: lowAct, tgt: lowTgt, fmt: "0.0" }), { width: 900, height: 400 });
ok(JSON.stringify(r.bars.map(b => b.bg)) !== JSON.stringify(r2.bars.map(b => b.bg)), "lower is better flips good / poor");
const noT = await render(spec({ target: false }), { width: 900, height: 400 });
ok(noT.n === 10 && noT.targets === 0 && noT.notes.some(n => /Add a Target/.test(n)) && noT.bands.every(b => b.length === 0), "no Target: bars only, no bands, note explains");
await shot("07_no_target.png");
r = await render(withObjects(spec(), { bar: { colorMode: "single" }, ranges: { color1: "#F4B8B0", color2: "#F8E0A8", color3: "#BFE3CC" }, target: { style: "diamond", color: "#222222" }, comparative: { show: false } }), { width: 900, height: 400 });
await shot("08_custom_colours_diamond_target.png");

// ---- 7. scrolling and row height ----
const big = many(40);
r = await render(spec(big), { width: 700, height: 400 });
console.log("  40 rows:", JSON.stringify({ scrollH: r.scrollH, clientH: r.clientH, rowH: r.rowH }));
ok(r.n === 40 && r.scrollH > r.clientH + 100, "40 rows scroll vertically");
ok(Math.abs(r.rowH - 36) < 1, "default row height 36");
r = await render(withObjects(spec(big), { layout: { rowHeight: 24 } }), { width: 700, height: 400 });
ok(Math.abs(r.rowH - 24) < 1 && r.scrollH > r.clientH, "row height setting (24px) honoured, still scrolls");
await shot("09_many_rows_scroll.png");
await page.evaluate(() => { document.querySelector(".bt-scroll").scrollTop = 400; });
await shot("10_many_rows_scrolled_axis_pinned.png");
r = await render(withObjects(spec(big), { layout: { orientation: "vertical", columnWidth: 70 } }), { width: 700, height: 400 });
ok(r.n === 40 && r.scrollW > r.clientW + 100, "40 columns scroll sideways (vertical)");
await shot("11_vertical_many_scroll.png");
r = await render(withObjects(spec({ ...many(4) }), { layout: { fillVisual: true } }), { width: 700, height: 400 });
ok(r.rowH > 60, "stretch rows to fill the visual (" + Math.round(r.rowH) + "px)");
r = await render(withObjects(spec(many(300)), { layout: { maxRows: 100 } }), { width: 700, height: 400 });
ok(r.n === 100 && r.notes.some(n => /first 100 of 300/.test(n)), "maximum rows with note");

// ---- 8. axis ----
r = await render(withObjects(spec(), { axis: { show: false } }), { width: 900, height: 400 });
ok(r.ticks.length === 0 && r.grid === 0, "axis off: no ticks, no gridlines");
r = await render(withObjects(spec(), { axis: { showGrid: false } }), { width: 900, height: 400 });
ok(r.ticks.length > 0 && r.grid === 0, "gridlines can be hidden");
r = await render(withObjects(spec(), { axis: { autoMax: false, max: 10000000, autoMin: false, min: 0, tickCount: 3 } }), { width: 900, height: 400 });
console.log("  fixed axis:", r.ticks.join(" "));
ok(r.ticks.length >= 3 && /10/.test(r.ticks[r.ticks.length - 1]), "fixed axis maximum");
r = await render(withObjects(spec(), { layout: { scaleMode: "perRow" } }), { width: 900, height: 400 });
ok(r.ticks.length === 0 && r.notes.some(n => /own maximum/.test(n)), "per-row scale hides the axis");
const neg = spec({ act: [-2e6, 1e6, 3e6, -5e5], tgt: [1e6, 1e6, 2e6, 1e6], names: ["A", "B", "C", "D"] });
r = await render(neg, { width: 700, height: 300 });
ok(!r.svgNaN && r.errors.length === 0 && r.ticks.some(t => /-/.test(t)), "negative values: axis starts below zero (" + r.ticks.join(" ") + ")");
ok(r.pcts[0] === "-200%", "negative % of target keeps its sign (" + r.pcts[0] + ")");
await shot("12_negative_values.png");

// ---- 9. tooltips and selection ----
r = await render(spec({ fc: FC, ranges: rg, tips: true }), { width: 900, height: 480 });
await page.evaluate(() => window.click(".bt-row", 1));
r = await page.evaluate(() => window.inspect());
ok(r.log.select.length === 1 && r.log.select[0].keys.length === 1, "click selects the row");
ok(r.opac[0] !== "1" && r.opac[1] === "1", "unselected rows are dimmed (" + r.opac.slice(0, 3) + ")");
await shot("13_selected_row.png");
await page.evaluate(() => window.click(".bt-row", 2, { ctrlKey: true }));
r = await page.evaluate(() => window.inspect());
ok(r.log.select[1].multi === true, "ctrl+click multi-selects");
let tip = await page.evaluate(() => window.hover(".bt-row", 0.5, 0));
console.log("  tooltip:", JSON.stringify(tip && tip[1].dataItems.map(d => d.displayName + "=" + d.value)));
ok(tip && tip[0] === "show" && ["Sales", "Sales Target", "% of target", "Variance", "Sales Forecast", "Band 1", "Active Clients"].every(n => tip[1].dataItems.some(d => d.displayName === n)), "tooltip: actual, target, %, variance, forecast, ranges, extra fields");
await page.evaluate(() => window.click(".bt-scroll", 0));
r = await page.evaluate(() => window.inspect());
ok(r.log.clear === 1, "click on empty area clears the selection");
r = await render(spec(), { width: 900, height: 480 }, { noIdentity: true });
await page.evaluate(() => window.click(".bt-row", 0));
r = await page.evaluate(() => window.inspect());
ok(r.n === 10 && r.errors.length === 0 && r.log.select.length === 0, "no identities: renders, click is a safe no-op");
await page.evaluate(() => window.render(window.makeTable(window.__spec || { columns: [] }), { width: 10, height: 10 }, {})).catch(() => {});

// ---- 10. grouping, several category fields, duplicates ----
const two = spec();
two.columns.splice(0, 0, { name: "Region", roles: ["category"], type: "text", values: BANKERS.map((_, i) => i < 5 ? "Gauteng" : "Cape") });
r = await render(two, { width: 900, height: 480 });
ok(/Gauteng/.test(r.names[0]) && /Thandi/.test(r.names[0]), "several category fields are joined (" + r.names[0] + ")");
const dup = spec({ names: ["A", "A", "B"], act: [10, 20, 30], tgt: [20, 20, 20], fmt: "#,0" });
r = await render(dup, { width: 600, height: 300 });
ok(r.n === 2 && r.notes.some(n => /share a category/.test(n)), "duplicate categories are added together with a note");
const nocat = spec({ cat: false, names: [1], act: [4.8e6], tgt: [5e6] });
r = await render(nocat, { width: 600, height: 200 });
ok(r.n === 1 && r.errors.length === 0, "no Category: a single bullet");

// ---- 11. diagnostics ----
r = await render(null, { width: 500, height: 300 });
ok(/Add fields/.test(r.empty || ""), "empty visual shows onboarding text");
await shot("14_empty_onboarding.png");
r = await render({ columns: [{ name: "Banker", roles: ["category"], type: "text", values: ["A", "B"] }] }, { width: 500, height: 300 });
ok(/Add a field to Actual/.test(r.empty || ""), "no Actual: " + r.empty);
await shot("15_diagnostic_no_actual.png");
r = await render({ columns: [{ name: "Sales", roles: ["actual"], measure: true, type: "text", values: ["n/a", "tbd"] }] }, { width: 500, height: 300 });
ok(/could not be read as numbers/.test(r.empty || ""), "text-only Actual: " + r.empty);
r = await render({ columns: [{ name: "Sales", roles: ["actual"], measure: true, type: "number", values: [] }] }, { width: 500, height: 300 });
ok(/no rows/.test(r.empty || ""), "no rows: " + r.empty);
r = await render({ columns: [{ name: "Banker", roles: ["category"], type: "text", values: ["A", "B", "C"] }, { name: "Sales", roles: ["actual"], measure: true, type: "text", values: ["R 1 200", "1,300.50", "(250)"] }, { name: "T", roles: ["target"], measure: true, type: "text", values: ["x", "y", "z"] }] }, { width: 500, height: 300 });
ok(r.n === 3 && /250/.test(r.values[2]) && r.notes.some(n => /not numbers/.test(n)), "numbers delivered as text are parsed; a text target is ignored with a note (" + r.values + ")");
const blanks = spec({ act: [4e6, null, 5e6, 3e6, null, 6e6, 2e6, 1e6, 4e6, 5e6] });
r = await render(blanks, { width: 700, height: 400 });
ok(r.n === 10 && r.bars.length === 8 && r.errors.length === 0 && r.notes.some(n => /without a numeric Actual/.test(n)), "blank actuals are drawn without a bar and a note says so");

// ---- 12. text sizes: minimum 10, family ----
r = await render(withObjects(spec(), { textSizes: { categorySize: 4, labelSize: 2, axisSize: 1, legendSize: 0, messageSize: 8 }, legend: { show: true } }), { width: 900, height: 480 });
ok(r.minFont >= 10, "text sizes below 10 are clamped to 10 (min " + r.minFont + ")");
await shot("16_min_text_size_clamped.png");
r = await render(withObjects(spec(), { textSizes: { fontFamily: "Georgia", categorySize: 16, labelSize: 14, axisSize: 12 } }), { width: 900, height: 480 });
ok(r.fams.length === 1 && r.fams[0] === "Georgia" && r.minFont >= 12, "font family and larger sizes apply");
await shot("17_large_georgia.png");
r = await render(withObjects(spec(), { category: { show: false } }), { width: 900, height: 400 });
ok(r.names.every(n => n === ""), "category labels can be hidden");
r = await render(withObjects(spec(), { category: { widthMode: "fixed", width: 100 } }), { width: 900, height: 400 });
await shot("18_fixed_label_width.png");

// ---- 13. sizes, high contrast ----
r = await render(spec(), { width: 260, height: 160 });
ok(r.errors.length === 0 && !r.svgNaN && r.minFont >= 10, "tiny viewport 260x160 renders (scrolls)");
await shot("19_tiny_viewport.png");
r = await render(spec(), { width: 900, height: 480 }, { hc: true });
await shot("20_high_contrast.png");
ok(r.errors.length === 0, "high contrast renders");
r = await render(withObjects(spec({ fc: FC }), { layout: { orientation: "vertical", fillVisual: true }, labels: { showPct: false }, ranges: { band1Pct: 40, band2Pct: 70, band3Pct: 100 }, bar: { radius: 3 } }), { width: 1000, height: 420 });
await shot("21_vertical_filled.png");

// ---- 14. performance ----
const bigN = many(1500); const t0 = Date.now();
r = await render(withObjects(spec(bigN), { layout: { maxRows: 1500 } }), { width: 900, height: 500 });
console.log("  1500 rows rendered in", Date.now() - t0, "ms");
ok(r.n === 1500 && Date.now() - t0 < 6000, "1500 rows render in time");

ok(pageErrors.length === 0, "no page errors, no external requests" + (pageErrors.length ? ": " + pageErrors.slice(0, 3).join(" | ") : ""));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
