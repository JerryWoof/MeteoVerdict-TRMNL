// The days the clocks change: 28 March 2027 has 23 hours (no 2:00), 31 October 2027 has 25
// (2:00 twice). The saved Prague file, moved to those weekends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { freezeTime, renderLayout } from "./render.mjs";

const PRAHA = JSON.parse(readFileSync(new URL("../test/fixtures/CZ0100.json", import.meta.url)));
const text = (html) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

/** The file (from 12 October 2026) moved so that its first day is `first`. */
function moved(first) {
  const ms = Date.parse(`${first}T00:00:00Z`) - Date.parse("2026-10-12T00:00:00Z");
  const day = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + ms).toISOString().slice(0, 10);
  const doc = structuredClone(PRAHA);
  const f = doc.forecast;
  f.hourly.time = f.hourly.time.map((t) => new Date(Date.parse(t) + ms).toISOString().slice(0, 16) + "Z");
  f.parts.forEach((p) => { p.day = day(p.day); });
  f.generated = new Date(Date.parse(f.generated) + ms).toISOString();
  return doc;
}
/** 1 mm in the hour ending at `end`, nothing else. */
const rainAt = (doc, end) => {
  doc.forecast.hourly.precipitation = doc.forecast.hourly.time.map((t) => (Date.parse(t) === Date.parse(end) ? 1 : 0));
  return doc;
};
const next24 = async (doc) => text(await renderLayout("full", doc, { view: "next_24h" }));

for (const [first, times] of [
  ["2027-03-27", ["2027-03-27T17:30:00Z", "2027-03-28T00:59:00Z", "2027-03-28T01:00:00Z", "2027-03-28T12:00:00Z"]],
  ["2027-10-30", ["2027-10-30T17:30:00Z", "2027-10-31T00:30:00Z", "2027-10-31T01:30:00Z", "2027-10-31T12:00:00Z"]],
]) {
  for (const time of times) {
    for (const view of ["today_tomorrow", "next_24h", "next_48h", "five_days"]) {
      test(`${view} renders at ${time}`, async () => {
        freezeTime(time);
        const html = await renderLayout("full", moved(first), { view });
        assert.doesNotMatch(text(html), /Liquid error|NaN|undefined|Infinity|\{\{|\{%/);
        assert.doesNotMatch(html, /points=""|="NaN|width="-/);
      });
    }
  }
}

test("the footer's clock skips 2:00 in March and shows it twice in October", async () => {
  for (const [first, time, clock] of [
    ["2027-03-27", "2027-03-28T00:59:00Z", "01:59"], ["2027-03-27", "2027-03-28T01:00:00Z", "03:00"],
    ["2027-10-30", "2027-10-31T00:30:00Z", "02:30"], ["2027-10-30", "2027-10-31T01:30:00Z", "02:30"],
  ]) {
    freezeTime(time);
    assert.match(await next24(moved(first)), new RegExp(`· ${clock}`), time);
  }
});

test("rain starting in the night of the change is at the right clock time", async () => {
  freezeTime("2027-03-27T20:00:00Z"); // 21:00 CET
  assert.match(await next24(rainAt(moved("2027-03-27"), "2027-03-28T02:00:00Z")), /Rain from tomorrow 03:00/);
  freezeTime("2027-10-30T19:00:00Z"); // 21:00 CEST
  assert.match(await next24(rainAt(moved("2027-10-30"), "2027-10-31T02:00:00Z")), /Rain from tomorrow 02:00/);
});

test("the chance of rain covers the parts of day of 24 real hours, not 24 clock hours", async () => {
  // at 12:00 the window ends at 13:00 the next day in March (that afternoon counts) and at
  // 11:00 in October (it does not)
  for (const [first, now, next, chance] of [
    ["2027-03-27", "2027-03-27T11:00:00Z", "2027-03-28", 80],
    ["2027-10-30", "2027-10-30T10:00:00Z", "2027-10-31", 10],
  ]) {
    const doc = rainAt(moved(first), `${next}T08:00:00Z`);
    for (const p of doc.forecast.parts) p.rain_probability = p.day === next && p.part === "afternoon" ? 0.8 : 0.1;
    freezeTime(now);
    assert.match(await next24(doc), new RegExp(`1 mm · ${chance} % chance`), first);
  }
});
