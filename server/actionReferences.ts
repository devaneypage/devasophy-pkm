import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, like, or } from "drizzle-orm";
import { z } from "zod";
import {
  projects,
  tasks,
  notebookEntries,
  lexiconEntries,
  documents,
} from "../drizzle/schema";
import type { getDb } from "./db";
import {
  ACTION_REFERENCE_SEARCH_LIMIT,
  actionReferenceHref,
  actionReferenceTypeSchema,
  actionReferencesSearchInputSchema,
  actionReferencesRecordInputSchema,
  actionReferencesSetInputSchema,
  parseStoredActionReferences,
  uniqueActionReferences,
  type ActionReferenceCandidate,
  type ActionReferenceType,
  type ActionReferencesSearchInput,
  type ActionReferencesRecordInput,
  type ActionReferencesSetInput,
  type HydratedActionReference,
} from "../shared/actionReferences";

// Type-only import: parent supplies getDb() through its protected router. Tests cannot initialize a DB.
export type ActionReferencesDatabase = NonNullable<
  Awaited<ReturnType<typeof getDb>>
>;
type Session = Pick<ActionReferencesDatabase, "select" | "update">;
const actionTables = { project: projects, task: tasks } as const;
const referenceTables = {
  notebook: notebookEntries,
  lexicon: lexiconEntries,
  document: documents,
} as const;
function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid knowledge reference input.",
      cause: parsed.error,
    });
  return parsed.data;
}
async function ownedAnchor(
  db: Session,
  userId: number,
  input: ActionReferencesRecordInput,
  lock = false
) {
  const table = actionTables[input.recordType];
  const query = db
    .select({ id: table.id, linkedEntries: table.linkedEntries })
    .from(table)
    .where(and(eq(table.userId, userId), eq(table.id, input.recordId)))
    .limit(1);
  const [row] = await (lock ? query.for("update") : query);
  if (!row)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Action record not found.",
    });
  return row;
}
async function candidates(
  db: Session,
  userId: number,
  type: ActionReferenceType,
  input: { query?: string; ids?: number[] },
  limit: number
): Promise<ActionReferenceCandidate[]> {
  const table = referenceTables[type];
  const ownerCondition = eq(table.userId, userId);
  const idCondition = input.ids ? inArray(table.id, input.ids) : undefined;
  const pattern = `%${(input.query ?? "").replace(/[\\%_]/g, "\\$&")}%`;
  if (type === "notebook") {
    const rows = await db
      .select({
        id: notebookEntries.id,
        text: notebookEntries.text,
        author: notebookEntries.author,
        work: notebookEntries.work,
      })
      .from(notebookEntries)
      .where(
        and(
          ownerCondition,
          idCondition,
          input.query !== undefined
            ? or(
                like(notebookEntries.text, pattern),
                like(notebookEntries.author, pattern),
                like(notebookEntries.work, pattern)
              )
            : undefined
        )
      )
      .orderBy(asc(notebookEntries.id))
      .limit(limit);
    return rows.map(row => ({
      type,
      id: row.id,
      title: row.author
        ? `${row.author}${row.work ? ` — ${row.work}` : ""}`
        : row.work || row.text.slice(0, 120) || "Notebook entry",
      href: actionReferenceHref({ type, id: row.id }),
      available: true,
    }));
  }
  if (type === "lexicon") {
    const rows = await db
      .select({ id: lexiconEntries.id, title: lexiconEntries.term })
      .from(lexiconEntries)
      .where(
        and(
          ownerCondition,
          idCondition,
          input.query !== undefined
            ? like(lexiconEntries.term, pattern)
            : undefined
        )
      )
      .orderBy(asc(lexiconEntries.id))
      .limit(limit);
    return rows.map(row => ({
      ...row,
      type,
      href: actionReferenceHref({ type, id: row.id }),
      available: true,
    }));
  }
  const rows = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(
      and(
        ownerCondition,
        idCondition,
        input.query !== undefined ? like(documents.title, pattern) : undefined
      )
    )
    .orderBy(asc(documents.id))
    .limit(limit);
  return rows.map(row => ({
    ...row,
    type,
    href: actionReferenceHref({ type, id: row.id }),
    available: true,
  }));
}
export async function searchOwnedActionReferences(
  db: ActionReferencesDatabase,
  userId: number,
  raw: ActionReferencesSearchInput
): Promise<ActionReferenceCandidate[]> {
  const input = validate(actionReferencesSearchInputSchema, raw);
  if (!input.query) return [];
  const result = await Promise.all(
    (input.type ? [input.type] : actionReferenceTypeSchema.options).map(type =>
      candidates(
        db,
        userId,
        type,
        { query: input.query },
        ACTION_REFERENCE_SEARCH_LIMIT
      )
    )
  );
  return result.flat().slice(0, ACTION_REFERENCE_SEARCH_LIMIT);
}
export async function getOwnedActionReferences(
  db: ActionReferencesDatabase,
  userId: number,
  raw: ActionReferencesRecordInput
): Promise<{ references: HydratedActionReference[]; warnings: string[] }> {
  const input = validate(actionReferencesRecordInputSchema, raw);
  const row = await ownedAnchor(db, userId, input);
  const stored = parseStoredActionReferences(row.linkedEntries);
  const available = new Map<string, ActionReferenceCandidate>();
  for (const type of actionReferenceTypeSchema.options) {
    const ids = stored.references
      .filter(ref => ref.type === type)
      .map(ref => ref.id);
    if (!ids.length) continue;
    for (const candidate of await candidates(
      db,
      userId,
      type,
      { ids },
      ids.length
    ))
      available.set(`${type}:${candidate.id}`, candidate);
  }
  return {
    references: stored.references.map(
      ref =>
        available.get(`${ref.type}:${ref.id}`) ?? {
          ...ref,
          title: null,
          href: null,
          available: false,
        }
    ),
    warnings: stored.warnings,
  };
}
export async function setOwnedActionReferences(
  db: ActionReferencesDatabase,
  userId: number,
  raw: ActionReferencesSetInput
) {
  const input = validate(actionReferencesSetInputSchema, raw);
  const references = uniqueActionReferences(input.references);
  return db.transaction(async tx => {
    await ownedAnchor(tx, userId, input, true);
    // Stable module/ID lock ordering. Validate all refs before the only write.
    for (const ref of [...references].sort(
      (a, b) => a.type.localeCompare(b.type) || a.id - b.id
    )) {
      const table = referenceTables[ref.type];
      const [row] = await tx
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.userId, userId), eq(table.id, ref.id)))
        .limit(1)
        .for("update");
      if (!row)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Knowledge reference not found or unavailable.",
        });
    }
    const table = actionTables[input.recordType];
    await tx
      .update(table)
      .set({ linkedEntries: JSON.stringify(references), updatedAt: new Date() })
      .where(and(eq(table.userId, userId), eq(table.id, input.recordId)));
    return { references };
  });
}
