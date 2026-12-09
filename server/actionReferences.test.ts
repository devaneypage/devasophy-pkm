import { describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import {
  projects,
  tasks,
  notebookEntries,
  lexiconEntries,
  documents,
} from "../drizzle/schema";
import {
  getOwnedActionReferences,
  searchOwnedActionReferences,
  setOwnedActionReferences,
  type ActionReferencesDatabase,
} from "./actionReferences";
import {
  actionReferenceHref,
  actionReferencesSetInputSchema,
} from "../shared/actionReferences";

// Interpret actual predicates against unfiltered fixtures. Never initialize the inherited DB.
vi.mock("./db", () => ({
  getDb: vi.fn(() => {
    throw new Error("Live DB forbidden");
  }),
}));
vi.mock("drizzle-orm", async original => ({
  ...(await original<typeof import("drizzle-orm")>()),
  eq: (column: any, value: unknown) => ({ op: "eq", column, value }),
  and: (...conditions: unknown[]) => ({
    op: "and",
    conditions: conditions.filter(Boolean),
  }),
  or: (...conditions: unknown[]) => ({ op: "or", conditions }),
  inArray: (column: any, value: unknown[]) => ({ op: "in", column, value }),
  like: (column: any, value: string) => ({ op: "like", column, value }),
}));
type Row = Record<string, any>;
function matches(row: Row, c: any): boolean {
  if (c.op === "and") return c.conditions.every((x: any) => matches(row, x));
  if (c.op === "or") return c.conditions.some((x: any) => matches(row, x));
  if (c.op === "eq") return row[c.column.name] === c.value;
  if (c.op === "in") return c.value.includes(row[c.column.name]);
  if (c.op === "like")
    return String(row[c.column.name] ?? "")
      .toLowerCase()
      .includes(
        c.value
          .slice(1, -1)
          .replace(/\\([%_\\])/g, "$1")
          .toLowerCase()
      );
  throw new Error(`Unexpected ${c.op}`);
}
const owner = 7;
const refs = [
  { type: "notebook" as const, id: 1 },
  { type: "lexicon" as const, id: 2 },
  { type: "document" as const, id: 3 },
];
const seed = {
  [getTableName(projects)]: [
    { id: 10, userId: owner, linkedEntries: JSON.stringify(refs) },
    { id: 11, userId: 99, linkedEntries: "[]" },
  ],
  [getTableName(tasks)]: [
    { id: 20, userId: owner, linkedEntries: null },
    { id: 21, userId: 99, linkedEntries: "[]" },
  ],
  [getTableName(notebookEntries)]: [
    {
      id: 1,
      userId: owner,
      text: "Learning passage",
      author: "Ada",
      work: "Learning notes",
    },
    { id: 4, userId: 99, text: "Learning SECRET", author: "SECRET" },
  ],
  [getTableName(lexiconEntries)]: [
    { id: 2, userId: owner, term: "Learning" },
    { id: 5, userId: 99, term: "Learning SECRET" },
  ],
  [getTableName(documents)]: [
    { id: 3, userId: owner, title: "Learning essay" },
    { id: 6, userId: 99, title: "Learning SECRET" },
  ],
};
function mockDatabase(initial = seed) {
  let tables = structuredClone(initial);
  const reads: {
    table: string;
    locked: boolean;
    transaction: boolean;
    limit: number;
  }[] = [];
  const writes = vi.fn();
  const events: string[] = [];
  function session(transaction: boolean): any {
    return {
      select: (projection: Record<string, any>) => {
        let table: string,
          condition: any,
          limit = Infinity,
          locked = false;
        const q: any = {
          from: (t: any) => {
            table = getTableName(t);
            return q;
          },
          where: (c: any) => {
            condition = c;
            return q;
          },
          limit: (n: number) => {
            limit = n;
            return q;
          },
          orderBy: () => q,
          for: (mode: string) => {
            expect(mode).toBe("update");
            locked = true;
            return q;
          },
          then: (resolve: any, reject: any) => {
            reads.push({ table, locked, transaction, limit });
            events.push("read");
            return Promise.resolve(
              tables[table]
                .filter(r => matches(r, condition))
                .slice(0, limit)
                .map(r =>
                  Object.fromEntries(
                    Object.entries(projection).map(([k, col]) => [
                      k,
                      r[col.name],
                    ])
                  )
                )
            ).then(resolve, reject);
          },
        };
        return q;
      },
      update: (t: any) => ({
        set: (data: Row) => ({
          where: async (c: any) => {
            expect(transaction).toBe(true);
            writes(data);
            events.push("write");
            tables[getTableName(t)] = tables[getTableName(t)].map(r =>
              matches(r, c) ? { ...r, ...data } : r
            );
            return [{ affectedRows: 1 }];
          },
        }),
      }),
      transaction: async (fn: any) => {
        const old = structuredClone(tables);
        events.push("begin");
        try {
          const result = await fn(session(true));
          events.push("commit");
          return result;
        } catch (error) {
          tables = old;
          events.push("rollback");
          throw error;
        }
      },
    };
  }
  return {
    db: session(false) as ActionReferencesDatabase,
    tables: () => tables,
    reads,
    writes,
    events,
  };
}

describe("Action knowledge references", () => {
  it("uses exact module-specific hrefs", () => {
    expect(refs.map(actionReferenceHref)).toEqual([
      "/notebook/1",
      "/lexicon/2",
      "/documents?documentId=3",
    ]);
  });
  it("searches only owned candidates and honors a type filter with bounded reads", async () => {
    const m = mockDatabase();
    const found = await searchOwnedActionReferences(m.db, owner, {
      query: "Learning",
    });
    expect(found.map(x => x.type).sort()).toEqual([
      "document",
      "lexicon",
      "notebook",
    ]);
    expect(JSON.stringify(found)).not.toContain("SECRET");
    expect(m.reads.every(r => r.limit <= 30)).toBe(true);
    expect(
      (
        await searchOwnedActionReferences(m.db, owner, {
          query: "Learning",
          type: "document",
        })
      ).map(x => x.id)
    ).toEqual([3]);
    expect(
      await searchOwnedActionReferences(m.db, owner, { query: " " })
    ).toEqual([]);
  });
  it("hydrates owned saved references with exact hrefs and no foreign labels", async () => {
    const s = structuredClone(seed);
    s[getTableName(lexiconEntries)][0].userId = 99;
    const m = mockDatabase(s);
    const result = await getOwnedActionReferences(m.db, owner, {
      recordType: "project",
      recordId: 10,
    });
    expect(result.references.map(x => x.href)).toEqual([
      "/notebook/1",
      null,
      "/documents?documentId=3",
    ]);
    expect(result.references[1]).toMatchObject({
      available: false,
      title: null,
      href: null,
    });
    expect(JSON.stringify(result)).not.toContain("SECRET");
    expect(m.reads.every(r => Number.isFinite(r.limit))).toBe(true);
  });
  it.each([
    ["project", 11],
    ["task", 21],
    ["project", 404],
  ] as const)(
    "rejects unowned/missing %s anchor %s before hydration or write",
    async (recordType, recordId) => {
      const m = mockDatabase();
      await expect(
        getOwnedActionReferences(m.db, owner, { recordType, recordId })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        setOwnedActionReferences(m.db, owner, {
          recordType,
          recordId,
          references: [],
        })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(m.writes).not.toHaveBeenCalled();
    }
  );
  it.each(["project", "task"] as const)(
    "locks owned %s anchor and every ref before serializing one deduplicated write",
    async recordType => {
      const m = mockDatabase();
      const recordId = recordType === "project" ? 10 : 20;
      const result = await setOwnedActionReferences(m.db, owner, {
        recordType,
        recordId,
        references: [...refs, refs[0]],
      });
      expect(result.references).toEqual(refs);
      expect(m.writes).toHaveBeenCalledTimes(1);
      expect(m.writes.mock.calls[0][0].linkedEntries).toBe(
        JSON.stringify(refs)
      );
      expect(m.reads).toHaveLength(4);
      expect(m.reads.every(r => r.locked && r.transaction)).toBe(true);
      expect(m.events).toEqual([
        "begin",
        "read",
        "read",
        "read",
        "read",
        "write",
        "commit",
      ]);
    }
  );
  it.each(refs)(
    "rejects an invalid or foreign $type target and rolls back without any writes",
    async ref => {
      for (const id of [
        404,
        ref.type === "notebook" ? 4 : ref.type === "lexicon" ? 5 : 6,
      ]) {
        const m = mockDatabase();
        await expect(
          setOwnedActionReferences(m.db, owner, {
            recordType: "task",
            recordId: 20,
            references: [refs[0], { ...ref, id }],
          })
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(m.writes).not.toHaveBeenCalled();
        expect(m.events.at(-1)).toBe("rollback");
        expect(m.tables()[getTableName(tasks)][0].linkedEntries).toBeNull();
      }
    }
  );
  it("clears references explicitly with []", async () => {
    const m = mockDatabase();
    expect(
      await setOwnedActionReferences(m.db, owner, {
        recordType: "project",
        recordId: 10,
        references: [],
      })
    ).toEqual({ references: [] });
    expect(m.tables()[getTableName(projects)][0].linkedEntries).toBe("[]");
  });
  it.each([
    { references: [{ type: "idea", id: 1 }] },
    { references: [{ type: "notebook", id: 0 }] },
    { recordId: 1.5 },
    { references: refs, userId: 99 },
    { references: Array.from({ length: 101 }, () => refs[0]) },
  ])(
    "rejects malformed input before starting a transaction: %j",
    async invalid => {
      const m = mockDatabase();
      const input = {
        recordType: "project",
        recordId: 10,
        references: refs,
        ...invalid,
      };
      expect(actionReferencesSetInputSchema.safeParse(input).success).toBe(
        false
      );
      await expect(
        setOwnedActionReferences(m.db, owner, input as any)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(m.events).toEqual([]);
    }
  );
  it("surfaces malformed legacy data rather than inventing IDs or silently exposing unsupported links", async () => {
    const s = structuredClone(seed);
    s[getTableName(projects)][0].linkedEntries =
      '["1",{"type":"idea","id":2},{"type":"notebook","id":1}]';
    const result = await getOwnedActionReferences(mockDatabase(s).db, owner, {
      recordType: "project",
      recordId: 10,
    });
    expect(result.references).toHaveLength(1);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});
