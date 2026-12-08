// Identity colours for concept types and hierarchies. Always shown with their words, never as colour alone.
// They avoid the claim-verdict meanings: those stay on claims only.
// ``mark`` is the highlighter colour used when a concept is marked in a patient note.

export type Swatch = { bg: string; fg: string; bar: string; mark: string };

const SWATCH: Record<string, Swatch> = {
  disorder: { bg: "#FBE9EE", fg: "#94264B", bar: "#C9496F", mark: "#F9D0DC" },
  finding: { bg: "#E3F0F6", fg: "#155E7E", bar: "#3B8DB3", mark: "#C9E5F2" },
  procedure: { bg: "#EBECF7", fg: "#3B4396", bar: "#5A62B8", mark: "#D9DBF4" },
  "body structure": { bg: "#E2F0EC", fg: "#1C6457", bar: "#3E9583", mark: "#CBE8DF" },
  substance: { bg: "#F8EEDD", fg: "#845011", bar: "#C2862F", mark: "#F6E2BB" },
  product: { bg: "#EFE8F6", fg: "#63388F", bar: "#8C63B8", mark: "#E4D6F2" },
  organism: { bg: "#EAF2DF", fg: "#4B6B1A", bar: "#78A040", mark: "#DBEBC5" },
  observable: { bg: "#E4EEF6", fg: "#2A5B85", bar: "#4F86B6", mark: "#D2E3F2" },
  other: { bg: "#EDEEEB", fg: "#4D5551", bar: "#8F9692", mark: "#E4E6E1" },
};

export const FAMILY_LABEL: Record<string, string> = {
  disorder: "Disorders", finding: "Findings", procedure: "Procedures", "body structure": "Body structures",
  substance: "Substances", product: "Drugs and products", organism: "Organisms", observable: "Observables",
  other: "Other",
};
export const FAMILY_ORDER = Object.keys(FAMILY_LABEL);

export function family(text: string | null | undefined) {
  const t = (text ?? "").toLowerCase();
  if (t.includes("disorder") || t.includes("disease")) return "disorder";
  if (t.includes("finding") || t.includes("situation")) return "finding";
  if (t.includes("procedure") || t.includes("regime")) return "procedure";
  if (t.includes("body structure") || t.includes("cell") || t.includes("morpholog")) return "body structure";
  if (t.includes("substance")) return "substance";
  if (t.includes("product") || t.includes("pharmaceutical") || t.includes("medicinal") || t.includes("dose form") || t.includes("clinical drug")) return "product";
  if (t.includes("organism")) return "organism";
  if (t.includes("observable")) return "observable";
  return "other";
}

export const tagSwatch = (tag: string | null | undefined) => SWATCH[family(tag)];
export const hierarchySwatch = (name: string | null | undefined) => SWATCH[family(name)];
export const familySwatch = (f: string) => SWATCH[f] ?? SWATCH.other;
