import assert from "node:assert/strict";
import { test } from "node:test";
import { importSource } from "./helpers.mjs";

const { nextRun, describeTiming } = await importSource("src/work/schedules.ts");
const { isPrivateAddress, webAddress } = await importSource("src/platform/address.ts");
const { toPlainText } = await importSource("src/platform/read.ts");

const next = (timing, after) => new Date(nextRun({ day: 1, zone: "Europe/Warsaw", ...timing }, Date.parse(after))).toISOString();

test("daily, weekday, weekly and hourly runs land on the local time", () => {
  assert.equal(next({ every: "day", at: "09:00" }, "2027-01-04T07:59:00Z"), "2027-01-04T08:00:00.000Z");
  assert.equal(next({ every: "day", at: "09:00" }, "2027-01-04T08:00:00Z"), "2027-01-05T08:00:00.000Z");
  assert.equal(next({ every: "weekday", at: "09:00" }, "2027-01-08T10:00:00Z"), "2027-01-11T08:00:00.000Z");
  assert.equal(next({ every: "week", day: 0, at: "18:30" }, "2027-01-04T07:00:00Z"), "2027-01-10T17:30:00.000Z");
  assert.equal(next({ every: "hour", at: "00:15" }, "2027-01-04T07:20:00Z"), "2027-01-04T08:15:00.000Z");
});

test("the local time stays the same when clocks change", () => {
  assert.equal(next({ every: "day", at: "09:00" }, "2027-03-27T08:00:00Z"), "2027-03-28T07:00:00.000Z");
  assert.equal(next({ every: "day", at: "09:00" }, "2027-10-30T07:00:00Z"), "2027-10-31T08:00:00.000Z");
});

test("a time that doesn’t exist on the day clocks change still leads to a later run", () => {
  const run = Date.parse(next({ every: "day", at: "02:30" }, "2027-03-27T12:00:00Z"));
  assert.ok(run > Date.parse("2027-03-27T12:00:00Z") && run <= Date.parse("2027-03-29T12:00:00Z"));
});

test("timings read naturally", () => {
  assert.equal(describeTiming({ every: "week", at: "09:00", day: 5 }), "Every Friday at 09:00");
  assert.equal(describeTiming({ every: "hour", at: "00:15", day: 1 }), "Every hour at :15");
});

test("private addresses are recognized in every form", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.100.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) assert.ok(isPrivateAddress(address), address);
  for (const address of ["1.1.1.1", "93.184.215.14", "2606:4700::1111"]) assert.ok(!isPrivateAddress(address), address);
  for (const url of ["http://2130706433/", "http://0x7f.1/", "http://localhost/", "http://db.internal/", "file:///etc/passwd", "https://a:b@example.com", "nonsense"]) assert.throws(() => webAddress(url), url);
  assert.equal(webAddress("https://example.com/a").hostname, "example.com");
});

test("pages become plain text", () => {
  assert.equal(toPlainText("<h1>Hi &amp; bye</h1><script>x()</script><p>One<br>two&#8217;s</p>"), "Hi & bye\nOne\ntwo’s");
});
