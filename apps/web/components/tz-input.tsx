"use client";
import { useEffect, useState } from "react";

export function TzInput({ value }: { value?: string }) {
  const [tz, setTz] = useState(value ?? "UTC");
  useEffect(() => {
    if (!value) setTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, [value]);
  return <input name="tz" value={tz} onChange={(e) => setTz(e.target.value)} className="input" aria-label="Time zone" />;
}
