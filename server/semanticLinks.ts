import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import {
  documents,
  lexiconEntries,
  notebookEntries,
  semanticLinks,
  type SemanticLink,
} from "../drizzle/schema";
import type { getDb } from "./db";
import type {
  SemanticLinkModule,
  SemanticLinkPerspective,
} from "../shared/linkSemantics";

// Keep database initialization out of this module so db.ts can delegate safely.
export type SemanticLinksDatabase = NonNullable<
  Awaited<ReturnType<typeof getDb>>
>;
type SemanticLinksSession = Pick<SemanticLinksDatabase, "select" | "insert">;

export const semanticLinkModuleSchema = z.enum([
  "notebook",
  "lexicon",
  "document",
]);
export const semanticLinkInputSchema = z.object({
  sourceType: semanticLinkModuleSchema,
  sourceId: z.number().int().positive(),
  targetType: semanticLinkModuleSchema,
  targetId: z.number().int().positive(),
  linkType: z.string().max(100).optional(),
});
export const semanticLinkRecordInputSchema = z.object({
  recordType: semanticLinkModuleSchema,
  recordId: z.number().int().positive(),
});
export type CreateSemanticLinkInput = z.infer<typeof semanticLinkInputSchema>;

export interface SemanticLinkOppositeEndpoint {
  type: SemanticLinkModule;
  id: number;
  title: string | null;
  href: string | null;
  available: boolean;
}

export type RecordSemanticLink = SemanticLink & {
  perspective: SemanticLinkPerspective;
  opposite: SemanticLinkOppositeEndpoint;
};

const moduleTables = {
  notebook: notebookEntries,
  lexicon: lexiconEntries,
  document: documents,
} as const;

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid semantic link input.",
      cause: result.error,
    });
  }
  return result.data;
}

async function requireOwnedEndpoint(
  db: SemanticLinksSession,
  userId: number,
  module: SemanticLinkModule,
  id: number,
  lock = false
): Promise<void> {
  const table = moduleTables[module];
  const query = db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.userId, userId), eq(table.id, id)))
    .limit(1);
  const rows = await (lock ? query.for("update") : query);
  // Missing and foreign IDs intentionally have the same response.
  if (rows.length === 0) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Semantic link record not found.",
    });
  }
}

export async function createOwnedSemanticLink(
  db: SemanticLinksDatabase,
  userId: number,
  input: CreateSemanticLinkInput
) {
  const link = validate(semanticLinkInputSchema, input);
  return db.transaction(async tx => {
    const endpoints = [
      { module: link.sourceType, id: link.sourceId },
      { module: link.targetType, id: link.targetId },
    ].sort(
      (left, right) =>
        left.module.localeCompare(right.module) || left.id - right.id
    );
    // Consistent lock order avoids opposite-direction creates deadlocking each other.
    let previousKey: string | undefined;
    for (const endpoint of endpoints) {
      const key = `${endpoint.module}:${endpoint.id}`;
      if (key !== previousKey) {
        await requireOwnedEndpoint(
          tx,
          userId,
          endpoint.module,
          endpoint.id,
          true
        );
      }
      previousKey = key;
    }
    // Preserve direction and raw custom linkType; never insert an implicit reverse edge.
    return tx.insert(semanticLinks).values({ ...link, userId });
  });
}

type AvailableEndpoint = { title: string; href: string };
async function hydrateOppositeEndpoints(
  db: SemanticLinksSession,
  userId: number,
  module: SemanticLinkModule,
  ids: number[]
): Promise<Map<number, AvailableEndpoint>> {
  if (ids.length === 0) return new Map();
  if (module === "notebook") {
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
          eq(notebookEntries.userId, userId),
          inArray(notebookEntries.id, ids)
        )
      );
    return new Map(
      rows.map(row => [
        row.id,
        {
          title: row.author
            ? `${row.author}${row.work ? ` — ${row.work}` : ""}`
            : row.work || row.text.slice(0, 120) || "Notebook entry",
          href: `/notebook/${row.id}`,
        },
      ])
    );
  }
  if (module === "lexicon") {
    const rows = await db
      .select({ id: lexiconEntries.id, term: lexiconEntries.term })
      .from(lexiconEntries)
      .where(
        and(eq(lexiconEntries.userId, userId), inArray(lexiconEntries.id, ids))
      );
    return new Map(
      rows.map(row => [row.id, { title: row.term, href: `/lexicon/${row.id}` }])
    );
  }
  const rows = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(and(eq(documents.userId, userId), inArray(documents.id, ids)));
  return new Map(
    rows.map(row => [
      row.id,
      { title: row.title, href: `/documents?documentId=${row.id}` },
    ])
  );
}

export async function getRecordSemanticLinks(
  db: SemanticLinksDatabase,
  userId: number,
  module: SemanticLinkModule,
  id: number
): Promise<RecordSemanticLink[]> {
  const record = validate(semanticLinkRecordInputSchema, {
    recordType: module,
    recordId: id,
  });
  await requireOwnedEndpoint(db, userId, record.recordType, record.recordId);
  const links = await db
    .select()
    .from(semanticLinks)
    .where(
      and(
        eq(semanticLinks.userId, userId),
        or(
          and(
            eq(semanticLinks.sourceType, module),
            eq(semanticLinks.sourceId, id)
          ),
          and(
            eq(semanticLinks.targetType, module),
            eq(semanticLinks.targetId, id)
          )
        )
      )
    )
    .orderBy(desc(semanticLinks.createdAt), desc(semanticLinks.id));
  if (links.length === 0) return [];

  const perspectives = links.map(link => {
    const perspective: SemanticLinkPerspective =
      link.sourceType === module && link.sourceId === id
        ? "outgoing"
        : "incoming";
    return {
      link,
      perspective,
      oppositeType:
        perspective === "outgoing" ? link.targetType : link.sourceType,
      oppositeId: perspective === "outgoing" ? link.targetId : link.sourceId,
    };
  });
  const modules = semanticLinkModuleSchema.options;
  const hydrated = await Promise.all(
    modules.map(async oppositeType => {
      const ids = Array.from(
        new Set(
          perspectives
            .filter(link => link.oppositeType === oppositeType)
            .map(link => link.oppositeId)
        )
      );
      return [
        oppositeType,
        await hydrateOppositeEndpoints(db, userId, oppositeType, ids),
      ] as const;
    })
  );
  const endpointMaps = new Map(hydrated);
  return perspectives.map(({ link, perspective, oppositeType, oppositeId }) => {
    const endpoint = endpointMaps.get(oppositeType)?.get(oppositeId);
    return {
      ...link,
      perspective,
      opposite: {
        type: oppositeType,
        id: oppositeId,
        title: endpoint?.title ?? null,
        href: endpoint?.href ?? null,
        available: Boolean(endpoint),
      },
    };
  });
}
