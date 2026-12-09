import { afterEach, describe, expect, it, vi } from "vitest";
import * as crypto from "node:crypto";
import { getTableColumns, getTableName, SQL, Column } from "drizzle-orm";
import * as schema from "../drizzle/schema";
import {
  BACKUP_COLLECTIONS,
  BACKUP_MAX_BYTES,
  BACKUP_MAX_RECORDS,
  type BackupArchive,
} from "../shared/backup";
import {
  exportBackup,
  parseBackup,
  previewBackup,
  restoreBackup,
  type BackupDatabase,
} from "./backup";

vi.mock("node:crypto", async importOriginal => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

// Tests exercise the real service and real Drizzle SQL conditions with an in-memory
// query-builder double. Never import db.ts, initialize mysql2, or read environment.
type Row = Record<string, any>;
const tables = Object.fromEntries(
  Object.entries(schema).filter(([, value]) => {
    try {
      return !!getTableName(value as any);
    } catch {
      return false;
    }
  })
);
function evaluate(value: any, row: Row): any {
  if (value instanceof Column) {
    const field = Object.entries(getTableColumns(value.table)).find(
      ([, column]) => column === value
    )?.[0];
    return row[field ?? value.name];
  }
  if (value?.constructor?.name === "Param") return value.value;
  if (!(value instanceof SQL)) return value;
  const chunks = value.queryChunks;
  const text = chunks
    .filter((c: any) => c?.constructor?.name === "StringChunk")
    .map((c: any) => c.value.join(""))
    .join("")
    .trim();
  const operands = chunks.filter(
    (c: any) => c?.constructor?.name !== "StringChunk"
  );
  if (text === "=")
    return evaluate(operands[0], row) === evaluate(operands[1], row);
  if (text === ">")
    return evaluate(operands[0], row) > evaluate(operands[1], row);
  if (text === "and" || text.includes(" and "))
    return operands.every((v: any) => evaluate(v, row));
  if (text === "or" || text.includes(" or "))
    return operands.some((v: any) => evaluate(v, row));
  if (text.startsWith("in"))
    return operands[1].some(
      (v: any) => evaluate(v, row) === evaluate(operands[0], row)
    );
  if (operands.length === 1) return evaluate(operands[0], row);
  throw new Error(`Unmocked SQL: ${text}`);
}
function mockDb(initial: Record<string, Row[]> = {}) {
  const state: Record<string, Row[]> = structuredClone(initial);
  const reads: { table: string; limit: number; predicate: any }[] = [];
  const writes: { table: string; row: Row; kind: string }[] = [];
  let failOn = "";
  const key = (table: any) =>
    Object.keys(tables).find(k => tables[k] === table)!;
  const api: any = {
    select: vi.fn((fields?: Record<string, any>) => {
      let name: string,
        predicate: any,
        limit = Infinity;
      const query: any = {
        from(table: any) {
          name = key(table);
          return query;
        },
        where(filter: any) {
          predicate = filter;
          return query;
        },
        orderBy() {
          return query;
        },
        limit(count: number) {
          limit = count;
          return query;
        },
        for() {
          return query;
        },
        then(resolve: any, reject: any) {
          try {
            reads.push({ table: name, limit, predicate });
            let rows = (state[name] ?? [])
              .filter(row => !predicate || evaluate(predicate, row))
              .sort((a, b) => a.id - b.id)
              .slice(0, limit);
            if (fields)
              rows = rows.map(row =>
                Object.fromEntries(
                  Object.entries(fields).map(([field, col]) => [
                    field,
                    evaluate(col, row),
                  ])
                )
              );
            return Promise.resolve(structuredClone(rows)).then(resolve, reject);
          } catch (error) {
            return Promise.reject(error).then(resolve, reject);
          }
        },
      };
      return query;
    }),
    insert: vi.fn((table: any) => ({
      values(row: Row) {
        return {
          async $returningId() {
            const name = key(table);
            if (name === failOn) throw new Error("Synthetic insert failure");
            const id =
              Math.max(1000, ...(state[name] ?? []).map(r => r.id)) + 1;
            const inserted = { ...structuredClone(row), id };
            (state[name] ??= []).push(inserted);
            writes.push({ table: name, row: inserted, kind: "insert" });
            return [{ id }];
          },
        };
      },
    })),
    update: vi.fn((table: any) => ({
      set(values: Row) {
        return {
          async where(predicate: any) {
            const name = key(table);
            for (const row of state[name] ?? [])
              if (evaluate(predicate, row)) {
                Object.assign(row, structuredClone(values));
                writes.push({ table: name, row: { ...row }, kind: "update" });
              }
          },
        };
      },
    })),
    transaction: vi.fn(async (callback: any, _config: any) => {
      const before = structuredClone(state);
      try {
        return await callback(api);
      } catch (error) {
        Object.keys(state).forEach(k => delete state[k]);
        Object.assign(state, before);
        throw error;
      }
    }),
  };
  return {
    db: api as BackupDatabase,
    state,
    reads,
    writes,
    fail(table: string) {
      failOn = table;
    },
  };
}
const time = "2026-12-01T12:34:56.000Z";
function fixture(): BackupArchive {
  const collections: any = {};
  for (const name of BACKUP_COLLECTIONS) {
    const columns = getTableColumns((schema as any)[name]);
    const row: Row = {};
    for (const [field, col] of Object.entries(columns) as [string, any][]) {
      if (field === "userId") continue;
      if (field === "id") row[field] = 7;
      else if (col.dataType === "date") row[field] = col.notNull ? time : null;
      else if (col.dataType === "boolean") row[field] = false;
      else if (col.dataType === "number") row[field] = col.notNull ? 7 : null;
      else if (col.dataType === "json")
        row[field] =
          field === "panelOrder"
            ? ["ideas", "goals"]
            : {
                nested: ["opaque", { id: 7 }],
                attachment: "https://example.test/file.pdf",
              };
      else if (col.enumValues?.length) row[field] = col.enumValues[0];
      else if (field === "uuid" || field === "zettelkastenId")
        row[field] = `${name}-${field}`;
      else if (col.columnType === "MySqlDecimal") row[field] = "4.5";
      else
        row[field] = col.notNull
          ? `${field}-value`.slice(0, col.length ?? 100)
          : null;
    }
    collections[name] = [row];
  }
  collections.taxonomyCategories[0].areaId = 7;
  for (const name of [
    "notebookEntries",
    "lexiconEntries",
    "documents",
    "goals",
    "projects",
    "tasks",
    "ideas",
  ])
    collections[name][0].categoryId = 7;
  collections.goals[0].linkedProjectId = 7;
  collections.ideas[0].linkedGoalId = 7;
  collections.tasks[0].projectId = 7;
  collections.tasks[0].linkedProjectId = 7;
  const refs = [
    "notebook",
    "lexicon",
    "documents",
    "commonplace",
    "books",
    "ideas",
    "goals",
    "projects",
    "tasks",
  ].map(type => ({ type, id: 7, label: `opaque-${type}-7` }));
  for (const name of ["projects", "tasks", "ideas"])
    collections[name][0].linkedEntries = JSON.stringify(refs);
  collections.commonplaceEntries[0].isArchived = true;
  collections.entryTags[0].entryType = "notebook";
  collections.semanticLinks[0].sourceType = "notebook";
  collections.semanticLinks[0].targetType = "document";
  collections.books[0].notes =
    "Raw text id:7 and {type:document,id:7} must not change";
  return { format: "devanomy-pkm", version: 1, exportedAt: time, collections };
}
function ownedRows(archive = fixture(), userId = 1) {
  return Object.fromEntries(
    BACKUP_COLLECTIONS.map(name => [
      name,
      archive.collections[name].map(row => {
        const item: Row = structuredClone(row);
        if (name !== "entryTags") item.userId = userId;
        for (const [field, col] of Object.entries(
          getTableColumns((schema as any)[name])
        ) as [string, any][])
          if (col.dataType === "date" && item[field] !== null)
            item[field] = new Date(item[field]);
        return item;
      }),
    ])
  );
}
async function restore(mock: ReturnType<typeof mockDb>, archive = fixture()) {
  const json = JSON.stringify(archive);
  const preview = await previewBackup(mock.db, 2, json);
  return restoreBackup(mock.db, 2, {
    json,
    checksum: preview.checksum,
    confirmed: true,
  });
}

describe("complete source-data backup service", () => {
  afterEach(async () => {
    const actual =
      await vi.importActual<typeof import("node:crypto")>("node:crypto");
    vi.mocked(crypto.randomUUID)
      .mockReset()
      .mockImplementation(actual.randomUUID);
  });
  it("covers every persisted source collection and excludes auth/search data", () => {
    expect(BACKUP_COLLECTIONS).toHaveLength(20);
    const persisted = Object.keys(tables)
      .filter(name => !["users", "searchIndex"].includes(name))
      .sort();
    expect([...BACKUP_COLLECTIONS].sort()).toEqual(persisted);
  });
  it("exports all columns and archived data in a bounded consistent owner-only snapshot", async () => {
    const initial = ownedRows();
    initial.notebookEntries.push({
      ...initial.notebookEntries[0],
      id: 88,
      userId: 99,
      text: "SECRET",
    });
    initial.tags.push({ ...initial.tags[0], id: 88, userId: 99 });
    initial.entryTags.push(
      { ...initial.entryTags[0], id: 88, tagId: 88, entryId: 88 },
      { ...initial.entryTags[0], id: 89, entryId: 88 }
    );
    const mock = mockDb(initial);
    const archive = await exportBackup(mock.db, 1);
    expect(archive.collections).toEqual(fixture().collections);
    expect(JSON.stringify(archive)).not.toContain("SECRET");
    expect(JSON.stringify(archive)).not.toContain('"userId"');
    expect(mock.reads.every(read => Number.isFinite(read.limit))).toBe(true);
    expect(mock.db.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        isolationLevel: "repeatable read",
        withConsistentSnapshot: true,
        accessMode: "read only",
      })
    );
    expect(mock.writes).toHaveLength(0);
  });
  it("previews read-only counts, checksum and repeated-copy semantics", async () => {
    const mock = mockDb();
    const json = JSON.stringify(fixture());
    const preview = await previewBackup(mock.db, 2, json);
    expect(preview.totalRecords).toBe(20);
    expect(Object.values(preview.counts)).toEqual(Array(20).fill(1));
    expect(preview.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(preview.warnings.join(" ")).toMatch(/copies|copy/);
    expect(preview.warnings.join(" ")).toMatch(/external|attachment/i);
    expect(mock.writes).toHaveLength(0);
  });
  it("round-trips every source field and remaps the complete imported graph including cycles", async () => {
    const mock = mockDb();
    const result = await restore(mock);
    expect(result.restoredRecords).toBe(20);
    const restored = await exportBackup(mock.db, 2);
    for (const name of BACKUP_COLLECTIONS) {
      expect(restored.collections[name][0].id).toBe(1001);
      expect(mock.state[name][0].userId).toBe(
        name === "entryTags" ? undefined : 2
      );
    }
    expect(mock.state.commonplaceEntries[0]).toMatchObject({
      boardId: 1001,
      columnId: 1001,
      isArchived: true,
    });
    expect(mock.state.commonplaceEntries[0].metadata).toEqual(
      fixture().collections.commonplaceEntries[0].metadata
    );
    expect(mock.state.semanticLinks[0]).toMatchObject({
      sourceId: 1001,
      targetId: 1001,
    });
    expect(mock.state.entryTags[0]).toMatchObject({
      entryId: 1001,
      tagId: 1001,
    });
    expect(mock.state.tasks[0]).toMatchObject({
      projectId: 1001,
      linkedProjectId: 1001,
    });
    expect(mock.state.goals[0].linkedProjectId).toBe(1001);
    expect(mock.state.ideas[0].linkedGoalId).toBe(1001);
    expect(
      JSON.parse(mock.state.projects[0].linkedEntries).every(
        (ref: Row) => ref.id === 1001
      )
    ).toBe(true);
    expect(JSON.parse(mock.state.projects[0].linkedEntries)[0].label).toBe(
      "opaque-notebook-7"
    );
    expect(mock.state.books[0].notes).toBe(
      fixture().collections.books[0].notes
    );
    expect(mock.state.documents[0].createdAt).toEqual(new Date(time));
    expect(mock.state.goals[0].updatedAt).toEqual(new Date(time));
    const expected = fixture();
    for (const name of BACKUP_COLLECTIONS) {
      const row: Row = expected.collections[name][0];
      for (const [field, value] of Object.entries(row))
        if (
          field === "id" ||
          (field.endsWith("Id") && typeof value === "number")
        )
          row[field] = 1001;
      if (typeof row.linkedEntries === "string")
        row.linkedEntries = JSON.stringify(
          JSON.parse(row.linkedEntries).map((ref: Row) => ({
            ...ref,
            id: 1001,
          }))
        );
    }
    expect(restored.collections).toEqual(expected.collections);
  });
  it("keeps existing records and globally remaps colliding identifiers, with explicit preference skips", async () => {
    const initial = ownedRows(fixture(), 2);
    const before = structuredClone(initial);
    const mock = mockDb(initial);
    const preview = await previewBackup(mock.db, 2, JSON.stringify(fixture()));
    expect(preview.warnings.join(" ")).toMatch(/collision|identifier/i);
    expect(preview.warnings.join(" ")).toMatch(/skip|kept/i);
    const result = await restore(mock);
    expect(result.restoredRecords).toBe(18);
    for (const name of BACKUP_COLLECTIONS)
      expect(mock.state[name][0]).toEqual(before[name][0]);
    expect(mock.state.notebookEntries[1].uuid).not.toBe(
      before.notebookEntries[0].uuid
    );
    expect(mock.state.notebookEntries[1].zettelkastenId).not.toBe(
      before.notebookEntries[0].zettelkastenId
    );
    expect(mock.state.dashboardLayoutPreferences).toHaveLength(1);
    expect(mock.state.workspaceFeatureFlags).toHaveLength(1);
    await restore(mock);
    expect(mock.state.notebookEntries).toHaveLength(3);
    expect(new Set(mock.state.notebookEntries.map(r => r.uuid)).size).toBe(3);
  });
  it("retains globally available identifiers but remaps cross-table and other-owner collisions", async () => {
    const initial = ownedRows(fixture(), 99);
    initial.documents[0].uuid = initial.notebookEntries[0].uuid;
    initial.notebookEntries = [];
    const mock = mockDb(initial);
    await restore(mock);
    expect(mock.state.notebookEntries[0].uuid).not.toBe(
      fixture().collections.notebookEntries[0].uuid
    );
    expect(mock.state.notebookEntries[0].zettelkastenId).toBe(
      fixture().collections.notebookEntries[0].zettelkastenId
    );
    expect(mock.state.documents[0].userId).toBe(99);
  });
  it("remaps each relationship to the correct target table when all new table IDs differ", async () => {
    const initial = ownedRows(fixture(), 99);
    BACKUP_COLLECTIONS.forEach(
      (name, index) => (initial[name][0].id = 2000 + index)
    );
    const mock = mockDb(initial);
    await restore(mock);
    const imported = Object.fromEntries(
      BACKUP_COLLECTIONS.map(name => [name, mock.state[name][1]])
    );
    expect(imported.taxonomyCategories.areaId).toBe(imported.taxonomyAreas.id);
    for (const name of [
      "notebookEntries",
      "lexiconEntries",
      "documents",
      "goals",
      "projects",
      "tasks",
      "ideas",
    ])
      expect(imported[name].categoryId).toBe(imported.taxonomyCategories.id);
    expect(imported.goals.linkedProjectId).toBe(imported.projects.id);
    expect(imported.ideas.linkedGoalId).toBe(imported.goals.id);
    expect(imported.tasks.projectId).toBe(imported.projects.id);
    expect(imported.tasks.linkedProjectId).toBe(imported.projects.id);
    expect(imported.commonplaceColumns.boardId).toBe(
      imported.commonplaceBoards.id
    );
    expect(imported.commonplaceEntries.boardId).toBe(
      imported.commonplaceBoards.id
    );
    expect(imported.commonplaceEntries.columnId).toBe(
      imported.commonplaceColumns.id
    );
    expect(imported.semanticLinks.sourceId).toBe(imported.notebookEntries.id);
    expect(imported.semanticLinks.targetId).toBe(imported.documents.id);
    expect(imported.entryTags.entryId).toBe(imported.notebookEntries.id);
    expect(imported.entryTags.tagId).toBe(imported.tags.id);
    const refTargets = [
      "notebookEntries",
      "lexiconEntries",
      "documents",
      "commonplaceEntries",
      "books",
      "ideas",
      "goals",
      "projects",
      "tasks",
    ];
    for (const name of ["projects", "tasks", "ideas"])
      JSON.parse(imported[name].linkedEntries).forEach(
        (ref: Row, index: number) =>
          expect(ref.id).toBe(imported[refTargets[index]].id)
      );
    expect(
      mock.writes
        .filter(write => write.kind === "update")
        .every(write => write.row.id > 2000 && write.row.userId === 2)
    ).toBe(true);
  });
  it("never gives a generated collision replacement an identifier reserved for a later imported row", async () => {
    const archive = fixture();
    const reserved = "11111111-1111-4111-8111-111111111111";
    archive.collections.documents[0].uuid = reserved;
    const mock = mockDb({ notebookEntries: ownedRows().notebookEntries });
    vi.mocked(crypto.randomUUID)
      .mockReturnValueOnce(reserved)
      .mockReturnValue("22222222-2222-4222-8222-222222222222");
    await restore(mock, archive);
    expect(mock.state.documents[0].uuid).toBe(reserved);
    expect(mock.state.notebookEntries[1].uuid).not.toBe(reserved);
  });
  it("handles multiple pages of source rows and indirectly owned entry tags without omissions", async () => {
    const initial = ownedRows();
    initial.books = Array.from({ length: 1003 }, (_, i) => ({
      ...initial.books[0],
      id: i + 1,
    }));
    initial.tags = Array.from({ length: 503 }, (_, i) => ({
      ...initial.tags[0],
      id: i + 1,
    }));
    initial.entryTags = Array.from({ length: 1003 }, (_, i) => ({
      ...initial.entryTags[0],
      id: i + 1,
      tagId: (i % 503) + 1,
    }));
    const mock = mockDb(initial);
    const archive = await exportBackup(mock.db, 1);
    expect(archive.collections.books).toHaveLength(1003);
    expect(archive.collections.entryTags).toHaveLength(1003);
    expect(new Set(archive.collections.entryTags.map(row => row.id)).size).toBe(
      1003
    );
    expect(mock.reads.filter(read => read.table === "books")).toHaveLength(3);
  });
  it("reports duplicate imported flags and skips only later copies", async () => {
    const archive = fixture();
    archive.collections.workspaceFeatureFlags.push({
      ...archive.collections.workspaceFeatureFlags[0],
      id: 8,
      enabled: true,
    });
    const mock = mockDb();
    const result = await restore(mock, archive);
    expect(result.restoredRecords).toBe(20);
    expect(result.counts.workspaceFeatureFlags).toBe(1);
    expect(result.warnings.join(" ")).toMatch(
      /duplicate workspace feature flag/
    );
    expect(mock.state.workspaceFeatureFlags[0].enabled).toBe(false);
  });
  it("requires explicit confirmation and exact preview payload checksum before any DB operation", async () => {
    const mock = mockDb();
    const json = JSON.stringify(fixture());
    await expect(
      restoreBackup(mock.db, 2, {
        json,
        checksum: "0".repeat(64),
        confirmed: false,
      } as any)
    ).rejects.toThrow(/confirm/i);
    const preview = await previewBackup(mock.db, 2, json);
    vi.mocked(mock.db.transaction).mockClear();
    await expect(
      restoreBackup(mock.db, 2, {
        json: json + " ",
        checksum: preview.checksum,
        confirmed: true,
      })
    ).rejects.toThrow(/checksum|preview/i);
    expect(mock.db.transaction).not.toHaveBeenCalled();
  });
  it.each([
    ["invalid JSON", (a: any) => "{"],
    ["version", (a: any) => ({ ...a, version: 2 })],
    ["format", (a: any) => ({ ...a, format: "other" })],
    [
      "unknown collection",
      (a: any) => ({ ...a, collections: { ...a.collections, users: [] } }),
    ],
    [
      "missing collection",
      (a: any) => {
        delete a.collections.books;
        return a;
      },
    ],
    [
      "owner field",
      (a: any) => {
        a.collections.books[0].userId = 9;
        return a;
      },
    ],
    [
      "duplicate id",
      (a: any) => {
        a.collections.books.push({ ...a.collections.books[0] });
        return a;
      },
    ],
    [
      "unknown field",
      (a: any) => {
        a.collections.books[0].unrecognized = true;
        return a;
      },
    ],
    [
      "nullable",
      (a: any) => {
        a.collections.books[0].title = null;
        return a;
      },
    ],
    [
      "missing field",
      (a: any) => {
        delete a.collections.books[0].notes;
        return a;
      },
    ],
    [
      "wrong scalar",
      (a: any) => {
        a.collections.books[0].readingProgress = "7";
        return a;
      },
    ],
    [
      "enum",
      (a: any) => {
        a.collections.books[0].status = "invalid";
        return a;
      },
    ],
    [
      "varchar length",
      (a: any) => {
        a.collections.books[0].title = "x".repeat(501);
        return a;
      },
    ],
    [
      "timestamp",
      (a: any) => {
        a.collections.books[0].createdAt = "2026-02-30T00:00:00Z";
        return a;
      },
    ],
    [
      "timestamp precision",
      (a: any) => {
        a.collections.books[0].createdAt = "2026-12-01T00:00:00.123Z";
        return a;
      },
    ],
    [
      "decimal",
      (a: any) => {
        a.collections.books[0].rating = "444.5";
        return a;
      },
    ],
    [
      "fractional decimal",
      (a: any) => {
        a.collections.books[0].rating = "4.55";
        return a;
      },
    ],
    [
      "boolean",
      (a: any) => {
        a.collections.commonplaceEntries[0].isArchived = 1;
        return a;
      },
    ],
    [
      "TEXT byte length",
      (a: any) => {
        a.collections.books[0].notes = "é".repeat(32768);
        return a;
      },
    ],
    [
      "numeric overflow",
      (a: any) => {
        a.collections.books[0].readingProgress = 2 ** 40;
        return a;
      },
    ],
    [
      "dashboard JSON type",
      (a: any) => {
        a.collections.dashboardLayoutPreferences[0].panelOrder = [7];
        return a;
      },
    ],
    [
      "multiple dashboard preferences",
      (a: any) => {
        a.collections.dashboardLayoutPreferences.push({
          ...a.collections.dashboardLayoutPreferences[0],
          id: 8,
        });
        return a;
      },
    ],
    [
      "deep opaque JSON",
      (a: any) => {
        a.collections.commonplaceEntries[0].metadata = Array.from({
          length: 66,
        }).reduce((acc: any) => ({ child: acc }), {});
        return a;
      },
    ],
    [
      "ambiguous extra selector",
      (a: any) => {
        a.collections.projects[0].linkedEntries =
          '[{"type":"document","id":7,"entryId":8}]';
        return a;
      },
    ],
    [
      "dangling category",
      (a: any) => {
        a.collections.documents[0].categoryId = 99;
        return a;
      },
    ],
    [
      "dangling tag",
      (a: any) => {
        a.collections.entryTags[0].tagId = 99;
        return a;
      },
    ],
    [
      "board column mismatch",
      (a: any) => {
        a.collections.commonplaceBoards.push({
          ...a.collections.commonplaceBoards[0],
          id: 8,
        });
        a.collections.commonplaceEntries[0].boardId = 8;
        return a;
      },
    ],
    [
      "ambiguous linkedEntries",
      (a: any) => {
        a.collections.projects[0].linkedEntries = "[7]";
        return a;
      },
    ],
    [
      "malformed linkedEntries",
      (a: any) => {
        a.collections.tasks[0].linkedEntries = "broken-json";
        return a;
      },
    ],
    [
      "unknown linked type",
      (a: any) => {
        a.collections.ideas[0].linkedEntries = '[{"type":"maybe","id":7}]';
        return a;
      },
    ],
    [
      "dangling linked reference",
      (a: any) => {
        a.collections.projects[0].linkedEntries =
          '[{"type":"document","id":99}]';
        return a;
      },
    ],
  ])("rejects %s before writes", async (_name, mutate) => {
    const input = mutate(fixture());
    const json = typeof input === "string" ? input : JSON.stringify(input);
    const mock = mockDb();
    expect(() => parseBackup(json)).toThrow();
    await expect(previewBackup(mock.db, 2, json)).rejects.toThrow();
    expect(mock.db.transaction).not.toHaveBeenCalled();
    expect(mock.writes).toHaveLength(0);
  });
  it("enforces UTF-8 byte and aggregate row caps with explicit errors", () => {
    expect(() => parseBackup("é".repeat(BACKUP_MAX_BYTES / 2 + 1))).toThrow(
      /size|bytes|MB/i
    );
    const archive: any = fixture();
    archive.collections.books = Array.from(
      { length: BACKUP_MAX_RECORDS + 1 },
      (_, i) => ({ ...archive.collections.books[0], id: i + 1 })
    );
    expect(() => parseBackup(JSON.stringify(archive))).toThrow(
      /limit|records|size/i
    );
  });
  it("fails owned dangling source graphs rather than exporting incomplete data", async () => {
    const initial = ownedRows();
    initial.documents[0].categoryId = 99;
    const mock = mockDb(initial);
    await expect(exportBackup(mock.db, 1)).rejects.toThrow(
      /reference|category|dangling/i
    );
    expect(mock.writes).toHaveLength(0);
  });
  it("fails export explicitly at the total row cap rather than truncating", async () => {
    const initial = ownedRows();
    initial.books = Array.from({ length: BACKUP_MAX_RECORDS + 1 }, (_, i) => ({
      ...initial.books[0],
      id: i + 1,
    }));
    const mock = mockDb(initial);
    await expect(exportBackup(mock.db, 1)).rejects.toThrow(
      /record limit|truncated/
    );
    expect(mock.writes).toHaveLength(0);
  });
  it("preserves null and empty linkedEntries values exactly", async () => {
    const archive = fixture();
    archive.collections.projects[0].linkedEntries = null;
    archive.collections.tasks[0].linkedEntries = "";
    archive.collections.ideas[0].linkedEntries = "[]";
    const mock = mockDb();
    await restore(mock, archive);
    expect(mock.state.projects[0].linkedEntries).toBeNull();
    expect(mock.state.tasks[0].linkedEntries).toBe("");
    expect(mock.state.ideas[0].linkedEntries).toBe("[]");
  });
  it("fails and rolls back if no collision-safe identifier can be allocated", async () => {
    const initial = ownedRows();
    const mock = mockDb(initial);
    const before = structuredClone(mock.state);
    vi.mocked(crypto.randomUUID).mockReturnValue(
      fixture().collections.notebookEntries[0]
        .uuid as `${string}-${string}-${string}-${string}-${string}`
    );
    await expect(restore(mock)).rejects.toThrow(/collision-safe identifier/);
    expect(mock.state).toEqual(before);
  });
  it("rolls back all imported inserts on a later write failure", async () => {
    const mock = mockDb(ownedRows(fixture(), 99));
    const before = structuredClone(mock.state);
    mock.fail("exportHistory");
    await expect(restore(mock)).rejects.toThrow("Synthetic insert failure");
    expect(mock.state).toEqual(before);
    expect(mock.writes.length).toBeGreaterThan(0);
  });
});
