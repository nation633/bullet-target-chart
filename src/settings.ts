/*
 *  Bullet Target Chart by Abenathi - format pane model (formatting model API).
 *  Every text size lives in the "Text sizes" card (minimum 10, clamped again in code).
 *  Element cards hold show/hide, colours, bold/italic and layout options. The font family is set once in "Text sizes".
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { dataViewWildcard } from "powerbi-visuals-utils-dataviewutils";

import SimpleCard = formattingSettings.SimpleCard;
import Slice = formattingSettings.Slice;

export const MIN_FONT = 10;
export const DEFAULT_FONT = "Calibri";
export const DEFAULT_FONT_CSS = "Calibri, 'Segoe UI', Arial, sans-serif";

function range(min: number, max: number): powerbi.visuals.NumUpDownFormat {
    return { minValue: { type: powerbi.visuals.ValidatorType.Min, value: min }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: max } };
}
function num(name: string, displayName: string, value: number, min: number, max: number, description?: string): formattingSettings.NumUpDown {
    return new formattingSettings.NumUpDown({ name, displayName, value, description, options: range(min, max) });
}
function toggle(name: string, displayName: string, value: boolean, description?: string): formattingSettings.ToggleSwitch {
    return new formattingSettings.ToggleSwitch({ name, displayName, value, description });
}
function color(name: string, displayName: string, value: string, description?: string): formattingSettings.ColorPicker {
    return new formattingSettings.ColorPicker({ name, displayName, value: { value }, description });
}
function fxColor(name: string, displayName: string, value: string, description: string): formattingSettings.ColorPicker {
    return new formattingSettings.ColorPicker({
        name, displayName, description, value: { value },
        selector: dataViewWildcard.createDataViewWildcardSelector(dataViewWildcard.DataViewWildcardMatchingOption.InstancesAndTotals),
        instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
    });
}
function text(name: string, displayName: string, value: string, placeholder = "", description?: string): formattingSettings.TextInput {
    return new formattingSettings.TextInput({ name, displayName, value, placeholder, description });
}
function dropdown(name: string, displayName: string, items: powerbi.IEnumMember[], index = 0, description?: string): formattingSettings.ItemDropdown {
    return new formattingSettings.ItemDropdown({ name, displayName, items, value: items[index], description });
}
function items(pairs: [string, string][]): powerbi.IEnumMember[] {
    return pairs.map(p => ({ value: p[0], displayName: p[1] }));
}

export const UNIT_ITEMS = items([["auto", "Auto"], ["none", "None"], ["K", "Thousands (K)"], ["M", "Millions (M)"], ["B", "Billions (bn)"], ["T", "Trillions (tn)"]]);
export const ALIGN_ITEMS = items([["left", "Left"], ["center", "Center"], ["right", "Right"]]);
const ORIENT_ITEMS = items([["horizontal", "Horizontal (bars run left to right)"], ["vertical", "Vertical (bars run bottom to top)"]]);
const SORT_ITEMS = items([["none", "None (data order)"], ["actualDesc", "Actual, high to low"], ["actualAsc", "Actual, low to high"], ["pctDesc", "% of target, high to low"], ["pctAsc", "% of target, low to high"], ["nameAz", "Name A to Z"], ["nameZa", "Name Z to A"]]);
const SCALE_ITEMS = items([["shared", "Shared scale (all rows use the same axis)"], ["perRow", "Each row scaled to its own maximum"]]);
const COLOR_MODE_ITEMS = items([["thresholds", "By % of target (thresholds)"], ["single", "Single colour"]]);
const LABEL_POS_ITEMS = items([["end", "Beside the bar area"], ["bar", "At the end of the actual bar"]]);
const MARKER_ITEMS = items([["line", "Line"], ["diamond", "Diamond"], ["triangle", "Triangle"], ["circle", "Circle"]]);
const COMP_ITEMS = items([["diamond", "Diamond"], ["triangle", "Triangle"], ["circle", "Circle"], ["line", "Short line"]]);
const LEGEND_POS_ITEMS = items([["top", "Top"], ["bottom", "Bottom"]]);

/** Bold / italic pair (the family is global). */
export interface FontStyle { bold: formattingSettings.ToggleSwitch; italic: formattingSettings.ToggleSwitch; slices: Slice[]; }
function fontStyle(prefix: string, bold = false): FontStyle {
    const b = toggle(prefix + "Bold", "Bold", bold);
    const i = toggle(prefix + "Italic", "Italic", false);
    return { bold: b, italic: i, slices: [b, i] };
}

/* ---------------- Text sizes ---------------- */
class TextSizesCard extends SimpleCard {
    fontFamily = new formattingSettings.FontPicker({ name: "fontFamily", displayName: "Font family (all text)", value: DEFAULT_FONT });
    categorySize = num("categorySize", "Category labels", 12, MIN_FONT, 40, "Minimum 10.");
    labelSize = num("labelSize", "Data labels", 12, MIN_FONT, 40, "Minimum 10.");
    axisSize = num("axisSize", "Axis", 10, MIN_FONT, 40, "Minimum 10.");
    legendSize = num("legendSize", "Legend", 10, MIN_FONT, 40, "Minimum 10.");
    messageSize = num("messageSize", "Notes and messages", 12, MIN_FONT, 40, "Minimum 10.");
    name = "textSizes";
    displayName = "Text sizes";
    slices: Slice[] = [this.fontFamily, this.categorySize, this.labelSize, this.axisSize, this.legendSize, this.messageSize];
}

/* ---------------- Layout ---------------- */
class LayoutCard extends SimpleCard {
    orientation = dropdown("orientation", "Orientation", ORIENT_ITEMS, 0);
    sortBy = dropdown("sortBy", "Sort by", SORT_ITEMS, 0);
    scaleMode = dropdown("scaleMode", "Scale", SCALE_ITEMS, 0, "Shared keeps bars comparable between rows. Use per-row scaling when rows hold different units; the axis is then hidden.");
    rowHeight = num("rowHeight", "Row height", 36, 18, 200, "Horizontal orientation. The visual scrolls when the rows do not fit.");
    columnWidth = num("columnWidth", "Column width", 80, 30, 400, "Vertical orientation. The visual scrolls sideways when the columns do not fit.");
    fillVisual = toggle("fillVisual", "Stretch rows to fill the visual", false, "When there are only a few rows, make them taller (or columns wider) so they fill the visual.");
    bandThickness = num("bandThickness", "Range band thickness %", 70, 20, 100, "Share of the row taken by the qualitative bands.");
    barThickness = num("barThickness", "Actual bar thickness %", 36, 10, 100, "Share of the band taken by the actual bar.");
    maxRows = num("maxRows", "Maximum rows", 500, 1, 5000, "Extra rows are hidden and a note says how many.");
    dimOpacity = num("dimOpacity", "Opacity of unselected rows %", 40, 10, 100);
    padding = num("padding", "Padding around the chart", 6, 0, 60);
    name = "layout";
    displayName = "Layout";
    slices: Slice[] = [this.orientation, this.sortBy, this.scaleMode, this.rowHeight, this.columnWidth, this.fillVisual, this.bandThickness, this.barThickness, this.maxRows, this.dimOpacity, this.padding];
}

/* ---------------- Category labels ---------------- */
class CategoryCard extends SimpleCard {
    show = toggle("show", "Show category labels", true);
    topLevelSlice = this.show;
    widthMode = dropdown("widthMode", "Label width (horizontal)", items([["auto", "Auto (fits the longest label)"], ["fixed", "Fixed width"]]), 0);
    width = num("width", "Fixed label width", 140, 40, 600);
    maxAutoWidth = num("maxAutoWidth", "Longest automatic width", 220, 40, 600, "Longer labels are cut with an ellipsis.");
    align = dropdown("align", "Alignment (horizontal)", ALIGN_ITEMS, 2);
    font = fontStyle("category");
    color = color("color", "Colour", "#252423");
    name = "category";
    displayName = "Category labels";
    slices: Slice[] = [this.widthMode, this.width, this.maxAutoWidth, this.align, ...this.font.slices, this.color];
}

/* ---------------- Data labels ---------------- */
class LabelsCard extends SimpleCard {
    show = toggle("show", "Show data labels", true);
    topLevelSlice = this.show;
    showValue = toggle("showValue", "Show actual value", true);
    showPct = toggle("showPct", "Show % of target", true);
    showTarget = toggle("showTarget", "Show target value", false, "Adds ' / target' after the actual value.");
    separator = text("separator", "Separator", "  |  ", "  |  ", "Placed between the value and the % of target (horizontal). Vertical columns stack them.");
    position = dropdown("position", "Position (horizontal)", LABEL_POS_ITEMS, 0);
    align = dropdown("align", "Alignment (beside the bars)", ALIGN_ITEMS, 0);
    colorByStatus = toggle("colorByStatus", "Colour % by status", true, "Colours the % of target with the bar colour.");
    font = fontStyle("label", true);
    color = color("color", "Colour", "#252423");
    name = "labels";
    displayName = "Data labels";
    slices: Slice[] = [this.showValue, this.showPct, this.showTarget, this.separator, this.position, this.align, this.colorByStatus, ...this.font.slices, this.color];
}

/* ---------------- Number format ---------------- */
class NumbersCard extends SimpleCard {
    displayUnits = dropdown("displayUnits", "Display units", UNIT_ITEMS, 0, "Applies to values and the axis. The measure's own format string (currency, thousands separators) is kept.");
    autoDecimals = toggle("autoDecimals", "Automatic decimals", true, "Turn off to set the decimals below.");
    decimals = num("decimals", "Decimals", 1, 0, 8);
    pctDecimals = num("pctDecimals", "% of target decimals", 0, 0, 6);
    name = "numbers";
    displayName = "Number format";
    slices: Slice[] = [this.displayUnits, this.autoDecimals, this.decimals, this.pctDecimals];
}

/* ---------------- Actual bar ---------------- */
class BarCard extends SimpleCard {
    colorMode = dropdown("colorMode", "Bar colour", COLOR_MODE_ITEMS, 0);
    color = fxColor("color", "Single colour (fx)", "#1F3A52", "Use fx for conditional formatting (rules, gradient or a field value). A rule result overrides the thresholds for that row.");
    lowThreshold = num("lowThreshold", "Below this % of target = poor", 75, 0, 1000);
    highThreshold = num("highThreshold", "At or above this % of target = good", 100, 0, 1000);
    poorColor = color("poorColor", "Poor colour", "#C0392B");
    warnColor = color("warnColor", "Warning colour", "#E0A100");
    goodColor = color("goodColor", "Good colour", "#2E8B57");
    lowerIsBetter = toggle("lowerIsBetter", "Lower is better", false, "For costs, defects and turnaround times: staying under the target is good.");
    radius = num("radius", "Corner radius", 0, 0, 20);
    name = "bar";
    displayName = "Actual bar";
    slices: Slice[] = [this.colorMode, this.color, this.lowThreshold, this.highThreshold, this.poorColor, this.warnColor, this.goodColor, this.lowerIsBetter, this.radius];
}

/* ---------------- Target marker ---------------- */
class TargetCard extends SimpleCard {
    show = toggle("show", "Show target marker", true);
    topLevelSlice = this.show;
    style = dropdown("style", "Marker style", MARKER_ITEMS, 0);
    color = color("color", "Colour", "#111111");
    width = num("width", "Line width", 3, 1, 12);
    height = num("height", "Marker height %", 70, 20, 100, "Share of the row.");
    name = "target";
    displayName = "Target marker";
    slices: Slice[] = [this.style, this.color, this.width, this.height];
}

/* ---------------- Comparative marker ---------------- */
class ComparativeCard extends SimpleCard {
    show = toggle("show", "Show comparative marker", true, "Needs a field in the Comparative / forecast well.");
    topLevelSlice = this.show;
    style = dropdown("style", "Marker style", COMP_ITEMS, 0);
    color = color("color", "Colour", "#C2410C");
    size = num("size", "Marker size", 10, 4, 40);
    label = text("label", "Legend and tooltip label", "Forecast", "Forecast");
    name = "comparative";
    displayName = "Comparative marker";
    slices: Slice[] = [this.style, this.color, this.size, this.label];
}

/* ---------------- Qualitative ranges ---------------- */
class RangesCard extends SimpleCard {
    show = toggle("show", "Show range bands", true);
    topLevelSlice = this.show;
    band1Pct = num("band1Pct", "Default band 1 (% of target)", 50, 1, 1000, "Used for every row that has no value in Range 1.");
    band2Pct = num("band2Pct", "Default band 2 (% of target)", 75, 1, 1000, "Used for every row that has no value in Range 2.");
    band3Pct = num("band3Pct", "Default band 3 (% of target)", 100, 1, 1000, "Used for every row that has no value in Range 3.");
    color1 = color("color1", "Band 1 colour (lowest)", "#B9C0C6");
    color2 = color("color2", "Band 2 colour", "#D4D9DD");
    color3 = color("color3", "Band 3 colour (highest)", "#ECEFF1");
    name = "ranges";
    displayName = "Range bands";
    slices: Slice[] = [this.band1Pct, this.band2Pct, this.band3Pct, this.color1, this.color2, this.color3];
}

/* ---------------- Axis ---------------- */
class AxisCard extends SimpleCard {
    show = toggle("show", "Show axis", true);
    topLevelSlice = this.show;
    tickCount = num("tickCount", "Approximate tick count", 5, 2, 12);
    autoMin = toggle("autoMin", "Automatic minimum", true, "Automatic: 0, or the lowest value when there are negatives.");
    min = num("min", "Minimum", 0, -1000000000000000, 1000000000000000);
    autoMax = toggle("autoMax", "Automatic maximum", true);
    max = num("max", "Maximum", 100, -1000000000000000, 1000000000000000);
    showGrid = toggle("showGrid", "Show gridlines", true);
    gridColor = color("gridColor", "Gridline colour", "#E3E7EA");
    lineColor = color("lineColor", "Axis line colour", "#9AA5AD");
    font = fontStyle("axis");
    color = color("color", "Label colour", "#5F6B73");
    name = "axis";
    displayName = "Axis";
    slices: Slice[] = [this.tickCount, this.autoMin, this.min, this.autoMax, this.max, this.showGrid, this.gridColor, this.lineColor, ...this.font.slices, this.color];
}

/* ---------------- Legend ---------------- */
class LegendCard extends SimpleCard {
    show = toggle("show", "Show legend", false);
    topLevelSlice = this.show;
    position = dropdown("position", "Position", LEGEND_POS_ITEMS, 0);
    actualText = text("actualText", "Actual text", "Actual", "Actual");
    targetText = text("targetText", "Target text", "Target", "Target");
    rangeText = text("rangeText", "Range bands text", "Performance ranges", "Performance ranges");
    font = fontStyle("legend");
    color = color("color", "Colour", "#3B4650");
    name = "legend";
    displayName = "Legend";
    slices: Slice[] = [this.position, this.actualText, this.targetText, this.rangeText, ...this.font.slices, this.color];
}

/* ---------------- Notes ---------------- */
class NotesCard extends SimpleCard {
    show = toggle("show", "Show data notes", true, "Short notes at the bottom about fields that could not be used.");
    topLevelSlice = this.show;
    color = color("color", "Colour", "#7B6A2B");
    name = "notes";
    displayName = "Data notes";
    slices: Slice[] = [this.color];
}

export class VisualSettings extends formattingSettings.Model {
    textSizes = new TextSizesCard();
    layout = new LayoutCard();
    category = new CategoryCard();
    labels = new LabelsCard();
    numbers = new NumbersCard();
    bar = new BarCard();
    target = new TargetCard();
    comparative = new ComparativeCard();
    ranges = new RangesCard();
    axis = new AxisCard();
    legend = new LegendCard();
    notes = new NotesCard();
    cards = [this.textSizes, this.layout, this.category, this.labels, this.numbers, this.bar, this.target, this.comparative, this.ranges, this.axis, this.legend, this.notes];
}

/** Resolved text style: family (default Calibri), size clamped to the minimum of 10. */
export interface FontSpec { family: string; size: number; bold: boolean; italic: boolean; }
export function fontSpec(family: string, size: formattingSettings.NumUpDown | number, f?: FontStyle, boldOverride?: boolean): FontSpec {
    const fam = (family || "").trim();
    const raw = typeof size === "number" ? size : Number(size.value);
    return {
        family: !fam || fam === DEFAULT_FONT ? DEFAULT_FONT_CSS : (fam.indexOf(",") >= 0 ? fam : fam + ", " + DEFAULT_FONT_CSS),
        size: Math.max(MIN_FONT, raw || MIN_FONT),
        bold: boldOverride !== undefined ? boldOverride : !!(f && f.bold && f.bold.value),
        italic: !!(f && f.italic && f.italic.value)
    };
}
