// Country and state dropdowns for the search form: every country, and the states, provinces or regions of the one chosen. The form keeps names (as before),
// so a value that is not in the list (an old saved one, or something a map service returned) is kept and shown instead of being lost.

"use client";

import { COUNTRIES, matchCountry } from "@/lib/geo/world";

export function CountrySelect({ id, value, onChange }: { id: string; value: string; onChange: (name: string) => void }) {
  const known = !!matchCountry(value) || !value;
  return (
    <select id={id} className="input" autoComplete="country-name" value={value} onChange={(e) => onChange(e.target.value)}>
      {!value ? <option value="">Select a country</option> : null}
      {!known ? <option value={value}>{value}</option> : null}
      {COUNTRIES.map((c) => <option key={c.code} value={c.name}>{c.name}</option>)}
    </select>
  );
}

export function StateSelect({ id, country, value, onChange }: { id: string; country: string; value: string; onChange: (name: string) => void }) {
  const c = matchCountry(country);
  const states = c?.states ?? [];
  const known = !value || states.includes(value);
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} disabled={!c && !value}>
      <option value="">{c ? "Any state or region" : "Choose a country first"}</option>
      {!known ? <option value={value}>{value}</option> : null}
      {states.map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );
}
