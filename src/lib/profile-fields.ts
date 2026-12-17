/**
 * Student profile: field catalogue, input schema, and the OCR helpers (suggestion extraction + matching).
 * Pure module (zod only) — shared by the profile page (browser) and the server functions, so the preview the
 * student sees and the decision the server takes are computed by the very same code.
 */
import { z } from "zod";
import { safeText } from "./sanitize";

// ------------------------------------------------------------------ catalogue

export const PROOF_TYPES = [
  { value: "electricity_bill", label: "Electricity bill" },
  { value: "domicile_certificate", label: "Domicile certificate" },
  { value: "marksheet", label: "Marksheet (10th / 12th)" },
  { value: "id_card", label: "ID card" },
] as const;
export type ProofType = (typeof PROOF_TYPES)[number]["value"];
export const PROOF_TYPE_VALUES = PROOF_TYPES.map((p) => p.value) as [ProofType, ...ProofType[]];

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export type FieldKind = "text" | "textarea" | "phone" | "blood" | "percent";
export interface EditableField {
  key: EditableFieldKey;
  label: string;
  group: "Address" | "Parents & Guardian" | "Health" | "Education History";
  kind: FieldKind;
  max?: number;
}

export const EDITABLE_FIELD_KEYS = [
  "permanent_address",
  "local_address",
  "father_name",
  "mother_name",
  "parent_contact",
  "guardian_name",
  "guardian_relation",
  "guardian_contact",
  "blood_group",
  "tenth_school",
  "tenth_board",
  "tenth_percentage",
  "twelfth_school",
  "twelfth_board",
  "twelfth_percentage",
] as const;
export type EditableFieldKey = (typeof EDITABLE_FIELD_KEYS)[number];

export const EDITABLE_FIELDS: readonly EditableField[] = [
  { key: "permanent_address", label: "Permanent Address", group: "Address", kind: "textarea", max: 300 },
  { key: "local_address", label: "Local / Current Address", group: "Address", kind: "textarea", max: 300 },
  { key: "father_name", label: "Father's Name", group: "Parents & Guardian", kind: "text", max: 100 },
  { key: "mother_name", label: "Mother's Name", group: "Parents & Guardian", kind: "text", max: 100 },
  { key: "parent_contact", label: "Parent Contact", group: "Parents & Guardian", kind: "phone" },
  { key: "guardian_name", label: "Guardian Name", group: "Parents & Guardian", kind: "text", max: 100 },
  { key: "guardian_relation", label: "Guardian Relation", group: "Parents & Guardian", kind: "text", max: 50 },
  { key: "guardian_contact", label: "Guardian Contact", group: "Parents & Guardian", kind: "phone" },
  { key: "blood_group", label: "Blood Group", group: "Health", kind: "blood" },
  { key: "tenth_school", label: "10th School", group: "Education History", kind: "text", max: 150 },
  { key: "tenth_board", label: "10th Board", group: "Education History", kind: "text", max: 100 },
  { key: "tenth_percentage", label: "10th Percentage", group: "Education History", kind: "percent" },
  { key: "twelfth_school", label: "12th School", group: "Education History", kind: "text", max: 150 },
  { key: "twelfth_board", label: "12th Board", group: "Education History", kind: "text", max: 100 },
  { key: "twelfth_percentage", label: "12th Percentage", group: "Education History", kind: "percent" },
];

export const FIELD_LABELS = Object.fromEntries(EDITABLE_FIELDS.map((f) => [f.key, f.label])) as Record<EditableFieldKey, string>;
export const FIELD_KIND = Object.fromEntries(EDITABLE_FIELDS.map((f) => [f.key, f.kind])) as Record<EditableFieldKey, FieldKind>;

export type FieldValue = string | number | null;
export type ProfileDetails = Record<EditableFieldKey, FieldValue>;

// ------------------------------------------------------------------ input schema

const phone = z
  .string()
  .trim()
  .regex(/^(\+?\d[\d ]{8,14}\d)?$/, "Enter a valid phone number");
const percent = z.number().min(0).max(100).nullable();

/** Partial map of editable fields. "" / null means "clear this value". Unknown keys are rejected. */
export const ChangesSchema = z
  .object({
    permanent_address: safeText(300),
    local_address: safeText(300),
    father_name: safeText(100),
    mother_name: safeText(100),
    parent_contact: phone,
    guardian_name: safeText(100),
    guardian_relation: safeText(50),
    guardian_contact: phone,
    blood_group: z.union([z.enum(BLOOD_GROUPS), z.literal("")]),
    tenth_school: safeText(150),
    tenth_board: safeText(100),
    tenth_percentage: percent,
    twelfth_school: safeText(150),
    twelfth_board: safeText(100),
    twelfth_percentage: percent,
  })
  .partial()
  .strict();
export type ProfileChanges = z.infer<typeof ChangesSchema>;

/** Normalised comparison value: "" and null are the same (empty), strings are trimmed. */
export function canonical(v: FieldValue | undefined): string {
  if (v === null || v === undefined) return "";
  return typeof v === "number" ? String(v) : v.trim();
}

// ------------------------------------------------------------------ OCR: matching

function norm(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** true when a and b are equal or differ by one substitution / insertion / deletion. */
function withinOneEdit(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * Does the OCR text support this value? Tolerates the usual OCR noise (one wrong character in longer words),
 * but a value the document does not contain — i.e. one the student typed or changed — returns false.
 */
export function fieldMatchesOcr(key: EditableFieldKey, value: FieldValue, ocrText: string): boolean {
  const v = canonical(value);
  if (!v || ocrText.trim().length < 30) return false;
  const kind = FIELD_KIND[key];

  if (kind === "percent") {
    const target = Number(v);
    if (!Number.isFinite(target)) return false;
    const found = ocrText.match(/\d{1,3}(?:\.\d{1,2})?/g) ?? [];
    return found.some((n) => Math.abs(Number(n) - target) < 0.005);
  }

  if (kind === "phone") {
    const digits = v.replace(/\D/g, "").slice(-10);
    return digits.length === 10 && ocrText.replace(/\D/g, "").includes(digits);
  }

  if (kind === "blood") {
    const letter = v.slice(0, -1).toLowerCase();
    const sign = v.endsWith("+") ? String.raw`(?:\+|plus|positive|pos\b)` : String.raw`(?:-|−|minus|negative|neg\b)`;
    return new RegExp(String.raw`(?<![a-z])${letter}\s*${sign}`, "i").test(ocrText);
  }

  const wanted = norm(v).split(" ").filter(Boolean);
  if (wanted.length === 0) return false;
  const have = norm(ocrText).split(" ").filter(Boolean);
  const haveSet = new Set(have);
  let hit = 0;
  for (const token of wanted) {
    if (haveSet.has(token) || (token.length >= 5 && have.some((h) => h.length >= 4 && withinOneEdit(token, h)))) hit++;
  }
  return hit / wanted.length >= 0.8;
}

// ------------------------------------------------------------------ OCR: suggestions

export interface OcrSuggestions {
  fields: Partial<Record<EditableFieldKey, string | number>>;
  /** An address found on the proof. The student decides whether it is the permanent or the local one. */
  address?: string;
}

const BOARD_RE = /\b(CBSE|ICSE|ISC|NIOS|MPBSE|M\.?\s?P\.?\s+Board(?:\s+of\s+Secondary\s+Education)?|Madhya\s+Pradesh\s+Board|State\s+Board|Central\s+Board\s+of\s+Secondary\s+Education)\b/i;
const SCHOOL_RE = /([A-Z][A-Za-z.'& ]{3,70}\b(?:School|Vidyalaya|Vidyalay|Academy|College|Convent)\b)/;

function firstLine(s: string | undefined) {
  return s?.split(/\r?\n/)[0]?.replace(/\s+/g, " ").trim();
}

/** Best-effort extraction of values from OCR text. Always a suggestion — the student reviews every field. */
export function extractSuggestions(ocrText: string, proofType: ProofType): OcrSuggestions {
  const text = ocrText.replace(/\r/g, "");
  const out: OcrSuggestions = { fields: {} };

  const blood = text.match(/\b(AB|A|B|O)\s*(\+|-|−|positive|negative)(?![a-z])/i);
  if (blood && (blood[1] ?? "").length > 0) {
    const sign = /^\+|^pos/i.test(blood[2] ?? "") ? "+" : "-";
    const candidate = `${(blood[1] ?? "").toUpperCase()}${sign}`;
    if ((BLOOD_GROUPS as readonly string[]).includes(candidate)) out.fields.blood_group = candidate;
  }

  const father = firstLine(text.match(/father(?:'s)?\s*(?:name)?\s*[:\-–]+\s*(?:mr\.?|shri|sh\.?)?\s*([A-Za-z][^\n]{2,60})/i)?.[1]);
  if (father) out.fields.father_name = father.replace(/[^A-Za-z .]/g, "").trim();
  const mother = firstLine(text.match(/mother(?:'s)?\s*(?:name)?\s*[:\-–]+\s*(?:mrs\.?|smt\.?|shrimati)?\s*([A-Za-z][^\n]{2,60})/i)?.[1]);
  if (mother) out.fields.mother_name = mother.replace(/[^A-Za-z .]/g, "").trim();

  const addrLines = text.match(/address\s*[:\-–]*\s*([^\n]{6,}(?:\n[^\n]{3,}){0,2})/i)?.[1]?.split("\n") ?? [];
  // keep the first line plus continuation lines, but stop at the next "Label : value" line
  const addr = addrLines.filter((line, i) => i === 0 || !/^\s*[A-Za-z][A-Za-z ./]{2,25}\s*[:\-–]/.test(line)).slice(0, 3).join("\n");
  if (addr && (proofType === "electricity_bill" || proofType === "domicile_certificate" || proofType === "id_card")) {
    out.address = addr.replace(/\s*\n\s*/g, ", ").replace(/,\s*,/g, ",").replace(/\s+/g, " ").trim().slice(0, 300);
  }

  if (proofType === "marksheet") {
    // explicit class markers win over words that merely appear in a school's name
    const explicit12 = /class\s*(?:xii|12)\b|\b12th\b|senior\s+school\s+certificate|higher\s+secondary\s+(?:school\s+)?(?:certificate|examination)/i.test(text);
    const explicit10 = /class\s*(?:x|10)\b|\b10th\b|secondary\s+school\s+(?:certificate|examination)|high\s*school\s+(?:certificate|examination)/i.test(text);
    const level = explicit12 && !explicit10 ? "twelfth" : explicit10 ? "tenth" : explicit12 ? "twelfth" : null;
    if (level) {
      const pct = text.match(/(\d{2,3}(?:\.\d{1,2})?)\s*%/) ?? text.match(/percentage\s*[:\-–]?\s*(\d{2,3}(?:\.\d{1,2})?)/i);
      const n = pct ? Number(pct[1]) : NaN;
      if (Number.isFinite(n) && n >= 0 && n <= 100) out.fields[`${level}_percentage` as EditableFieldKey] = n;
      const board = text.match(BOARD_RE)?.[1];
      if (board) out.fields[`${level}_board` as EditableFieldKey] = board.replace(/\s+/g, " ").trim();
      const school = firstLine(text.match(/(?:name\s+of\s+(?:the\s+)?(?:school|institution)|school\s+name)\s*[:\-–]\s*([^\n]{4,80})/i)?.[1]) ?? text.match(SCHOOL_RE)?.[1];
      if (school) out.fields[`${level}_school` as EditableFieldKey] = school.replace(/\s+/g, " ").trim();
    }
  }
  return out;
}
