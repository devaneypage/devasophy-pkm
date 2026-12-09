import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  eq,
  getTableColumns,
  gt,
  inArray,
  type SQL,
} from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import type { AnyMySqlColumn, AnyMySqlTable } from "drizzle-orm/mysql-core";
import { z } from "zod";
import * as schema from "../drizzle/schema";
import {
  BACKUP_ATTACHMENT_WARNING,
  BACKUP_COLLECTIONS,
  BACKUP_COPY_WARNING,
  BACKUP_FORMAT,
  BACKUP_MAX_BYTES,
  BACKUP_MAX_RECORDS,
  BACKUP_PAGE_SIZE,
  BACKUP_VERSION,
  type BackupArchive,
  type BackupCollection,
  type BackupCounts,
  type BackupPreview,
  type BackupRestoreInput,
  type BackupRestoreResult,
} from "../shared/backup";

// No db.ts or environment import: callers inject their authenticated database handle.
export type BackupDatabase = MySql2Database<Record<string, unknown>>;
type Session = Pick<BackupDatabase, "select" | "insert" | "update">;
type Row = Record<string, unknown>;
type Collections = Record<BackupCollection, Row[]>;
const tables = Object.fromEntries(
  BACKUP_COLLECTIONS.map(name => [name, schema[name]])
) as unknown as Record<BackupCollection, AnyMySqlTable>;
const columns = Object.fromEntries(
  BACKUP_COLLECTIONS.map(name => [name, getTableColumns(tables[name])])
) as Record<BackupCollection, Record<string, AnyMySqlColumn>>;
const semanticTypes = {
  notebook: "notebookEntries",
  lexicon: "lexiconEntries",
  document: "documents",
} as const;
/** Only explicit typed references are rewritten; no interpretation of metadata/free text. */
const linkedTypes: Record<string, BackupCollection> = {
  ...semanticTypes,
  notebooks: "notebookEntries",
  notebookEntries: "notebookEntries",
  lexicons: "lexiconEntries",
  lexiconEntries: "lexiconEntries",
  documents: "documents",
  commonplace: "commonplaceEntries",
  commonplaceEntry: "commonplaceEntries",
  commonplaceEntries: "commonplaceEntries",
  book: "books",
  books: "books",
  idea: "ideas",
  ideas: "ideas",
  goal: "goals",
  goals: "goals",
  project: "projects",
  projects: "projects",
  task: "tasks",
  tasks: "tasks",
};
const directReferences: Partial<
  Record<BackupCollection, Record<string, BackupCollection>>
> = {
  taxonomyCategories: { areaId: "taxonomyAreas" },
  notebookEntries: { categoryId: "taxonomyCategories" },
  lexiconEntries: { categoryId: "taxonomyCategories" },
  documents: { categoryId: "taxonomyCategories" },
  goals: { categoryId: "taxonomyCategories", linkedProjectId: "projects" },
  projects: { categoryId: "taxonomyCategories" },
  tasks: {
    categoryId: "taxonomyCategories",
    projectId: "projects",
    linkedProjectId: "projects",
  },
  ideas: { categoryId: "taxonomyCategories", linkedGoalId: "goals" },
  commonplaceColumns: { boardId: "commonplaceBoards" },
  commonplaceEntries: {
    boardId: "commonplaceBoards",
    columnId: "commonplaceColumns",
  },
  entryTags: { tagId: "tags" },
};
const insertionOrder: BackupCollection[] = [
  "taxonomyAreas",
  "taxonomyCategories",
  "tags",
  "notebookEntries",
  "lexiconEntries",
  "documents",
  "books",
  "commonplaceBoards",
  "commonplaceColumns",
  "commonplaceEntries",
  "projects",
  "goals",
  "tasks",
  "ideas",
  "semanticLinks",
  "entryTags",
  "importHistory",
  "exportHistory",
  "workspaceFeatureFlags",
  "dashboardLayoutPreferences",
];
const dateSchema = z.iso.datetime({ offset: true });
function bad(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}
function requireUser(userId: number) {
  if (!Number.isInteger(userId) || userId < 1 || userId > 2_147_483_647)
    bad("An authenticated owner is required.");
}
function object(value: unknown, path: string): asserts value is Row {
  if (!value || typeof value !== "object" || Array.isArray(value))
    bad(`${path} must be an object.`);
}
function exactKeys(value: Row, keys: string[], path: string) {
  if (
    Object.keys(value).length !== keys.length ||
    keys.some(key => !Object.hasOwn(value, key)) ||
    Object.keys(value).some(key => !keys.includes(key))
  )
    bad(`${path} has missing or unknown fields.`);
}
function timestamp(value: unknown, path: string) {
  if (
    typeof value !== "string" ||
    !dateSchema.safeParse(value).success ||
    !Number.isFinite(Date.parse(value))
  )
    bad(`${path} must be a valid ISO timestamp with a timezone.`);
}
function jsonValue(value: unknown, path: string, depth = 0): void {
  if (depth > 64) bad(`${path} exceeds the JSON nesting limit (64).`);
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (Array.isArray(value)) {
    for (const item of value) jsonValue(item, path, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) jsonValue(item, path, depth + 1);
    return;
  }
  bad(`${path} must contain valid JSON values.`);
}
function scalar(value: unknown, col: AnyMySqlColumn, path: string) {
  if (value === null) {
    if (col.notNull) bad(`${path} cannot be null.`);
    return;
  }
  const details = col as AnyMySqlColumn & {
    length?: number;
    precision?: number;
    scale?: number;
    enumValues?: string[];
  };
  switch (col.dataType) {
    case "date": {
      timestamp(value, path);
      const fractional = /\.(\d+)/.exec(value as string)?.[1] ?? "";
      const precision = (col as AnyMySqlColumn & { fsp?: number }).fsp ?? 0;
      if (/[1-9]/.test(fractional.slice(precision)))
        bad(
          `${path} exceeds the timestamp column precision; refusing to truncate the date.`
        );
      break;
    }
    case "boolean":
      if (typeof value !== "boolean") bad(`${path} must be a boolean.`);
      break;
    case "number":
      if (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < -2_147_483_648 ||
        value > 2_147_483_647
      )
        bad(`${path} must be a signed 32-bit integer.`);
      if ((path.endsWith(".id") || path.endsWith("Id")) && value <= 0)
        bad(`${path} must be a positive record ID.`);
      break;
    case "string": {
      if (typeof value !== "string") bad(`${path} must be a string.`);
      if (
        details.length !== undefined &&
        Array.from(value).length > details.length
      )
        bad(`${path} exceeds its ${details.length}-character length limit.`);
      if (details.enumValues?.length && !details.enumValues.includes(value))
        bad(`${path} has an invalid enum value.`);
      if (
        col.columnType === "MySqlText" &&
        Buffer.byteLength(value, "utf8") > 65_535
      )
        bad(`${path} exceeds the TEXT column byte limit.`);
      if (col.columnType === "MySqlDecimal") {
        const match = /^-?(\d+)(?:\.(\d+))?$/.exec(value);
        const precision = details.precision ?? 10,
          scale = details.scale ?? 0;
        if (
          !match ||
          match[1].replace(/^0+(?=\d)/, "").length > precision - scale ||
          (match[2]?.length ?? 0) > scale
        )
          bad(`${path} is not a valid DECIMAL(${precision},${scale}) string.`);
      }
      if (
        (path.endsWith(".uuid") || path.endsWith(".zettelkastenId")) &&
        !value.trim()
      )
        bad(`${path} cannot be empty.`);
      break;
    }
    case "json":
      jsonValue(value, path);
      break;
    default:
      bad(`${path} uses an unsupported schema type.`);
  }
}
function linkedEntries(value: unknown, path: string): Row[] {
  if (value === null || value === "") return [];
  if (typeof value !== "string") bad(`${path} must be a JSON string.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    bad(`${path} has malformed JSON; ambiguous references cannot be restored.`);
  }
  if (!Array.isArray(parsed))
    bad(`${path} must contain a typed reference array.`);
  for (const ref of parsed) {
    object(ref, path);
    if (
      typeof ref.type !== "string" ||
      !Object.hasOwn(linkedTypes, ref.type) ||
      typeof ref.id !== "number" ||
      !Number.isInteger(ref.id) ||
      ref.id <= 0 ||
      ref.id > 2_147_483_647
    )
      bad(`${path} contains an ambiguous or unsupported typed reference.`);
    // Extra label/display metadata is opaque and remains unchanged. Conflicting
    // reference selectors are rejected rather than guessing which selector wins.
    if (
      [
        "entryId",
        "recordId",
        "entryType",
        "recordType",
        "module",
        "uuid",
        "zettelkastenId",
      ].some(key => Object.hasOwn(ref, key))
    )
      bad(`${path} contains ambiguous relationship selectors.`);
  }
  return parsed as Row[];
}
function countsFor(collections: Collections): BackupCounts {
  return Object.fromEntries(
    BACKUP_COLLECTIONS.map(name => [name, collections[name].length])
  ) as BackupCounts;
}
function validateGraph(collections: Collections) {
  const ids = Object.fromEntries(
    BACKUP_COLLECTIONS.map(name => [
      name,
      new Map(collections[name].map(row => [row.id, row])),
    ])
  ) as Record<BackupCollection, Map<unknown, Row>>;
  const requireRef = (target: BackupCollection, id: unknown, path: string) => {
    if (id !== null && !ids[target].has(id))
      bad(`${path} has a dangling or non-owned reference to ${target}.`);
  };
  for (const name of BACKUP_COLLECTIONS)
    for (const row of collections[name]) {
      for (const [field, target] of Object.entries(
        directReferences[name] ?? {}
      ))
        requireRef(target, row[field], `${name}#${row.id}.${field}`);
      if (name === "semanticLinks") {
        requireRef(
          semanticTypes[row.sourceType as keyof typeof semanticTypes],
          row.sourceId,
          `${name}#${row.id}.sourceId`
        );
        requireRef(
          semanticTypes[row.targetType as keyof typeof semanticTypes],
          row.targetId,
          `${name}#${row.id}.targetId`
        );
      }
      if (name === "entryTags")
        requireRef(
          semanticTypes[row.entryType as keyof typeof semanticTypes],
          row.entryId,
          `${name}#${row.id}.entryId`
        );
      if (Object.hasOwn(row, "linkedEntries"))
        for (const ref of linkedEntries(
          row.linkedEntries,
          `${name}#${row.id}.linkedEntries`
        ))
          requireRef(
            linkedTypes[ref.type as string],
            ref.id,
            `${name}#${row.id}.linkedEntries`
          );
      if (
        name === "commonplaceEntries" &&
        ids.commonplaceColumns.get(row.columnId)?.boardId !== row.boardId
      )
        bad(
          `commonplaceEntries#${row.id} has a board/column relationship mismatch.`
        );
    }
}
/** Strict validation is performed before any database call or write. */
export function parseBackup(json: string): BackupArchive {
  if (typeof json !== "string") bad("Backup must be a raw JSON string.");
  if (Buffer.byteLength(json, "utf8") > BACKUP_MAX_BYTES)
    bad("Backup exceeds the 20 MiB byte size limit.");
  let archive: unknown;
  try {
    archive = JSON.parse(json);
  } catch {
    bad("Backup is not valid JSON.");
  }
  object(archive, "Backup");
  exactKeys(
    archive,
    ["format", "version", "exportedAt", "collections"],
    "Backup"
  );
  if (archive.format !== BACKUP_FORMAT) bad("Unsupported backup format.");
  if (archive.version !== BACKUP_VERSION)
    bad("Unsupported backup version. Only version 1 is supported.");
  timestamp(archive.exportedAt, "exportedAt");
  object(archive.collections, "collections");
  exactKeys(archive.collections, [...BACKUP_COLLECTIONS], "collections");
  let total = 0;
  for (const name of BACKUP_COLLECTIONS) {
    const records = archive.collections[name];
    if (!Array.isArray(records)) bad(`${name} must be an array.`);
    total += records.length;
    if (total > BACKUP_MAX_RECORDS)
      bad(`Backup exceeds the ${BACKUP_MAX_RECORDS}-record limit.`);
    const ids = new Set<unknown>();
    const identifiers: Record<string, Set<string>> = {
      uuid: new Set(),
      zettelkastenId: new Set(),
    };
    const fields = Object.keys(columns[name]).filter(key => key !== "userId");
    for (const [index, row] of Array.from(records.entries())) {
      const path = `${name}[${index}]`;
      object(row, path);
      exactKeys(row, fields, path);
      for (const field of fields)
        scalar(row[field], columns[name][field], `${path}.${field}`);
      if (ids.has(row.id)) bad(`${name} has a duplicate record id.`);
      ids.add(row.id);
      for (const field of ["uuid", "zettelkastenId"])
        if (typeof row[field] === "string") {
          const value = (row[field] as string)
            .normalize("NFKC")
            .toLocaleLowerCase("en-US");
          if (identifiers[field].has(value))
            bad(`${name} has a duplicate ${field}.`);
          identifiers[field].add(value);
        }
      if (
        name === "dashboardLayoutPreferences" &&
        (!Array.isArray(row.panelOrder) ||
          row.panelOrder.some(value => typeof value !== "string"))
      )
        bad(`${path}.panelOrder must be an array of strings.`);
    }
  }
  if ((archive.collections.dashboardLayoutPreferences as Row[]).length > 1)
    bad("Only one dashboard preference record is allowed per owner.");
  validateGraph(archive.collections as Collections);
  return archive as unknown as BackupArchive;
}
export {
  BACKUP_MAX_BYTES,
  BACKUP_MAX_RECORDS,
  BACKUP_PAGE_SIZE,
  BACKUP_COLLECTIONS,
} from "../shared/backup";
export function backupChecksum(json: string): string {
  return createHash("sha256").update(json, "utf8").digest("hex");
}

async function readPages(
  tx: Session,
  name: BackupCollection,
  predicate: SQL,
  consume: (row: Row) => void
) {
  const table = tables[name];
  let after = 0;
  for (;;) {
    const rows = await tx
      .select()
      .from(table)
      .where(and(predicate, gt(columns[name].id, after)))
      .orderBy(asc(columns[name].id))
      .limit(BACKUP_PAGE_SIZE);
    for (const row of rows) {
      if (typeof row.id !== "number" || row.id <= after)
        bad(`Invalid or unordered ${name} source IDs.`);
      after = row.id;
      consume(row);
    }
    if (rows.length < BACKUP_PAGE_SIZE) return;
  }
}
/** A single consistent transaction; fail explicitly on caps or a non-closed graph. */
export async function exportBackup(
  db: BackupDatabase,
  userId: number
): Promise<BackupArchive> {
  requireUser(userId);
  return db.transaction(
    async tx => {
      const collections = Object.fromEntries(
        BACKUP_COLLECTIONS.map(name => [name, []])
      ) as unknown as Collections;
      let total = 0,
        approximateBytes = 0;
      const add = (name: BackupCollection, source: Row) => {
        const row: Row = {};
        for (const [field, col] of Object.entries(columns[name])) {
          if (field === "userId") continue;
          const value = source[field];
          row[field] =
            col.dataType === "date" && value instanceof Date
              ? value.toISOString()
              : value;
        }
        if (++total > BACKUP_MAX_RECORDS)
          bad(
            `Export exceeds the ${BACKUP_MAX_RECORDS}-record limit; no data was truncated.`
          );
        approximateBytes += Buffer.byteLength(JSON.stringify(row), "utf8") + 1;
        if (approximateBytes > BACKUP_MAX_BYTES)
          bad("Export exceeds the 20 MiB size limit; no data was truncated.");
        collections[name].push(row);
      };
      for (const name of BACKUP_COLLECTIONS)
        if (name !== "entryTags")
          await readPages(tx, name, eq(columns[name].userId, userId), row => {
            if (row.userId !== userId)
              bad(
                "Database returned a record outside the authenticated owner's scope."
              );
            add(name, row);
          });
      // Ownership is indirect: BOTH the tag and the typed entry must belong to this
      // snapshot. Query only owned tag IDs, then enforce endpoint ownership in memory.
      const ownedEntries = Object.fromEntries(
        Object.entries(semanticTypes).map(([type, name]) => [
          type,
          new Set(collections[name].map(row => row.id)),
        ])
      );
      const tagIds = collections.tags.map(row => row.id as number);
      for (let start = 0; start < tagIds.length; start += BACKUP_PAGE_SIZE)
        await readPages(
          tx,
          "entryTags",
          inArray(
            columns.entryTags.tagId,
            tagIds.slice(start, start + BACKUP_PAGE_SIZE)
          ),
          row => {
            if (ownedEntries[row.entryType as string]?.has(row.entryId))
              add("entryTags", row);
          }
        );
      collections.entryTags.sort((a, b) => (a.id as number) - (b.id as number));
      const archive = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        collections,
      };
      return parseBackup(JSON.stringify(archive));
    },
    {
      isolationLevel: "repeatable read",
      withConsistentSnapshot: true,
      accessMode: "read only",
    }
  );
}

type IdentifierField = "uuid" | "zettelkastenId";
const identifierFields: IdentifierField[] = ["uuid", "zettelkastenId"];
const identifierTables = (field: IdentifierField) =>
  BACKUP_COLLECTIONS.filter(name => columns[name][field]);
const normalizedIdentifier = (value: string) =>
  value.normalize("NFKC").toLocaleLowerCase("en-US");
interface ImportPlan {
  skips: Set<string>;
  identifiers: Record<IdentifierField, Set<string>>;
  reserved: Record<IdentifierField, Set<string>>;
  warnings: string[];
}
async function planImport(
  tx: Session,
  userId: number,
  collections: Collections
): Promise<ImportPlan> {
  const warnings = [BACKUP_COPY_WARNING, BACKUP_ATTACHMENT_WARNING];
  const skips = new Set<string>();
  const identifiers: Record<IdentifierField, Set<string>> = {
    uuid: new Set(),
    zettelkastenId: new Set(),
  };
  const reserved: Record<IdentifierField, Set<string>> = {
    uuid: new Set(),
    zettelkastenId: new Set(),
  };
  for (const field of identifierFields) {
    const values = Array.from(
      new Set(
        BACKUP_COLLECTIONS.flatMap(name =>
          collections[name].flatMap(row =>
            typeof row[field] === "string" ? [row[field] as string] : []
          )
        )
      )
    );
    reserved[field] = new Set(values.map(normalizedIdentifier));
    for (const name of identifierTables(field))
      for (let start = 0; start < values.length; start += BACKUP_PAGE_SIZE) {
        const chunk = values.slice(start, start + BACKUP_PAGE_SIZE);
        const rows = await tx
          .select({ value: columns[name][field] })
          .from(tables[name])
          .where(inArray(columns[name][field], chunk))
          .limit(BACKUP_PAGE_SIZE + 1);
        for (const row of rows)
          if (typeof row.value === "string")
            identifiers[field].add(normalizedIdentifier(row.value));
      }
    const seen = new Set(identifiers[field]);
    let collisions = 0;
    for (const name of insertionOrder)
      for (const row of collections[name])
        if (typeof row[field] === "string") {
          const value = normalizedIdentifier(row[field] as string);
          if (seen.has(value)) collisions++;
          seen.add(value);
        }
    if (collisions)
      warnings.push(
        `${collisions} ${field} identifier collision(s): new collision-safe identifiers will be assigned. Existing records are unchanged.`
      );
  }
  if (collections.dashboardLayoutPreferences.length) {
    const existing = await tx
      .select({ id: columns.dashboardLayoutPreferences.id })
      .from(tables.dashboardLayoutPreferences)
      .where(eq(columns.dashboardLayoutPreferences.userId, userId))
      .limit(1);
    if (existing.length) {
      for (const row of collections.dashboardLayoutPreferences)
        skips.add(`dashboardLayoutPreferences:${row.id}`);
      warnings.push(
        "Existing dashboard layout preference is kept; the imported preference will be skipped."
      );
    }
  }
  const flags = collections.workspaceFeatureFlags;
  const existingKeys = new Set<string>();
  for (let start = 0; start < flags.length; start += BACKUP_PAGE_SIZE) {
    const keys = Array.from(
      new Set(
        flags
          .slice(start, start + BACKUP_PAGE_SIZE)
          .map(row => row.flagKey as string)
      )
    );
    // No uniqueness constraint on flags: keyset pagination avoids silently missing
    // existing keys when a workspace contains duplicate historical rows.
    await readPages(
      tx,
      "workspaceFeatureFlags",
      and(
        eq(columns.workspaceFeatureFlags.userId, userId),
        inArray(columns.workspaceFeatureFlags.flagKey, keys)
      )!,
      row => {
        existingKeys.add(normalizedIdentifier(row.flagKey as string));
      }
    );
  }
  let flagSkips = 0;
  for (const row of flags) {
    const key = normalizedIdentifier(row.flagKey as string);
    if (existingKeys.has(key)) {
      skips.add(`workspaceFeatureFlags:${row.id}`);
      flagSkips++;
    } else existingKeys.add(key);
  }
  if (flagSkips)
    warnings.push(
      `${flagSkips} duplicate workspace feature flag(s) will be skipped; existing values are kept (or the first imported value is kept).`
    );
  if (
    BACKUP_COLLECTIONS.some(name =>
      collections[name].some(
        row => Object.hasOwn(row, "linkedEntries") && row.linkedEntries
      )
    )
  )
    warnings.push(
      "Explicit typed linkedEntries references are remapped. Free-text fields, URLs, and opaque JSON metadata are preserved verbatim and are not interpreted as relationships."
    );
  if (collections.importHistory.length || collections.exportHistory.length)
    warnings.push(
      "Ancillary import/export history is copied as historical data, including any external download URLs; it does not represent new downloads or replay old imports."
    );
  return { skips, identifiers, reserved, warnings };
}
export async function previewBackup(
  db: BackupDatabase,
  userId: number,
  json: string
): Promise<BackupPreview> {
  requireUser(userId);
  const archive = parseBackup(json),
    collections = archive.collections as unknown as Collections;
  const counts = countsFor(collections);
  return db.transaction(
    async tx => {
      const plan = await planImport(tx, userId, collections);
      return {
        counts,
        totalRecords: Object.values(counts).reduce(
          (sum, count) => sum + count,
          0
        ),
        warnings: plan.warnings,
        checksum: backupChecksum(json),
      };
    },
    {
      isolationLevel: "repeatable read",
      withConsistentSnapshot: true,
      accessMode: "read only",
    }
  );
}
async function availableIdentifier(
  tx: Session,
  field: IdentifierField,
  value: string
): Promise<boolean> {
  for (const name of identifierTables(field)) {
    const rows = await tx
      .select({ id: columns[name].id })
      .from(tables[name])
      .where(eq(columns[name][field], value))
      .limit(1);
    if (rows.length) return false;
  }
  return true;
}
async function assignIdentifier(
  tx: Session,
  field: IdentifierField,
  original: string,
  used: Set<string>,
  reserved: Set<string>
): Promise<string> {
  if (
    !used.has(normalizedIdentifier(original)) &&
    (await availableIdentifier(tx, field, original))
  ) {
    used.add(normalizedIdentifier(original));
    return original;
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const value = field === "uuid" ? randomUUID() : `import-${randomUUID()}`;
    if (
      !used.has(normalizedIdentifier(value)) &&
      !reserved.has(normalizedIdentifier(value)) &&
      (await availableIdentifier(tx, field, value))
    ) {
      used.add(normalizedIdentifier(value));
      return value;
    }
  }
  throw new TRPCError({
    code: "CONFLICT",
    message:
      "Could not allocate a collision-safe identifier. No records were restored.",
  });
}
/** Atomic additive copies; only newly inserted IDs are ever updated. */
export async function restoreBackup(
  db: BackupDatabase,
  userId: number,
  input: BackupRestoreInput
): Promise<BackupRestoreResult> {
  requireUser(userId);
  if (!input || input.confirmed !== true)
    bad("Explicit restore confirmation is required.");
  const archive = parseBackup(input.json),
    collections = archive.collections as unknown as Collections;
  if (
    typeof input.checksum !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.checksum) ||
    backupChecksum(input.json) !== input.checksum
  )
    bad(
      "The payload checksum does not match its preview. Preview this exact file again before restoring."
    );
  return db.transaction(
    async tx => {
      const plan = await planImport(tx, userId, collections);
      const counts = Object.fromEntries(
        BACKUP_COLLECTIONS.map(name => [name, 0])
      ) as BackupCounts;
      const maps = Object.fromEntries(
        BACKUP_COLLECTIONS.map(name => [name, new Map<number, number>()])
      ) as Record<BackupCollection, Map<number, number>>;
      const deferred: { name: BackupCollection; id: number; original: Row }[] =
        [];
      const mapRef = (
        target: BackupCollection,
        value: unknown
      ): number | null => {
        if (value === null) return null;
        const mapped = maps[target].get(value as number);
        if (!mapped) bad(`Restore dependency missing for ${target}#${value}.`);
        return mapped;
      };
      for (const name of insertionOrder)
        for (const original of collections[name]) {
          if (plan.skips.has(`${name}:${original.id}`)) continue;
          const row: Row = { ...original };
          delete row.id;
          if (name !== "entryTags") row.userId = userId;
          for (const [field, col] of Object.entries(columns[name]))
            if (col.dataType === "date" && row[field] !== null)
              row[field] = new Date(row[field] as string);
          for (const field of identifierFields)
            if (typeof row[field] === "string")
              row[field] = await assignIdentifier(
                tx,
                field,
                row[field] as string,
                plan.identifiers[field],
                plan.reserved[field]
              );
          for (const [field, target] of Object.entries(
            directReferences[name] ?? {}
          ))
            row[field] =
              name === "goals" && field === "linkedProjectId"
                ? null
                : mapRef(target, row[field]);
          if (name === "semanticLinks") {
            row.sourceId = mapRef(
              semanticTypes[row.sourceType as keyof typeof semanticTypes],
              row.sourceId
            );
            row.targetId = mapRef(
              semanticTypes[row.targetType as keyof typeof semanticTypes],
              row.targetId
            );
          }
          if (name === "entryTags")
            row.entryId = mapRef(
              semanticTypes[row.entryType as keyof typeof semanticTypes],
              row.entryId
            );
          // Defer all typed arrays, because any target can refer back to itself or a
          // later collection. Preserve null/empty string exactly when no array exists.
          if (
            Object.hasOwn(original, "linkedEntries") &&
            original.linkedEntries !== null &&
            original.linkedEntries !== ""
          )
            row.linkedEntries = "[]";
          const result = await tx
            .insert(tables[name])
            .values(row)
            .$returningId();
          const id = (result[0] as { id?: number } | undefined)?.id;
          if (!id || !Number.isSafeInteger(id))
            throw new Error(`Database did not return an inserted ${name} ID.`);
          maps[name].set(original.id as number, id);
          counts[name]++;
          if (
            name === "goals" ||
            (Object.hasOwn(original, "linkedEntries") &&
              original.linkedEntries !== null &&
              original.linkedEntries !== "")
          )
            deferred.push({ name, id, original });
        }
      for (const { name, id, original } of deferred) {
        const patch: Row = {};
        if (name === "goals")
          patch.linkedProjectId = mapRef("projects", original.linkedProjectId);
        if (
          Object.hasOwn(original, "linkedEntries") &&
          original.linkedEntries !== null &&
          original.linkedEntries !== ""
        )
          patch.linkedEntries = JSON.stringify(
            linkedEntries(original.linkedEntries, `${name}.linkedEntries`).map(
              ref => ({
                ...ref,
                id: mapRef(linkedTypes[ref.type as string], ref.id),
              })
            )
          );
        // Explicit timestamps override Drizzle's onUpdateNow and preserve history.
        if (Object.hasOwn(original, "updatedAt"))
          patch.updatedAt = new Date(original.updatedAt as string);
        await tx
          .update(tables[name])
          .set(patch)
          .where(
            and(eq(columns[name].id, id), eq(columns[name].userId, userId))
          );
      }
      return {
        restoredRecords: Object.values(counts).reduce(
          (sum, count) => sum + count,
          0
        ),
        counts,
        warnings: plan.warnings,
      };
    },
    { isolationLevel: "serializable", accessMode: "read write" }
  );
}
