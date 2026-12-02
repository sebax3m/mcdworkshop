export type BikeDetails = {
  rego: string; make: string; model: string; year: string;
  vin: string; color: string; wof_expiry: string; rego_expiry: string;
};

export function bikeDetailsDraft(bike: Record<string, unknown>): BikeDetails {
  const text = (key: string) => String(bike[key] ?? "");
  return { rego: text("rego"), make: text("make"), model: text("model"), year: text("year"),
    vin: text("vin"), color: text("color"), wof_expiry: text("wof_expiry"), rego_expiry: text("rego_expiry") };
}

export function bikeDetailsPatch(draft: BikeDetails) {
  const year = draft.year.trim() ? Number(draft.year) : null;
  if (!draft.make.trim() || !draft.model.trim()) throw new Error("Make and model required");
  if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100)) throw new Error("Enter a valid motorcycle year");
  return {
    rego: draft.rego.trim().toUpperCase().replace(/\s+/g, "") || null,
    make: draft.make.trim(), model: draft.model.trim(), year,
    vin: draft.vin.trim().toUpperCase() || null, color: draft.color.trim() || null,
    wof_expiry: draft.wof_expiry || null, rego_expiry: draft.rego_expiry || null,
  };
}

export function bookingBikeSnapshot(patch: ReturnType<typeof bikeDetailsPatch>) {
  return { rego: patch.rego, vin: patch.vin, color: patch.color, wof_expiry: patch.wof_expiry };
}