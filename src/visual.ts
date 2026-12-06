/*
 *  Bullet Target Chart by Abenathi
 *  Bullet chart: actual bar, target marker, qualitative range bands, comparative marker. Horizontal or vertical.
 *  Plain DOM + SVG (no HTML string injection, no external requests).
 */
"use strict";

import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import { VisualSettings, FontSpec, fontSpec, MIN_FONT } from "./settings";
import { readItems, Item, ReadResult, pctOf, Tip } from "./data";
import { Formatter, Unit } from "./format";

import IVisual = powerbi.extensibility.visual.IVisual;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

const SVG_NS = "http://www.w3.org/2000/svg";
const GAP = 10;

interface Palette {
    text: string; sub: string; grid: string; axisLine: string; hc: boolean; fg: string; bg: string;
}
interface Band { limit: number; color: string; }
interface RowModel {
    item: Item;
    actual: number | null;
    target: number | null;
    pct: number | null;
    comp: number | null;
    bands: Band[];
    barColor: string;
    min: number;
    max: number;
    valueText: string;
    pctText: string;
}
interface Scale { min: number; max: number; ticks: number[]; }
interface Geo {
    vertical: boolean;
    rowH: number;
    colW: number;
    catW: number;
    valW: number;
    perRow: boolean;
    shared: Scale;
}

function svgEl(tag: string, attrs: { [k: string]: string | number }): SVGElement {
    const e = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(k => e.setAttribute(k, String(attrs[k])));
    return e as SVGElement;
}
function div(cls: string, parent?: HTMLElement): HTMLDivElement {
    const d = document.createElement("div");
    d.className = cls;
    if (parent) {
        parent.appendChild(d);
    }
    return d;
}
function span(cls: string, txt: string, parent?: HTMLElement): HTMLSpanElement {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = txt;
    if (parent) {
        parent.appendChild(s);
    }
    return s;
}
function applyFont(el: HTMLElement, f: FontSpec, colour?: string): void {
    el.style.fontFamily = f.family;
    el.style.fontSize = f.size + "px";
    el.style.fontWeight = f.bold ? "700" : "400";
    el.style.fontStyle = f.italic ? "italic" : "normal";
    if (colour) {
        el.style.color = colour;
    }
}
function px(n: number): string { return (Math.round(n * 100) / 100) + "px"; }
function pc(n: number): string { return (Math.round(n * 1000) / 1000) + "%"; }

/** "Nice" axis: ticks every 1, 2, 2.5, 5 x 10^n covering [min, max]. */
export function niceScale(minIn: number, maxIn: number, count: number, autoMin: boolean, autoMax: boolean): Scale {
    let min = minIn;
    let max = maxIn;
    if (!(max > min)) {
        max = min + 1;
    }
    const raw = (max - min) / Math.max(1, count - 1);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / mag;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    if (autoMin) {
        min = Math.floor(min / step + 1e-9) * step;
    }
    if (autoMax) {
        max = Math.ceil(max / step - 1e-9) * step;
    }
    if (!(max > min)) {
        max = min + step;
    }
    const ticks: number[] = [];
    const start = Math.ceil(min / step - 1e-9);
    for (let i = start; i * step <= max + step * 1e-9 && ticks.length < 50; i++) {
        ticks.push(Math.round(i * step / mag * 1e6) / 1e6 * mag);
    }
    return { min, max, ticks };
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private root: HTMLElement;
    private selectionManager: ISelectionManager;
    private formattingSettingsService: FormattingSettingsService;
    private settings: VisualSettings = new VisualSettings();
    private result: ReadResult | null = null;
    private viewport = { width: 400, height: 300 };
    private fmt: Formatter = new Formatter("en-US");
    private measureCtx: CanvasRenderingContext2D | null = null;
    private els: { el: HTMLElement; item: Item }[] = [];
    private selectedKeys = new Set<string>();

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.formattingSettingsService = new FormattingSettingsService();
        this.root = document.createElement("div");
        this.root.className = "bt-root";
        options.element.appendChild(this.root);
        this.root.addEventListener("contextmenu", (e: MouseEvent) => {
            if (this.isBackground(e.target as HTMLElement)) {
                this.selectionManager.showContextMenu({}, { x: e.clientX, y: e.clientY });
                e.preventDefault();
            }
        });
        this.root.addEventListener("click", (e: MouseEvent) => {
            if (this.isBackground(e.target as HTMLElement)) {
                this.selectionManager.clear().then(() => this.syncSelection([]));
            }
        });
        this.selectionManager.registerOnSelectCallback((ids: ISelectionId[]) => this.syncSelection(ids));
    }

    public update(options: VisualUpdateOptions): void {
        const events = this.host.eventService;
        if (events) {
            events.renderingStarted(options);
        }
        try {
            const dv: DataView | undefined = options.dataViews && options.dataViews[0];
            this.viewport = options.viewport || this.viewport;
            this.fmt = new Formatter(this.host.locale || "en-US");
            this.settings = this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dv);
            this.result = readItems(dv, this.host);
            this.render();
            if (events) {
                events.renderingFinished(options);
            }
        } catch (e) {
            if (events) {
                events.renderingFailed(options, String(e));
            }
            this.clear();
            this.message("The visual could not render", String(e));
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.settings);
    }

    /* ---------------- helpers ---------------- */

    private isBackground(t: HTMLElement): boolean {
        return t === this.root || t.classList.contains("bt-scroll") || t.classList.contains("bt-content") || t.classList.contains("bt-grid") || t.classList.contains("bt-notes") || t.classList.contains("bt-body-v");
    }
    private clear(): void {
        while (this.root.firstChild) {
            this.root.removeChild(this.root.firstChild);
        }
        this.els = [];
    }
    private family(): string { return String(this.settings.textSizes.fontFamily.value || ""); }
    private font(size: formattingSettings.NumUpDown | number, f?: { bold: { value: boolean }; italic: { value: boolean } }): FontSpec {
        const spec = fontSpec(this.family(), size);
        if (f) {
            spec.bold = !!f.bold.value;
            spec.italic = !!f.italic.value;
        }
        return spec;
    }
    private sz(slice: { value: number }): number { return Math.max(MIN_FONT, Number(slice.value) || MIN_FONT); }
    private dd(slice: formattingSettings.ItemDropdown): string { const v = slice.value as powerbi.IEnumMember; return v ? String(v.value) : ""; }
    private nv(slice: { value: number }): number { return Number(slice.value) || 0; }

    private palette(): Palette {
        const s = this.settings;
        const cp = this.host.colorPalette as unknown as { isHighContrast?: boolean; foreground?: { value: string }; background?: { value: string } };
        if (cp && cp.isHighContrast && cp.foreground && cp.background) {
            const fg = cp.foreground.value;
            return { text: fg, sub: fg, grid: fg, axisLine: fg, hc: true, fg, bg: cp.background.value };
        }
        return { text: s.category.color.value.value, sub: s.axis.color.value.value, grid: s.axis.gridColor.value.value, axisLine: s.axis.lineColor.value.value, hc: false, fg: "#000", bg: "#fff" };
    }

    private message(title: string, body: string, bullets?: string[]): void {
        const box = div("bt-empty", this.root);
        const size = this.sz(this.settings.textSizes.messageSize);
        applyFont(box, this.font(size), "#3B4650");
        const t = div("bt-empty-title", box);
        t.textContent = title;
        t.style.fontSize = (size + 2) + "px";
        const p = div("bt-empty-body", box);
        p.textContent = body;
        if (bullets && bullets.length) {
            const ul = document.createElement("ul");
            bullets.forEach(b => {
                const li = document.createElement("li");
                li.textContent = b;
                ul.appendChild(li);
            });
            box.appendChild(ul);
        }
    }

    private measure(textValue: string, f: FontSpec): number {
        if (!this.measureCtx) {
            this.measureCtx = document.createElement("canvas").getContext("2d");
        }
        const ctx = this.measureCtx;
        if (!ctx) {
            return textValue.length * f.size * 0.55;
        }
        ctx.font = `${f.italic ? "italic " : ""}${f.bold ? "700" : "400"} ${f.size}px ${f.family}`;
        return ctx.measureText(textValue).width;
    }

    private unitOf(): Unit { return (this.dd(this.settings.numbers.displayUnits) || "auto") as Unit; }
    private decimals(): number { return this.settings.numbers.autoDecimals.value ? -1 : Math.round(this.nv(this.settings.numbers.decimals)); }
    private pctDecimals(): number { return Math.max(0, Math.round(this.nv(this.settings.numbers.pctDecimals))); }

    /* ---------------- model ---------------- */

    private barColor(item: Item, actual: number | null, pct: number | null): string {
        const B = this.settings.bar;
        const single = B.color.value.value;
        if (item.fxColor) {
            return item.fxColor;
        }
        if (this.dd(B.colorMode) === "single" || pct === null || actual === null) {
            return single;
        }
        let eff = pct;
        if (B.lowerIsBetter.value) {
            const t = item.target as number;
            eff = actual <= 0 ? Infinity : t / actual;
        }
        const low = this.nv(B.lowThreshold) / 100;
        const high = this.nv(B.highThreshold) / 100;
        return eff < low ? B.poorColor.value.value : eff < high ? B.warnColor.value.value : B.goodColor.value.value;
    }

    private bandsOf(item: Item): Band[] {
        const R = this.settings.ranges;
        if (!R.show.value) {
            return [];
        }
        const pcts = [this.nv(R.band1Pct), this.nv(R.band2Pct), this.nv(R.band3Pct)];
        const limits: number[] = [];
        for (let i = 0; i < 3; i++) {
            const raw = item.range[i];
            if (raw !== null && raw !== undefined) {
                limits.push(raw);
            } else if (item.target !== null) {
                limits.push(item.target * pcts[i] / 100);
            }
        }
        limits.sort((a, b) => a - b);
        const colors = [R.color1.value.value, R.color2.value.value, R.color3.value.value];
        // the lowest limit gets the first (darkest) colour, so partly bound ranges still read as poor / fair / good
        const offset = 3 - limits.length;
        return limits.map((limit, i) => ({ limit, color: colors[i + offset] }));
    }

    private buildRows(items: Item[], res: ReadResult): { rows: RowModel[]; ref: number } {
        const rows: RowModel[] = items.map(item => {
            const pct = pctOf(item.actual, item.target);
            const bands = this.bandsOf(item);
            const vals: number[] = [];
            [item.actual, item.target, item.comparative].forEach(v => { if (v !== null) { vals.push(v); } });
            bands.forEach(b => vals.push(b.limit));
            return {
                item, actual: item.actual, target: item.target, pct, comp: item.comparative, bands,
                barColor: this.barColor(item, item.actual, pct),
                min: Math.min(0, ...vals), max: Math.max(0, ...vals), valueText: "", pctText: ""
            };
        });
        let ref = 0;
        rows.forEach(r => { ref = Math.max(ref, Math.abs(r.max), Math.abs(r.min)); });
        const L = this.settings.labels;
        const fa = res.fields.actual;
        const ft = (res.fields.target && res.fields.target.format) || (fa && fa.format);
        const unit = this.unitOf();
        const dec = this.decimals();
        const pd = this.pctDecimals();
        rows.forEach(r => {
            if (r.actual === null) {
                return;
            }
            const parts: string[] = [];
            if (L.showValue.value) {
                parts.push(this.fmt.value(r.actual, fa && fa.format, unit, ref, dec));
            }
            if (L.showTarget.value && r.target !== null) {
                parts.push((parts.length ? "/ " : "Target ") + this.fmt.value(r.target, ft, unit, ref, dec));
            }
            r.valueText = parts.join(" ");
            r.pctText = L.showPct.value && r.pct !== null ? this.pctString(r.pct, pd) : "";
        });
        return { rows, ref };
    }

    private pctString(frac: number, decimals: number): string {
        const body = this.fmt.percent(frac, decimals, false);
        return frac < 0 && body.replace(/[^1-9]/g, "") !== "" ? "-" + body : body;
    }

    private sortRows(rows: RowModel[], by: string): void {
        if (by === "none") {
            return;
        }
        const num = (v: number | null, desc: boolean): number => v === null ? (desc ? -Infinity : Infinity) : v;
        const idx = new Map<RowModel, number>();
        rows.forEach((r, i) => idx.set(r, i));
        const cmp = (a: RowModel, b: RowModel): number => {
            switch (by) {
                case "actualDesc": return num(b.actual, true) - num(a.actual, true);
                case "actualAsc": return num(a.actual, false) - num(b.actual, false);
                case "pctDesc": return num(b.pct, true) - num(a.pct, true);
                case "pctAsc": return num(a.pct, false) - num(b.pct, false);
                case "nameAz": return a.item.name.localeCompare(b.item.name, undefined, { numeric: true, sensitivity: "base" });
                case "nameZa": return b.item.name.localeCompare(a.item.name, undefined, { numeric: true, sensitivity: "base" });
                default: return 0;
            }
        };
        rows.sort((a, b) => {
            const c = cmp(a, b);
            return (c !== c || c === 0) ? (idx.get(a) as number) - (idx.get(b) as number) : c;
        });
    }

    private scaleOf(minV: number, maxV: number): Scale {
        const A = this.settings.axis;
        let lo = minV;
        let hi = maxV;
        if (!A.autoMin.value) {
            lo = this.nv(A.min);
        }
        if (!A.autoMax.value) {
            hi = this.nv(A.max);
        }
        return niceScale(lo, hi, Math.round(this.nv(A.tickCount)), !!A.autoMin.value, !!A.autoMax.value);
    }

    /* ---------------- render ---------------- */

    private render(): void {
        this.clear();
        const res = this.result;
        const s = this.settings;
        this.root.style.background = "transparent";
        this.root.style.fontFamily = this.font(MIN_FONT).family;
        this.root.style.padding = px(this.nv(s.layout.padding));
        if (!res || (!res.items.length && !res.diagnostic)) {
            this.message("Bullet Target Chart by Abenathi", "Add fields to see the bullet chart.", [
                "Actual: the value drawn as the bar. Required.",
                "Target: the marker; also gives % of target, default bands and bar colours.",
                "Category: one bullet per value (business unit, region, branch, banker).",
                "Range 1 / 2 / 3: optional band limits. Without them the bands are 50% / 75% / 100% of target.",
                "Comparative / forecast: optional second marker."
            ]);
            return;
        }
        if (res.diagnostic) {
            this.message("Cannot draw the bullet chart", res.diagnostic);
            return;
        }
        const pal = this.palette();
        const notes = res.notes.slice();
        if (!res.bound.has("target")) {
            notes.push("Add a Target to draw the target marker, the default range bands, % of target and threshold colours.");
        }
        let items = res.items.slice();
        const maxRows = Math.max(1, Math.round(this.nv(s.layout.maxRows)));
        const built = this.buildRows(items, res);
        let rows = built.rows;
        this.sortRows(rows, this.dd(s.layout.sortBy));
        if (rows.length > maxRows) {
            notes.push(`Showing the first ${maxRows} of ${rows.length} rows. Raise "Maximum rows" in Layout or filter the data.`);
            rows = rows.slice(0, maxRows);
            items = rows.map(r => r.item);
        }
        const vertical = this.dd(s.layout.orientation) === "vertical";
        const perRow = this.dd(s.layout.scaleMode) === "perRow";
        let gMin = 0;
        let gMax = 0;
        rows.forEach(r => { gMin = Math.min(gMin, r.min); gMax = Math.max(gMax, r.max); });
        if (gMax <= 0 && gMin >= 0) {
            gMax = 1;
        }
        const shared = this.scaleOf(gMin, gMax);
        const showAxis = !!s.axis.show.value && !perRow;
        if (perRow && s.axis.show.value) {
            notes.push("Each row is scaled to its own maximum, so the axis is hidden.");
        }
        const showNotes = s.notes.show.value && notes.length > 0;

        // text styles
        const catF = this.font(s.textSizes.categorySize, s.category.font);
        const labF = this.font(s.textSizes.labelSize, s.labels.font);
        const axF = this.font(s.textSizes.axisSize, s.axis.font);
        const lgF = this.font(s.textSizes.legendSize, s.legend.font);

        // legend (top)
        const legendTop = s.legend.show.value && this.dd(s.legend.position) === "top";
        const legendBottom = s.legend.show.value && !legendTop;
        if (legendTop) {
            this.legend(res, pal, lgF);
        }

        // measured chrome
        const fa = res.fields.actual;
        const tickText = (v: number): string => this.fmt.value(v, fa && fa.format, this.unitOf(), built.ref, this.decimals());
        let tickHalf = 0;
        let tickMaxW = 0;
        if (showAxis) {
            shared.ticks.forEach(t => {
                const w = this.measure(tickText(t), axF);
                tickMaxW = Math.max(tickMaxW, w);
            });
            tickHalf = Math.ceil(tickMaxW / 2) + 2;
        }
        const showCat = !!s.category.show.value && res.hasCategory;
        let catW = 0;
        if (showCat && !vertical) {
            if (this.dd(s.category.widthMode) === "fixed") {
                catW = this.nv(s.category.width);
            } else {
                let w = 0;
                rows.forEach(r => { w = Math.max(w, this.measure(r.item.name, catF)); });
                catW = Math.min(this.nv(s.category.maxAutoWidth), Math.ceil(w) + 8, Math.max(40, this.viewport.width * 0.45));
            }
        }
        const labelsOn = !!s.labels.show.value && (s.labels.showValue.value || s.labels.showPct.value || s.labels.showTarget.value);
        const labelAtBar = labelsOn && !vertical && this.dd(s.labels.position) === "bar";
        const sep = String(s.labels.separator.value === undefined ? "" : s.labels.separator.value);
        let valW = 0;
        if (labelsOn && !vertical && !labelAtBar) {
            rows.forEach(r => {
                const full = r.valueText + (r.valueText && r.pctText ? sep : "") + r.pctText;
                valW = Math.max(valW, this.measure(full, labF));
            });
            valW = Math.ceil(valW) + 4;
        }

        const body = div(vertical ? "bt-body-v" : "bt-body-h", this.root);
        if (!vertical) {
            body.style.flex = "1 1 auto";
            body.style.minHeight = "0";
            body.style.display = "flex";
            body.style.flexDirection = "column";
        }
        const scroll = div("bt-scroll " + (vertical ? "bt-v" : "bt-h"), body);
        let axisEl: HTMLElement | null = null;
        if (showAxis && !vertical) {
            axisEl = div("bt-axis-h", body);
        }
        if (showAxis && vertical) {
            axisEl = div("bt-axis-v", body);
            body.insertBefore(axisEl, scroll);
        }
        let notesEl: HTMLElement | null = null;
        if (showNotes) {
            notesEl = div("bt-notes", this.root);
        }
        if (legendBottom) {
            this.legend(res, pal, lgF);
        }

        const geo: Geo = { vertical, rowH: 0, colW: 0, catW: Math.max(catW, 0), valW, perRow, shared };

        if (!vertical) {
            this.renderHorizontal(rows, res, geo, pal, { catF, labF, axF, sep, showCat, labelsOn, labelAtBar, showAxis, tickHalf, tickText }, scroll, axisEl);
        } else {
            this.renderVertical(rows, res, geo, pal, { catF, labF, axF, sep, showCat, labelsOn, showAxis, tickMaxW, tickText }, scroll, axisEl);
        }

        if (notesEl) {
            const nf = this.font(this.sz(s.textSizes.messageSize));
            notes.forEach(n => {
                const d = div("bt-note", notesEl as HTMLElement);
                d.textContent = n;
                applyFont(d, nf, s.notes.color.value.value);
            });
        }
        this.syncSelection(this.selectionManager.getSelectionIds() as ISelectionId[]);
    }

    private posOf(v: number, lo: number, hi: number): number {
        const span = hi - lo || 1;
        return Math.max(0, Math.min(100, (v - lo) / span * 100));
    }
    private rowScale(r: RowModel, geo: Geo): { lo: number; hi: number } {
        if (!geo.perRow) {
            return { lo: geo.shared.min, hi: geo.shared.max };
        }
        return { lo: Math.min(0, r.min), hi: r.max > 0 ? r.max : 1 };
    }

    /** Draws bands, actual bar, markers and (optionally) the label at the bar end into `plot`. */
    private drawPlot(plot: HTMLElement, r: RowModel, geo: Geo, pal: Palette, acrossPx: number, labelAtBar: boolean, labF: FontSpec): void {
        const s = this.settings;
        const v = geo.vertical;
        const { lo, hi } = this.rowScale(r, geo);
        const p = (x: number): number => this.posOf(x, lo, hi);
        const bandT = Math.max(20, Math.min(100, this.nv(s.layout.bandThickness)));
        const barT = bandT * Math.max(10, Math.min(100, this.nv(s.layout.barThickness))) / 100;
        const place = (el: HTMLElement, a0: number, aLen: number, thick: number): void => {
            const c0 = (100 - thick) / 2;
            if (v) {
                el.style.bottom = pc(a0); el.style.height = pc(aLen); el.style.left = pc(c0); el.style.width = pc(thick);
            } else {
                el.style.left = pc(a0); el.style.width = pc(aLen); el.style.top = pc(c0); el.style.height = pc(thick);
            }
        };
        // bands: largest first so the smaller ones sit on top
        const bands = r.bands.slice().sort((a, b) => b.limit - a.limit);
        const zero = p(0);
        bands.forEach(b => {
            const e = div("bt-abs bt-band", plot);
            const end = p(b.limit);
            place(e, Math.min(zero, end), Math.abs(end - zero), bandT);
            e.style.background = pal.hc ? pal.fg : b.color;
            if (pal.hc) {
                e.style.opacity = String(0.12 + 0.12 * (bands.length - bands.indexOf(b)));
            }
        });
        // actual bar
        if (r.actual !== null) {
            const e = div("bt-abs bt-bar", plot);
            const end = p(r.actual);
            place(e, Math.min(zero, end), Math.abs(end - zero), barT);
            e.style.background = pal.hc ? pal.fg : r.barColor;
            const rad = this.nv(s.bar.radius);
            if (rad > 0) {
                e.style.borderRadius = px(rad);
            }
        }
        // target marker
        const T = s.target;
        if (T.show.value && r.target !== null) {
            const th = Math.max(20, Math.min(100, this.nv(T.height)));
            const col = pal.hc ? pal.fg : T.color.value.value;
            const style = this.dd(T.style);
            const w = Math.max(1, this.nv(T.width));
            const e = div("bt-abs bt-target", plot);
            const at = p(r.target);
            if (style === "line") {
                if (v) {
                    e.style.bottom = pc(at); e.style.marginBottom = px(-w / 2); e.style.height = px(w); e.style.left = pc((100 - th) / 2); e.style.width = pc(th);
                } else {
                    e.style.left = pc(at); e.style.marginLeft = px(-w / 2); e.style.width = px(w); e.style.top = pc((100 - th) / 2); e.style.height = pc(th);
                }
                e.style.background = col;
            } else {
                const size = Math.max(6, acrossPx * th / 100 * 0.8);
                this.shape(e, style, size, col, v, at);
            }
        }
        // comparative marker
        const C = s.comparative;
        if (C.show.value && r.comp !== null) {
            const e = div("bt-abs bt-comp", plot);
            const size = Math.max(4, this.nv(C.size));
            const style = this.dd(C.style);
            const col = pal.hc ? pal.fg : C.color.value.value;
            if (style === "line") {
                const th = Math.max(20, bandT * 0.6);
                const w = Math.max(2, Math.round(size / 4));
                const at = p(r.comp);
                if (v) {
                    e.style.bottom = pc(at); e.style.marginBottom = px(-w / 2); e.style.height = px(w); e.style.left = pc((100 - th) / 2); e.style.width = pc(th);
                } else {
                    e.style.left = pc(at); e.style.marginLeft = px(-w / 2); e.style.width = px(w); e.style.top = pc((100 - th) / 2); e.style.height = pc(th);
                }
                e.style.background = col;
            } else {
                this.shape(e, style, size, col, v, p(r.comp));
            }
        }
        if (labelAtBar && r.actual !== null && (r.valueText || r.pctText)) {
            const e = div("bt-barlabel", plot);
            applyFont(e, labF, s.labels.color.value.value);
            this.fillLabel(e, r, false, pal);
            const end = p(r.actual);
            if (end > 72) {
                e.style.right = pc(100 - end);
            } else {
                e.style.left = pc(end);
                e.style.marginLeft = "4px";
            }
        }
    }

    private shape(host: HTMLElement, style: string, size: number, col: string, vertical: boolean, at: number): void {
        host.style.width = px(size);
        host.style.height = px(size);
        host.style.marginLeft = px(-size / 2);
        host.style.marginTop = px(-size / 2);
        if (vertical) {
            host.style.bottom = pc(at);
            host.style.marginBottom = px(-size / 2);
            host.style.marginTop = "0";
            host.style.left = "50%";
        } else {
            host.style.left = pc(at);
            host.style.top = "50%";
        }
        const svg = svgEl("svg", { width: size, height: size, viewBox: "0 0 10 10", "aria-hidden": "true" });
        svg.style.display = "block";
        if (style === "diamond") {
            svg.appendChild(svgEl("path", { d: "M5 0.3 L9.7 5 L5 9.7 L0.3 5 Z", fill: col }));
        } else if (style === "triangle") {
            svg.appendChild(svgEl("path", { d: vertical ? "M0.5 5 L9.5 0.8 L9.5 9.2 Z" : "M5 9.5 L9.5 1 L0.5 1 Z", fill: col }));
        } else {
            svg.appendChild(svgEl("circle", { cx: 5, cy: 5, r: 4.5, fill: col }));
        }
        host.appendChild(svg);
    }

    private fillLabel(el: HTMLElement, r: RowModel, stacked: boolean, pal: Palette): void {
        const L = this.settings.labels;
        const sep = String(L.separator.value === undefined ? "" : L.separator.value);
        const pctColor = L.colorByStatus.value && !pal.hc ? r.barColor : undefined;
        if (stacked) {
            if (r.valueText) {
                span("bt-lv", r.valueText, el);
            }
            if (r.pctText) {
                const d = span("bt-lp", r.pctText, el);
                if (pctColor) {
                    d.style.color = pctColor;
                }
            }
            return;
        }
        if (r.valueText) {
            span("bt-lv", r.valueText, el);
        }
        if (r.valueText && r.pctText) {
            span("bt-ls", sep, el);
        }
        if (r.pctText) {
            const d = span("bt-lp", r.pctText, el);
            if (pctColor) {
                d.style.color = pctColor;
            }
        }
    }

    /* ---------------- horizontal ---------------- */

    private renderHorizontal(rows: RowModel[], res: ReadResult, geo: Geo, pal: Palette,
        o: { catF: FontSpec; labF: FontSpec; axF: FontSpec; sep: string; showCat: boolean; labelsOn: boolean; labelAtBar: boolean; showAxis: boolean; tickHalf: number; tickText: (v: number) => string },
        scroll: HTMLElement, axisEl: HTMLElement | null): void {
        const s = this.settings;
        const axisH = o.showAxis ? Math.ceil(o.axF.size * 1.25) + 8 : 0;
        const leftCol = o.showCat ? Math.max(geo.catW, o.showAxis ? o.tickHalf : 0) : (o.showAxis ? o.tickHalf : 0);
        const gapL = o.showCat ? GAP : 0;
        const rightCol = Math.max(geo.valW, o.showAxis ? o.tickHalf : 0);
        const gapR = geo.valW > 0 ? GAP : 0;
        const rightFixed = rightCol + (geo.valW > 0 ? gapR : 0);
        const avail = scroll.clientHeight || Math.max(40, this.viewport.height - axisH);
        let rowH = Math.max(18, Math.round(this.nv(s.layout.rowHeight)));
        if (s.layout.fillVisual.value && rows.length) {
            rowH = Math.max(rowH, Math.floor(avail / rows.length));
        }
        geo.rowH = rowH;
        const content = div("bt-content", scroll);
        const label = o.labF;

        const rowEls: HTMLElement[] = [];
        const showGrid = o.showAxis && s.axis.showGrid.value;
        let gridEl: HTMLElement | null = null;
        if (showGrid) {
            gridEl = div("bt-grid bt-grid-h", content);
            gridEl.style.left = px(leftCol + gapL);
            gridEl.style.right = px(rightFixed);
            gridEl.style.top = "0";
            gridEl.style.bottom = "0";
            geo.shared.ticks.forEach(t => {
                const l = div("bt-gridline", gridEl as HTMLElement);
                l.style.left = pc(this.posOf(t, geo.shared.min, geo.shared.max));
                l.style.background = pal.grid;
            });
        }
        rows.forEach(r => {
            const el = div("bt-row", content);
            el.style.height = px(rowH);
            el.style.position = "relative";
            const cat = div("bt-cat", el);
            cat.style.width = px(leftCol);
            cat.style.marginRight = px(gapL);
            if (o.showCat) {
                cat.textContent = r.item.name;
                applyFont(cat, o.catF, pal.hc ? pal.text : s.category.color.value.value);
                cat.style.textAlign = this.dd(s.category.align);
                cat.title = "";
            }
            const plot = div("bt-plot", el);
            this.drawPlot(plot, r, geo, pal, rowH, o.labelAtBar, label);
            const val = div("bt-val", el);
            val.style.width = px(rightCol);
            val.style.marginLeft = px(gapR);
            if (geo.valW > 0 && r.actual !== null) {
                applyFont(val, label, pal.hc ? pal.text : s.labels.color.value.value);
                val.style.textAlign = this.dd(s.labels.align);
                this.fillLabel(val, r, false, pal);
            }
            this.wireItem(el, r, res, pal, `${r.item.name}: ${r.valueText} ${r.pctText}`.trim());
            rowEls.push(el);
        });
        if (axisEl) {
            const sbw = scroll.offsetWidth - scroll.clientWidth;
            axisEl.style.height = px(axisH);
            axisEl.style.paddingRight = px(sbw);
            axisEl.style.paddingLeft = "0";
            const inner = div("bt-axis-inner", axisEl);
            inner.style.position = "relative";
            inner.style.height = "100%";
            const line = div("bt-axisline", inner);
            line.style.left = px(leftCol + gapL);
            line.style.right = px(rightFixed);
            line.style.top = "0";
            line.style.height = "1px";
            line.style.background = pal.axisLine;
            const track = div("bt-axis-track", inner);
            track.style.position = "absolute";
            track.style.left = px(leftCol + gapL);
            track.style.right = px(rightFixed);
            track.style.top = "0";
            track.style.bottom = "0";
            geo.shared.ticks.forEach(t => {
                const e = div("bt-tick", track);
                e.textContent = o.tickText(t);
                applyFont(e, o.axF, pal.hc ? pal.text : s.axis.color.value.value);
                e.style.left = pc(this.posOf(t, geo.shared.min, geo.shared.max));
                e.style.top = "4px";
                const m = div("bt-tickmark", track);
                m.style.position = "absolute";
                m.style.left = pc(this.posOf(t, geo.shared.min, geo.shared.max));
                m.style.top = "0";
                m.style.width = "1px";
                m.style.height = "3px";
                m.style.background = pal.axisLine;
            });
        }
        content.style.width = "100%";
        // few rows: keep the axis right under the last row instead of at the bottom of the visual
        if (content.offsetHeight < scroll.clientHeight) {
            scroll.style.flex = "0 0 auto";
            scroll.style.height = px(content.offsetHeight);
        }
    }

    /* ---------------- vertical ---------------- */

    private renderVertical(rows: RowModel[], res: ReadResult, geo: Geo, pal: Palette,
        o: { catF: FontSpec; labF: FontSpec; axF: FontSpec; sep: string; showCat: boolean; labelsOn: boolean; showAxis: boolean; tickMaxW: number; tickText: (v: number) => string },
        scroll: HTMLElement, axisEl: HTMLElement | null): void {
        const s = this.settings;
        const lines = (s.labels.showValue.value || s.labels.showTarget.value ? 1 : 0) + (s.labels.showPct.value ? 1 : 0);
        const valH = o.labelsOn ? Math.ceil(lines * o.labF.size * 1.25) + 6 : 4;
        const catH = o.showCat ? Math.ceil(2 * o.catF.size * 1.25) + 6 : 4;
        const axisW = o.showAxis ? Math.ceil(o.tickMaxW) + 10 : 0;
        const availW = scroll.clientWidth || Math.max(40, this.viewport.width - axisW);
        let colW = Math.max(30, Math.round(this.nv(s.layout.columnWidth)));
        if (s.layout.fillVisual.value && rows.length) {
            colW = Math.max(colW, Math.floor(availW / rows.length));
        }
        geo.colW = colW;
        const content = div("bt-content", scroll);
        content.style.display = "flex";
        content.style.flexDirection = "row";
        content.style.height = "100%";
        content.style.width = px(Math.max(colW * rows.length, 1));
        content.style.minWidth = "100%";
        if (o.showAxis && s.axis.showGrid.value) {
            const grid = div("bt-grid bt-grid-v", content);
            grid.style.left = "0";
            grid.style.right = "0";
            grid.style.top = px(valH);
            grid.style.bottom = px(catH);
            geo.shared.ticks.forEach(t => {
                const l = div("bt-gridline", grid);
                l.style.bottom = pc(this.posOf(t, geo.shared.min, geo.shared.max));
                l.style.background = pal.grid;
            });
        }
        rows.forEach(r => {
            const el = div("bt-col", content);
            el.style.width = px(colW);
            const val = div("bt-colval", el);
            val.style.height = px(valH);
            if (o.labelsOn && r.actual !== null) {
                applyFont(val, o.labF, pal.hc ? pal.text : s.labels.color.value.value);
                this.fillLabel(val, r, true, pal);
            }
            const plot = div("bt-plot", el);
            plot.style.flex = "1 1 0";
            plot.style.height = "auto";
            this.drawPlot(plot, r, geo, pal, colW, false, o.labF);
            const cat = div("bt-colcat", el);
            cat.style.height = px(catH);
            if (o.showCat) {
                cat.textContent = r.item.name;
                applyFont(cat, o.catF, pal.hc ? pal.text : s.category.color.value.value);
            }
            this.wireItem(el, r, res, pal, `${r.item.name}: ${r.valueText} ${r.pctText}`.trim());
        });
        if (axisEl) {
            const sbh = scroll.offsetHeight - scroll.clientHeight;
            axisEl.style.width = px(axisW);
            axisEl.style.paddingTop = px(valH);
            axisEl.style.paddingBottom = px(catH + sbh);
            const track = div("bt-axis-track", axisEl);
            track.style.position = "relative";
            track.style.height = "100%";
            const line = div("bt-axisline", track);
            line.style.right = "0";
            line.style.top = "0";
            line.style.bottom = "0";
            line.style.width = "1px";
            line.style.background = pal.axisLine;
            geo.shared.ticks.forEach(t => {
                const at = this.posOf(t, geo.shared.min, geo.shared.max);
                const e = div("bt-tick", track);
                e.textContent = o.tickText(t);
                applyFont(e, o.axF, pal.hc ? pal.text : s.axis.color.value.value);
                e.style.bottom = pc(at);
                e.style.right = "6px";
                const m = div("bt-tickmark", track);
                m.style.position = "absolute";
                m.style.bottom = pc(at);
                m.style.right = "0";
                m.style.height = "1px";
                m.style.width = "3px";
                m.style.background = pal.axisLine;
            });
        }
    }

    /* ---------------- legend ---------------- */

    private legend(res: ReadResult, pal: Palette, f: FontSpec): void {
        const s = this.settings;
        const lg = div("bt-legend", this.root);
        lg.style.padding = "2px 6px 4px";
        const colour = pal.hc ? pal.text : s.legend.color.value.value;
        applyFont(lg, f, colour);
        const item = (cls: string, txt: string): HTMLElement => {
            const it = div("bt-legend-item", lg);
            const sw = div(cls, it);
            sw.style.display = "inline-block";
            span("bt-legend-text", txt, it);
            return sw;
        };
        const B = s.bar;
        const bar = item("bt-sw bt-sw-bar", String(s.legend.actualText.value || "Actual"));
        bar.style.width = "18px";
        bar.style.height = "8px";
        if (this.dd(B.colorMode) === "thresholds" && !pal.hc && res.bound.has("target")) {
            bar.style.background = `linear-gradient(90deg, ${B.poorColor.value.value} 0 33%, ${B.warnColor.value.value} 33% 66%, ${B.goodColor.value.value} 66% 100%)`;
        } else {
            bar.style.background = pal.hc ? pal.fg : B.color.value.value;
        }
        if (res.bound.has("target") && s.target.show.value) {
            const t = item("bt-sw bt-sw-target", String(s.legend.targetText.value || "Target"));
            t.style.width = "3px";
            t.style.height = "14px";
            t.style.background = pal.hc ? pal.fg : s.target.color.value.value;
        }
        if (res.bound.has("comparative") && s.comparative.show.value) {
            const c = item("bt-sw bt-sw-comp", String(s.comparative.label.value || "Forecast"));
            c.style.width = "10px";
            c.style.height = "10px";
            c.style.background = pal.hc ? pal.fg : s.comparative.color.value.value;
            const st = this.dd(s.comparative.style);
            c.style.borderRadius = st === "circle" ? "50%" : "0";
            if (st === "diamond") {
                c.style.transform = "rotate(45deg) scale(0.8)";
            }
            if (st === "triangle") {
                c.style.background = "transparent";
                c.style.width = "0";
                c.style.height = "0";
                c.style.borderLeft = "5px solid transparent";
                c.style.borderRight = "5px solid transparent";
                c.style.borderBottom = "9px solid " + (pal.hc ? pal.fg : s.comparative.color.value.value);
            }
        }
        if (s.ranges.show.value && !pal.hc) {
            const r = item("bt-sw bt-sw-range", String(s.legend.rangeText.value || "Performance ranges"));
            r.style.width = "30px";
            r.style.height = "10px";
            r.style.background = `linear-gradient(90deg, ${s.ranges.color1.value.value} 0 33%, ${s.ranges.color2.value.value} 33% 66%, ${s.ranges.color3.value.value} 66% 100%)`;
        }
    }

    /* ---------------- selection, tooltips ---------------- */

    private wireItem(el: HTMLElement, r: RowModel, res: ReadResult, pal: Palette, aria: string): void {
        const item = r.item;
        this.els.push({ el, item });
        const selectable = item.ids.length > 0;
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", aria);
        el.setAttribute("aria-pressed", "false");
        if (selectable) {
            el.classList.add("bt-selectable");
            el.tabIndex = 0;
            el.addEventListener("click", (e: MouseEvent) => {
                e.stopPropagation();
                this.selectItem(item, e.ctrlKey || e.metaKey || e.shiftKey);
            });
            el.addEventListener("keydown", (e: KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    this.selectItem(item, e.ctrlKey || e.metaKey || e.shiftKey);
                }
            });
        }
        el.addEventListener("contextmenu", (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            this.selectionManager.showContextMenu(item.ids[0] || {}, { x: e.clientX, y: e.clientY });
        });
        const tipService = this.host.tooltipService;
        el.addEventListener("mousemove", (e: MouseEvent) => {
            if (!tipService || !tipService.enabled()) {
                return;
            }
            tipService.show({
                coordinates: [e.clientX, e.clientY], isTouchEvent: false,
                dataItems: this.tipItems(r, res), identities: item.ids.length ? [item.ids[0]] : []
            });
        });
        el.addEventListener("mouseleave", () => {
            if (tipService) {
                tipService.hide({ immediately: false, isTouchEvent: false });
            }
        });
        void pal;
    }

    private selectItem(item: Item, multi: boolean): void {
        this.selectionManager.select(item.ids, multi).then((ids: ISelectionId[]) => this.syncSelection(ids));
    }

    private syncSelection(ids: ISelectionId[]): void {
        this.selectedKeys = new Set<string>((ids || []).map(i => i.getKey()));
        const any = this.selectedKeys.size > 0;
        const dim = Math.max(10, Math.min(100, this.nv(this.settings.layout.dimOpacity))) / 100;
        this.els.forEach(ce => {
            const sel = any && ce.item.ids.some(i => this.selectedKeys.has(i.getKey()));
            ce.el.style.opacity = any && !sel ? String(dim) : "1";
            ce.el.setAttribute("aria-pressed", sel ? "true" : "false");
        });
    }

    private tipItems(r: RowModel, res: ReadResult): VisualTooltipDataItem[] {
        const out: VisualTooltipDataItem[] = [];
        const f = res.fields;
        const aFmt = f.actual && f.actual.format;
        const tFmt = (f.target && f.target.format) || aFmt;
        const add = (name: string, value: string, color?: string): void => {
            out.push({ displayName: name, value, color });
        };
        const it = r.item;
        if (res.hasCategory) {
            add(f.category ? f.category.name : "Category", it.name);
        }
        add(f.actual ? f.actual.name : "Actual", it.actual === null ? "(Blank)" : this.fmt.full(it.actual, aFmt), r.barColor);
        if (res.bound.has("target")) {
            add(f.target ? f.target.name : "Target", it.target === null ? "(Blank)" : this.fmt.full(it.target, tFmt));
            if (r.pct !== null) {
                add("% of target", this.pctString(r.pct, Math.max(1, this.pctDecimals())));
            }
            if (it.actual !== null && it.target !== null) {
                add("Variance", this.fmt.signed(it.actual - it.target, aFmt, "none", Math.abs(it.target), -1, true));
            }
        }
        if (res.bound.has("comparative")) {
            add(f.comparative ? f.comparative.name : String(this.settings.comparative.label.value || "Forecast"), it.comparative === null ? "(Blank)" : this.fmt.full(it.comparative, aFmt));
        }
        [0, 1, 2].forEach(i => {
            const fi = f.range[i];
            if (fi) {
                add(fi.name, it.range[i] === null ? "(Blank)" : this.fmt.full(it.range[i], fi.format || aFmt));
            }
        });
        it.tips.forEach((t: Tip) => add(t.name, this.fmt.cell(t.value, t.format)));
        return out;
    }
}
