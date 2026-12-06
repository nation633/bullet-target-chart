/*
 *  Bullet Target Chart by Abenathi - reads the Power BI table DataView into bullet items.
 *  Roles are found through column.roles, so field order and names do not matter.
 */
"use strict";

import powerbi from "powerbi-visuals-api";

import DataView = powerbi.DataView;
import DataViewObjects = powerbi.DataViewObjects;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;
import ISelectionId = powerbi.visuals.ISelectionId;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;

export interface Tip { name: string; value: PrimitiveValue; format?: string; }
export interface FieldInfo { name: string; format?: string; }

interface ColumnData { source: DataViewMetadataColumn; values: PrimitiveValue[]; }

export interface Item {
    key: string;
    name: string;
    /** Table row indexes that make up the item. */
    rows: number[];
    actual: number | null;
    target: number | null;
    range: (number | null)[];
    comparative: number | null;
    tips: Tip[];
    ids: ISelectionId[];
    /** Colour from an fx rule on the actual bar (overrides the thresholds). */
    fxColor?: string;
}

export interface ReadResult {
    items: Item[];
    /** Set when nothing can be drawn: tells the report author why. */
    diagnostic: string | null;
    notes: string[];
    bound: Set<string>;
    hasCategory: boolean;
    fields: { actual?: FieldInfo; target?: FieldInfo; comparative?: FieldInfo; range: (FieldInfo | undefined)[]; category?: FieldInfo };
}

export const ROLE_LABELS: Record<string, string> = {
    category: "Category", actual: "Actual", target: "Target", range1: "Range 1", range2: "Range 2", range3: "Range 3", comparative: "Comparative / forecast", tooltips: "Tooltips"
};

export function toNumber(v: PrimitiveValue | undefined | null): number | null {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") {
        return null;
    }
    if (typeof v === "number") {
        return isFinite(v) ? v : null;
    }
    if (v instanceof Date) {
        return null;
    }
    let s = String(v).trim();
    if (!s) {
        return null;
    }
    let neg = false;
    if (/^\(.*\)$/.test(s)) {
        neg = true;
        s = s.slice(1, -1);
    }
    const pct = /%\s*$/.test(s);
    s = s.replace(/%\s*$/, "").replace(/^[^\d+\-.,]+/, "").replace(/[^\d.,eE+\-]/g, "");
    if (!s) {
        return null;
    }
    // 1.234,56 (decimal comma) vs 1,234.56
    if (/,\d{1,2}$/.test(s) && s.indexOf(".") < 0) {
        s = s.replace(",", ".");
    } else {
        s = s.replace(/,/g, "");
    }
    const n = Number(s);
    if (!isFinite(n)) {
        return null;
    }
    const out = pct ? n / 100 : n;
    return neg ? -out : out;
}

function mergeObjects(o: unknown): DataViewObjects | undefined {
    if (!o) {
        return undefined;
    }
    if (Array.isArray(o)) {
        const out: { [k: string]: unknown } = {};
        let any = false;
        for (const e of o) {
            if (e && typeof e === "object") {
                for (const k of Object.keys(e)) {
                    out[k] = Object.assign({}, out[k] as object, (e as { [k: string]: unknown })[k] as object);
                    any = true;
                }
            }
        }
        return any ? out as DataViewObjects : undefined;
    }
    return o as DataViewObjects;
}

function objColor(objects: DataViewObjects | undefined, objectName: string, prop: string): string | undefined {
    const o = objects && objects[objectName];
    const v = o ? (o as { [k: string]: unknown })[prop] as { solid?: { color?: string } } | undefined : undefined;
    return v && v.solid && v.solid.color ? v.solid.color : undefined;
}

function cellText(v: PrimitiveValue | undefined): string {
    if (v === null || v === undefined || v === "") {
        return "";
    }
    return v instanceof Date ? v.toLocaleDateString() : String(v);
}

function describeSample(c: ColumnData | undefined): string {
    if (!c) {
        return "";
    }
    for (const v of c.values) {
        if (v !== null && v !== undefined && v !== "" && toNumber(v) === null) {
            return ` Sample value: "${v instanceof Date ? v.toString() : String(v)}" (${v instanceof Date ? "Date" : typeof v}).`;
        }
    }
    return "";
}

function sumNullable(list: (number | null)[]): number | null {
    let t = 0;
    let n = 0;
    list.forEach(v => {
        if (v !== null) {
            t += v;
            n++;
        }
    });
    return n ? t : null;
}

/** Percent of target as a fraction (1 = 100%), null without a usable target. */
export function pctOf(actual: number | null, target: number | null): number | null {
    return actual === null || target === null || target === 0 ? null : actual / target;
}

export function readItems(dataView: DataView | undefined, host: IVisualHost): ReadResult {
    const notes: string[] = [];
    const bound = new Set<string>();
    const noFields = { range: [] as (FieldInfo | undefined)[] };
    const empty = (diagnostic: string | null): ReadResult => ({ items: [], diagnostic, notes, bound, hasCategory: false, fields: noFields });
    const table = dataView && dataView.table;
    if (!table || !table.columns || !table.columns.length) {
        return empty(null);
    }
    const tableRows = table.rows || [];
    const all: { [role: string]: ColumnData[] } = {};
    table.columns.forEach((c, j) => {
        const roles = c.roles || {};
        Object.keys(roles).forEach(r => {
            if (roles[r]) {
                bound.add(r);
                (all[r] = all[r] || []).push({ source: c, values: tableRows.map(row => row[j]) });
            }
        });
    });
    const fieldOf = (c: ColumnData | undefined): FieldInfo | undefined => c ? { name: c.source.displayName || "", format: c.source.format } : undefined;
    if (!bound.has("actual")) {
        const have = Object.keys(all).filter(r => r !== "actual").map(r => ROLE_LABELS[r] || r);
        return { ...empty("Add a field to Actual (a column or a DAX measure). Target, Range 1 / 2 / 3, Comparative and Category are optional." + (have.length ? " Bound so far: " + have.join(", ") + "." : "")), bound };
    }
    const first = (role: string): ColumnData | undefined => {
        const list = all[role];
        if (list && list.length > 1) {
            notes.push(`${ROLE_LABELS[role]}: only the first field (${list[0].source.displayName}) is used.`);
        }
        return list ? list[0] : undefined;
    };
    const nonEmpty = (c: ColumnData | undefined): boolean => !!c && c.values.some(v => v !== null && v !== undefined && v !== "");
    const actualCol = first("actual") as ColumnData;
    if (!tableRows.length) {
        return { ...empty("The fields are bound but the data returned no rows (check report and page filters)."), bound };
    }
    const actualNums = actualCol.values.map(toNumber);
    if (!actualNums.some(v => v !== null)) {
        return { ...empty(`Actual values (${actualCol.source.displayName}) could not be read as numbers.` + describeSample(actualCol) + " Bind a numeric column or a DAX measure."), bound };
    }
    const numeric = (role: string): { col: ColumnData | undefined; nums: (number | null)[] } => {
        let col = first(role);
        if (col && nonEmpty(col) && !col.values.some(v => toNumber(v) !== null)) {
            notes.push(`${ROLE_LABELS[role]} values (${col.source.displayName}) are not numbers, so they are ignored.` + describeSample(col));
            col = undefined;
        }
        return { col, nums: col ? col.values.map(toNumber) : [] };
    };
    const target = numeric("target");
    const comp = numeric("comparative");
    const r1 = numeric("range1");
    const r2 = numeric("range2");
    const r3 = numeric("range3");
    const tipCols = all.tooltips || [];
    const catCols = all.category;

    const catKeys: string[] = [];
    if (catCols && catCols.length) {
        for (let i = 0; i < tableRows.length; i++) {
            const parts = catCols.map(c => cellText(c.values[i])).filter(p => p !== "");
            catKeys.push(parts.length ? parts.join(" \u00B7 ") : "(Blank)");
        }
    }
    const order: string[] = [];
    const groups = new Map<string, number[]>();
    for (let i = 0; i < tableRows.length; i++) {
        const key = catKeys.length ? catKeys[i] : "";
        let list = groups.get(key);
        if (!list) {
            list = [];
            groups.set(key, list);
            order.push(key);
        }
        list.push(i);
    }
    let merged = 0;
    const pick = (nums: (number | null)[], rows: number[]): number | null => nums.length ? (rows.length === 1 ? nums[rows[0]] : sumNullable(rows.map(i => nums[i]))) : null;
    const items: Item[] = order.map(key => {
        const rows = groups.get(key) as number[];
        if (rows.length > 1) {
            merged += rows.length - 1;
        }
        const ids: ISelectionId[] = [];
        rows.forEach(i => {
            try {
                ids.push(host.createSelectionIdBuilder().withTable(table, i).createSelectionId());
            } catch (e) {
                /* no identity: the item is not selectable */
            }
        });
        const head = rows[0];
        const rowObjects = mergeObjects((tableRows[head] as unknown as { objects?: unknown }).objects);
        return {
            key,
            name: key,
            rows,
            actual: pick(actualNums, rows),
            target: pick(target.nums, rows),
            range: [pick(r1.nums, rows), pick(r2.nums, rows), pick(r3.nums, rows)],
            comparative: pick(comp.nums, rows),
            tips: tipCols.map(c => ({ name: c.source.displayName || "", value: c.values[head], format: c.source.format })),
            ids,
            fxColor: objColor(rowObjects, "bar", "color")
        };
    });
    if (merged) {
        notes.push(`${merged} row(s) share a category with another row, so their values are added together. Remove extra grouping fields to get one row per category.`);
    }
    const skipped = actualNums.filter(v => v === null).length;
    if (skipped && skipped < actualNums.length) {
        notes.push(`${skipped} row(s) without a numeric Actual are drawn without a bar.`);
    }
    return {
        items, diagnostic: null, notes, bound,
        hasCategory: catKeys.length > 0,
        fields: {
            actual: fieldOf(actualCol), target: fieldOf(target.col), comparative: fieldOf(comp.col),
            range: [fieldOf(r1.col), fieldOf(r2.col), fieldOf(r3.col)],
            category: catCols && catCols.length ? { name: catCols.map(c => c.source.displayName).join(" / ") } : undefined
        }
    };
}
