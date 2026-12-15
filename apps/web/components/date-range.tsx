"use client";
import { useState } from "react";

function toLocalInput(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** datetime-local inputs in the browser's zone, submitted as epoch ms. */
export function DateRange() {
  const [defaults] = useState(() => {
    const start = Math.ceil((Date.now() + 3600_000) / 1800_000) * 1800_000;
    return { start, end: start + 2 * 3600_000 };
  });
  const [start, setStart] = useState(defaults.start);
  const [end, setEnd] = useState(defaults.end);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label className="label" htmlFor="start">Starts</label>
        <input id="start" type="datetime-local" className="input" defaultValue={toLocalInput(defaults.start)} onChange={(e) => setStart(new Date(e.target.value).getTime())} required />
        <input type="hidden" name="scheduledStart" value={start} />
      </div>
      <div>
        <label className="label" htmlFor="end">Ends</label>
        <input id="end" type="datetime-local" className="input" defaultValue={toLocalInput(defaults.end)} onChange={(e) => setEnd(new Date(e.target.value).getTime())} required />
        <input type="hidden" name="scheduledEnd" value={end} />
      </div>
      <p className="hint sm:col-span-2">Times are in your time zone ({tz}).</p>
    </div>
  );
}
