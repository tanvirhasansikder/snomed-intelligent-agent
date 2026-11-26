// Identity colours for concept types and hierarchies. Always shown with their words, never as colour alone.
// They avoid the claim-verdict meanings: those stay on claims only.

type Swatch = { bg: string; fg: string; bar: string };

const SWATCH: Record<string, Swatch> = {
  disorder: { bg: "#FDECF1", fg: "#A8224F", bar: "#D9567F" },
  finding: { bg: "#E5F3FA", fg: "#0B6B93", bar: "#2E95C2" },
  procedure: { bg: "#ECEEFD", fg: "#3A42C0", bar: "#5B63DE" },
  "body structure": { bg: "#E3F4F0", fg: "#0E6E61", bar: "#2A9C8B" },
  substance: { bg: "#FCF1E1", fg: "#93560A", bar: "#D08A2A" },
  product: { bg: "#F2EAFB", fg: "#6D35AE", bar: "#9461D1" },
  organism: { bg: "#EDF5E1", fg: "#4A7410", bar: "#78A83A" },
  observable: { bg: "#E6F2FB", fg: "#1F5F94", bar: "#4A8CC8" },
  other: { bg: "#EEF1F5", fg: "#4A5568", bar: "#8A93A6" },
};

function family(text: string | null | undefined) {
  const t = (text ?? "").toLowerCase();
  if (t.includes("disorder") || t.includes("disease")) return "disorder";
  if (t.includes("finding")) return "finding";
  if (t.includes("procedure") || t.includes("regime")) return "procedure";
  if (t.includes("body structure") || t.includes("cell")) return "body structure";
  if (t.includes("substance")) return "substance";
  if (t.includes("product") || t.includes("pharmaceutical") || t.includes("medicinal") || t.includes("dose form")) return "product";
  if (t.includes("organism")) return "organism";
  if (t.includes("observable")) return "observable";
  return "other";
}

export const tagSwatch = (tag: string | null | undefined) => SWATCH[family(tag)];
export const hierarchySwatch = (name: string | null | undefined) => SWATCH[family(name)];
