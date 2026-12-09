import { z } from "zod";

export const ACTION_REFERENCE_LIMIT = 100;
export const ACTION_REFERENCE_SEARCH_LIMIT = 30;
export const actionReferenceTypeSchema = z.enum([
  "notebook",
  "lexicon",
  "document",
]);
export const actionRecordTypeSchema = z.enum(["project", "task"]);
export const actionReferenceSchema = z
  .object({
    type: actionReferenceTypeSchema,
    id: z.number().int().positive().max(2147483647),
  })
  .strict();
export const actionReferencesSearchInputSchema = z
  .object({
    query: z.string().trim().max(200),
    type: actionReferenceTypeSchema.optional(),
  })
  .strict();
export const actionReferencesRecordInputSchema = z
  .object({
    recordType: actionRecordTypeSchema,
    recordId: z.number().int().positive().max(2147483647),
  })
  .strict();
export const actionReferencesSetInputSchema = actionReferencesRecordInputSchema
  .extend({
    references: z.array(actionReferenceSchema).max(ACTION_REFERENCE_LIMIT),
  })
  .strict();
export type ActionReference = z.infer<typeof actionReferenceSchema>;
export type ActionReferenceType = ActionReference["type"];
export type ActionRecordType = z.infer<typeof actionRecordTypeSchema>;
export type ActionReferencesSearchInput = z.infer<
  typeof actionReferencesSearchInputSchema
>;
export type ActionReferencesRecordInput = z.infer<
  typeof actionReferencesRecordInputSchema
>;
export type ActionReferencesSetInput = z.infer<
  typeof actionReferencesSetInputSchema
>;
export interface HydratedActionReference extends ActionReference {
  title: string | null;
  href: string | null;
  available: boolean;
}
export interface ActionReferenceCandidate extends HydratedActionReference {
  title: string;
  href: string;
  available: true;
}
export function actionReferenceKey(ref: ActionReference): string {
  return `${ref.type}:${ref.id}`;
}
export function actionReferenceHref(ref: ActionReference): string {
  return ref.type === "document"
    ? `/documents?documentId=${ref.id}`
    : `/${ref.type}/${ref.id}`;
}
export function uniqueActionReferences(
  refs: ActionReference[]
): ActionReference[] {
  const seen = new Set<string>();
  return refs.filter(ref => {
    const key = actionReferenceKey(ref);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
/** Legacy strings/unsupported types cannot safely be interpreted as typed references. */
export function parseStoredActionReferences(value: unknown): {
  references: ActionReference[];
  warnings: string[];
} {
  if (value == null || value === "") return { references: [], warnings: [] };
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return {
        references: [],
        warnings: [
          "Stored references could not be read. Saving will replace the unreadable data.",
        ],
      };
    }
  }
  if (!Array.isArray(parsed))
    return {
      references: [],
      warnings: [
        "Stored references are not a supported list. Saving will replace the unreadable data.",
      ],
    };
  const references: ActionReference[] = [];
  let unsupported = parsed.length > ACTION_REFERENCE_LIMIT;
  for (const raw of parsed.slice(0, ACTION_REFERENCE_LIMIT)) {
    const result = actionReferenceSchema.safeParse(raw);
    if (result.success) references.push(result.data);
    else unsupported = true;
  }
  return {
    references: uniqueActionReferences(references),
    warnings: unsupported
      ? [
          "Some legacy references are unsupported and are not shown. Saving will replace them with this selection.",
        ]
      : [],
  };
}
