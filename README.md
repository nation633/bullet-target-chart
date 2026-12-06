# Bullet Target Chart by Abenathi

A Power BI custom visual: a **bullet chart for targets**, built for sales-program dashboards that track business unit, region, branch and banker. Each row shows the **actual** as a bar, the **target** as a marker, and **qualitative range bands** (poor / fair / good) behind them.

![Horizontal bullet chart with forecast markers and legend](docs/screenshots/03_legend_forecast_diamond.png)
![Vertical orientation](docs/screenshots/04_vertical.png)

## Features

- **Category, Actual, Target** and optional **Range 1 / 2 / 3** measures for the bands. When the ranges are not bound, the bands default to **50% / 75% / 100% of target** (all three are configurable). A partly bound set of ranges falls back to the defaults for the missing ones.
- Optional **comparative / forecast marker** (diamond, triangle, circle or short line).
- **Horizontal or vertical** orientation.
- **Sort** by actual, % of target, name (either direction) or keep the data order.
- **Data labels** with the value and / or the **% of target**, optionally `value / target`. Beside the bars or at the end of the bar.
- **Conditional actual-bar colour** by % of target thresholds (default: below 75% poor, 75% to 99% warning, 100% and above good), an optional "lower is better" switch for costs and turnaround times, and **fx** conditional formatting (rules, gradient or a field value) that overrides the thresholds per row.
- **Scrolls** when there are many rows (vertical scroll in horizontal mode, sideways scroll in vertical mode) with a **configurable row height** (or column width). The axis stays pinned while you scroll. An option stretches few rows to fill the visual.
- **Axis** on / off, automatic or fixed minimum and maximum, tick count, gridlines. Shared scale across rows, or each row scaled to its own maximum.
- **Tooltips** (actual, target, % of target, variance, forecast, ranges, extra Tooltips fields, report-page tooltips) and **selection** (click, Ctrl / Shift multi-select, keyboard Enter / Space, context menu, cross-filters other visuals).
- Number formats come from the measures' format strings (currency, %, thousands separators) with display units and decimals.
- Calibri by default; **minimum text size 10** everywhere (format pane validators and clamping in code).
- High-contrast mode, keyboard focus, no `innerHTML`, no external requests.
- Clear in-visual messages instead of a blank render (missing Actual, non-numeric values, no rows, ignored fields, extra rows).

![Sorted by % of target](docs/screenshots/05_sorted_by_pct_of_target.png)
![Many rows scroll, axis pinned](docs/screenshots/10_many_rows_scrolled_axis_pinned.png)

## Field wells

All wells accept a **column or a DAX measure**.

| Well | Required | What to put there |
|---|---|---|
| **Category** | no | Banker, branch, region, business unit. Several fields are joined (`Region · Branch`). Empty = a single bullet. |
| **Actual** | **yes** | The measure drawn as the bar. Its format string is used. |
| **Target** | no | The marker. Also enables % of target, the default bands and the threshold colours. |
| **Range 1 / 2 / 3** | no | Upper limit of each band. Range 1 is the lowest (darkest) band. |
| **Comparative / forecast** | no | A second marker, for example the forecast or last year. |
| **Tooltips** | no | Extra fields for the hover tooltip. Use measures (a column would split the rows). |

If two rows share a category (an extra grouping field), their values are added together and a note says so.

## Format pane

| Card | Options |
|---|---|
| **Text sizes** | Font family (default Calibri) and sizes for category labels, data labels, axis, legend and messages. Minimum 10. |
| **Layout** | Orientation, sort, scale (shared / per row), row height, column width, stretch to fill, band thickness, bar thickness, maximum rows, opacity of unselected rows, padding. |
| **Category labels** | Show / hide, automatic or fixed width, longest automatic width, alignment, bold / italic, colour. |
| **Data labels** | Show / hide, value, % of target, target, separator, position, alignment, colour the % by status, bold / italic, colour. |
| **Number format** | Display units, automatic or fixed decimals, % of target decimals. |
| **Actual bar** | Colour mode (thresholds / single), **single colour (fx)**, thresholds, poor / warning / good colours, lower is better, corner radius. |
| **Target marker** | Show / hide, style (line, diamond, triangle, circle), colour, line width, height. |
| **Comparative marker** | Show / hide, style, colour, size, legend / tooltip label. |
| **Range bands** | Show / hide, default band limits (% of target), band colours. |
| **Axis** | Show / hide, tick count, automatic / fixed min and max, gridlines, colours, bold / italic. |
| **Legend** | Show / hide, position, texts, bold / italic, colour. |
| **Data notes** | Show / hide the short notes at the bottom, colour. |

## Build

```bash
npm install
npm run caps      # regenerates capabilities.json from src/settings.ts
npm run lint
npx pbiviz package   # writes dist/*.pbiviz
```

`npm test` renders the packaged bundle in headless Chrome with example data (needs `puppeteer-core`): 69 checks covering the format pane vs capabilities, bands, sorting, labels, colours, scrolling, axis, selection, tooltips, diagnostics and the text-size minimum.

## Import into Power BI Desktop

1. Download the `.pbiviz` file from the [latest release](https://github.com/nation633/bullet-target-chart/releases/latest) (the file ending in `.pbiviz`, **not** the source zip).
2. In Power BI Desktop: **Visualizations pane > ... > Import a visual from a file**, pick the file, then add the visual to the page.
3. If you have an older copy of the visual in the report, remove it first.

The visual appears as **Bullet Target Chart by Abenathi**.

> Tested with example data in a headless browser harness. It has not been tested inside Power BI Desktop yet.

## License

MIT, see [LICENSE](LICENSE).
