import { describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import {
  documents,
  lexiconEntries,
  notebookEntries,
  semanticLinks,
} from "../drizzle/schema";
import {
  createOwnedSemanticLink,
  getRecordSemanticLinks,
  semanticLinkInputSchema,
  semanticLinkRecordInputSchema,
  type SemanticLinksDatabase,
} from "./semanticLinks";

// Interpret the conditions produced by the actual service; do not pre-filter fixtures.
// No database initialization or production credentials are used by this suite.
vi.mock("drizzle-orm", async importOriginal => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  eq: (column: { name: string }, value: unknown) => ({
    op: "eq",
    column,
    value,
  }),
  and: (...conditions: unknown[]) => ({ op: "and", conditions }),
  or: (...conditions: unknown[]) => ({ op: "or", conditions }),
  inArray: (column: { name: string }, value: unknown[]) => ({
    op: "in",
    column,
    value,
  }),
}));

type Row = Record<string, any>;
type Condition = {
  op: string;
  column?: { name: string };
  value?: any;
  conditions?: Condition[];
};
function matches(row: Row, condition: Condition): boolean {
  if (condition.op === "and")
    return condition.conditions!.every(item => matches(row, item));
  if (condition.op === "or")
    return condition.conditions!.some(item => matches(row, item));
  if (condition.op === "eq")
    return row[condition.column!.name] === condition.value;
  if (condition.op === "in")
    return condition.value.includes(row[condition.column!.name]);
  throw new Error(`Unexpected condition ${condition.op}`);
}

const owner = 7;
const ownedRecords = {
  [getTableName(notebookEntries)]: [
    {
      id: 1,
      userId: owner,
      text: "A memorable passage",
      author: "Ada",
      work: "Notes",
    },
  ],
  [getTableName(lexiconEntries)]: [{ id: 2, userId: owner, term: "Aletheia" }],
  [getTableName(documents)]: [
    { id: 3, userId: owner, title: "Learning essay" },
  ],
  [getTableName(semanticLinks)]: [] as Row[],
};
const validInput = {
  sourceType: "notebook" as const,
  sourceId: 1,
  targetType: "lexicon" as const,
  targetId: 2,
  linkType: "supports",
};

function mockDatabase(seed: Record<string, Row[]> = ownedRecords) {
  let tables = structuredClone(seed);
  const events: string[] = [];
  const reads: { table: string; locked: boolean; inTransaction: boolean }[] =
    [];
  const inserts = vi.fn();
  function handle(inTransaction: boolean): any {
    return {
      select: (projection?: Record<string, { name: string }>) => {
        let table: string;
        let condition: Condition;
        let max = Infinity;
        let locked = false;
        const query: any = {
          from: (source: Parameters<typeof getTableName>[0]) => {
            table = getTableName(source);
            return query;
          },
          where: (predicate: Condition) => {
            condition = predicate;
            return query;
          },
          limit: (limit: number) => {
            max = limit;
            return query;
          },
          orderBy: () => query,
          for: (mode: string) => {
            expect(mode).toBe("update");
            locked = true;
            return query;
          },
          then: (
            resolve: (rows: Row[]) => unknown,
            reject: (error: unknown) => unknown
          ) => {
            reads.push({ table, locked, inTransaction });
            events.push(`read:${table}${locked ? ":locked" : ""}`);
            const result = (tables[table] || [])
              .filter(row => matches(row, condition))
              .slice(0, max)
              .map(row =>
                projection
                  ? Object.fromEntries(
                      Object.entries(projection).map(([key, column]) => [
                        key,
                        row[column.name],
                      ])
                    )
                  : { ...row }
              );
            return Promise.resolve(result).then(resolve, reject);
          },
        };
        return query;
      },
      insert: (source: Parameters<typeof getTableName>[0]) => ({
        values: async (row: Row) => {
          expect(inTransaction).toBe(true);
          inserts(row);
          events.push("insert");
          tables[getTableName(source)].push({
            id: 10,
            createdAt: new Date(),
            ...row,
          });
          return [{ insertId: 10 }];
        },
      }),
      transaction: async (callback: (tx: any) => Promise<unknown>) => {
        const snapshot = structuredClone(tables);
        events.push("begin");
        try {
          const result = await callback(handle(true));
          events.push("commit");
          return result;
        } catch (error) {
          tables = snapshot;
          events.push("rollback");
          throw error;
        }
      },
    };
  }
  return {
    db: handle(false) as SemanticLinksDatabase,
    reads,
    events,
    inserts,
    rows: () => tables,
  };
}

describe("createOwnedSemanticLink", () => {
  it("locks both owned endpoints in a transaction and inserts only one stored row", async () => {
    const mock = mockDatabase();
    const result = await createOwnedSemanticLink(mock.db, owner, validInput);
    expect(result).toEqual([{ insertId: 10 }]);
    expect(mock.inserts).toHaveBeenCalledTimes(1);
    expect(mock.inserts).toHaveBeenCalledWith({ ...validInput, userId: owner });
    expect(mock.reads).toHaveLength(2);
    expect(mock.reads.every(read => read.locked && read.inTransaction)).toBe(
      true
    );
    expect(mock.events.at(-1)).toBe("commit");
    expect(mock.events.indexOf("insert")).toBeGreaterThan(
      mock.events.findLastIndex(event => event.startsWith("read:"))
    );
    expect(mock.rows()[getTableName(semanticLinks)]).toHaveLength(1);
  });

  it("locks opposite-direction requests in the same module/ID order", async () => {
    const forward = mockDatabase();
    const backward = mockDatabase();
    await createOwnedSemanticLink(forward.db, owner, validInput);
    await createOwnedSemanticLink(backward.db, owner, {
      ...validInput,
      sourceType: "lexicon",
      sourceId: 2,
      targetType: "notebook",
      targetId: 1,
    });
    expect(forward.reads.map(read => read.table)).toEqual(
      backward.reads.map(read => read.table)
    );
  });

  it("allows a legacy same-record link with one endpoint lock and one stored edge", async () => {
    const mock = mockDatabase();
    await createOwnedSemanticLink(mock.db, owner, {
      ...validInput,
      targetType: "notebook",
      targetId: 1,
    });
    expect(mock.reads).toHaveLength(1);
    expect(
      await getRecordSemanticLinks(mock.db, owner, "notebook", 1)
    ).toHaveLength(1);
    expect(mock.rows()[getTableName(semanticLinks)]).toHaveLength(1);
  });

  it.each(["source", "target"] as const)(
    "rejects a missing or foreign %s endpoint in every module",
    async endpoint => {
      for (const [module, table, id] of [
        ["notebook", notebookEntries, 1],
        ["lexicon", lexiconEntries, 2],
        ["document", documents, 3],
      ] as const) {
        for (const missing of [true, false]) {
          const seed = structuredClone(ownedRecords);
          seed[getTableName(table)] = missing
            ? []
            : [{ ...seed[getTableName(table)][0], userId: 99 }];
          const mock = mockDatabase(seed);
          const input = {
            ...validInput,
            [`${endpoint}Type`]: module,
            [`${endpoint}Id`]: id,
          };
          await expect(
            createOwnedSemanticLink(mock.db, owner, input)
          ).rejects.toMatchObject({ code: "NOT_FOUND" });
          expect(mock.inserts).not.toHaveBeenCalled();
          expect(mock.events.at(-1)).toBe("rollback");
        }
      }
    }
  );

  it.each([
    { sourceId: 0 },
    { targetId: -1 },
    { sourceId: 1.5 },
    { targetId: NaN },
    { sourceType: "idea" },
    { targetType: "documents" },
    { linkType: "x".repeat(101) },
  ])(
    "rejects invalid input before opening a transaction: %j",
    async invalid => {
      const mock = mockDatabase();
      await expect(
        createOwnedSemanticLink(mock.db, owner, {
          ...validInput,
          ...invalid,
        } as any)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mock.events).toEqual([]);
      expect(mock.inserts).not.toHaveBeenCalled();
    }
  );

  it("retains a custom label at the 100-character boundary and strips a spoofed owner", async () => {
    const mock = mockDatabase();
    const input = {
      ...validInput,
      linkType: " X_" + "x".repeat(97),
      userId: 99,
    };
    await createOwnedSemanticLink(mock.db, owner, input);
    expect(mock.inserts).toHaveBeenCalledWith({
      ...validInput,
      linkType: input.linkType,
      userId: owner,
    });
  });

  it("exports matching create and record route validation schemas", () => {
    expect(semanticLinkInputSchema.safeParse(validInput).success).toBe(true);
    expect(
      semanticLinkRecordInputSchema.safeParse({
        recordType: "document",
        recordId: 3,
      }).success
    ).toBe(true);
    expect(
      semanticLinkRecordInputSchema.safeParse({
        recordType: "document",
        recordId: 0,
      }).success
    ).toBe(false);
    expect(
      semanticLinkRecordInputSchema.safeParse({
        recordType: "idea",
        recordId: 1,
      }).success
    ).toBe(false);
  });
});

describe("getRecordSemanticLinks", () => {
  it("returns the same actual stored edge from each owned endpoint with opposite titles and hrefs", async () => {
    const mock = mockDatabase();
    await createOwnedSemanticLink(mock.db, owner, validInput);
    const [outgoing] = await getRecordSemanticLinks(
      mock.db,
      owner,
      "notebook",
      1
    );
    const [incoming] = await getRecordSemanticLinks(
      mock.db,
      owner,
      "lexicon",
      2
    );
    expect(outgoing).toMatchObject({
      id: 10,
      ...validInput,
      perspective: "outgoing",
      opposite: {
        type: "lexicon",
        id: 2,
        title: "Aletheia",
        href: "/lexicon/2",
        available: true,
      },
    });
    expect(incoming).toMatchObject({
      id: 10,
      ...validInput,
      perspective: "incoming",
      opposite: {
        type: "notebook",
        id: 1,
        title: "Ada — Notes",
        href: "/notebook/1",
        available: true,
      },
    });
    expect(mock.rows()[getTableName(semanticLinks)]).toHaveLength(1);
  });

  it.each(["defines", "builds_on", undefined])(
    "preserves raw stored %s relationships from either endpoint",
    async linkType => {
      const mock = mockDatabase();
      await createOwnedSemanticLink(mock.db, owner, {
        ...validInput,
        linkType,
      });
      const [outgoing] = await getRecordSemanticLinks(
        mock.db,
        owner,
        "notebook",
        1
      );
      const [incoming] = await getRecordSemanticLinks(
        mock.db,
        owner,
        "lexicon",
        2
      );
      for (const link of [outgoing, incoming]) {
        expect(link).toMatchObject({
          sourceType: "notebook",
          sourceId: 1,
          targetType: "lexicon",
          targetId: 2,
        });
        expect(link.linkType).toBe(linkType);
      }
      expect(outgoing.perspective).toBe("outgoing");
      expect(incoming.perspective).toBe("incoming");
      expect(mock.rows()[getTableName(semanticLinks)]).toHaveLength(1);
    }
  );

  it("distinguishes module keys when source and target have equal numeric IDs", async () => {
    const seed = structuredClone(ownedRecords);
    seed[getTableName(lexiconEntries)][0].id = 1;
    const mock = mockDatabase(seed);
    await createOwnedSemanticLink(mock.db, owner, {
      ...validInput,
      targetId: 1,
    });
    const [incoming] = await getRecordSemanticLinks(
      mock.db,
      owner,
      "lexicon",
      1
    );
    expect(incoming).toMatchObject({
      perspective: "incoming",
      opposite: { type: "notebook", id: 1 },
    });
  });

  it("hydrates opposite endpoints in one batch per module, not one lookup per edge", async () => {
    const seed = structuredClone(ownedRecords);
    seed[getTableName(semanticLinks)] = Array.from(
      { length: 60 },
      (_, index) => ({
        id: index + 10,
        userId: owner,
        ...validInput,
        ...(index % 2
          ? { targetType: "document", targetId: 3, linkType: "defines" }
          : { linkType: "builds_on" }),
      })
    );
    const mock = mockDatabase(seed);
    const links = await getRecordSemanticLinks(mock.db, owner, "notebook", 1);
    expect(links).toHaveLength(60);
    expect(mock.reads).toHaveLength(4); // current ownership, edges, lexicon batch, document batch
    expect(links.find(link => link.targetType === "document")).toMatchObject({
      linkType: "defines",
      opposite: {
        title: "Learning essay",
        href: "/documents?documentId=3",
        available: true,
      },
    });
    expect(links.find(link => link.targetType === "lexicon")?.linkType).toBe(
      "builds_on"
    );
  });

  it("keeps old orphan edges unavailable without leaking foreign labels or hrefs", async () => {
    const seed = structuredClone(ownedRecords);
    seed[getTableName(lexiconEntries)][0].userId = 99;
    seed[getTableName(lexiconEntries)][0].term = "SECRET foreign title";
    seed[getTableName(semanticLinks)] = [
      { id: 10, userId: owner, ...validInput },
      {
        id: 11,
        userId: owner,
        ...validInput,
        targetType: "document",
        targetId: 404,
      },
      { id: 12, userId: 99, ...validInput },
    ];
    const mock = mockDatabase(seed);
    const links = await getRecordSemanticLinks(mock.db, owner, "notebook", 1);
    expect(links).toHaveLength(2);
    expect(
      links.every(
        link =>
          !link.opposite.available &&
          link.opposite.href === null &&
          link.opposite.title === null
      )
    ).toBe(true);
    expect(JSON.stringify(links)).not.toContain("SECRET");
  });

  it("does not expose an incoming foreign source label", async () => {
    const seed = structuredClone(ownedRecords);
    seed[getTableName(notebookEntries)][0].userId = 99;
    seed[getTableName(notebookEntries)][0].author = "SECRET source author";
    seed[getTableName(semanticLinks)] = [
      { id: 10, userId: owner, ...validInput },
    ];
    const mock = mockDatabase(seed);
    const [incoming] = await getRecordSemanticLinks(
      mock.db,
      owner,
      "lexicon",
      2
    );
    expect(incoming).toMatchObject({
      perspective: "incoming",
      opposite: { title: null, href: null, available: false },
    });
    expect(JSON.stringify(incoming)).not.toContain("SECRET");
  });

  it.each([0, -1, 1.1, Infinity])(
    "rejects invalid record ID %s before reading",
    async id => {
      const mock = mockDatabase();
      await expect(
        getRecordSemanticLinks(mock.db, owner, "notebook", id)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mock.reads).toEqual([]);
    }
  );

  it("rejects an unowned current record before reading its links", async () => {
    const mock = mockDatabase();
    await expect(
      getRecordSemanticLinks(mock.db, 99, "notebook", 1)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mock.reads).toHaveLength(1);
  });

  it("rejects a missing current record and returns an empty list for an owned unlinked record", async () => {
    const mock = mockDatabase();
    await expect(
      getRecordSemanticLinks(mock.db, owner, "notebook", 404)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await getRecordSemanticLinks(mock.db, owner, "notebook", 1)).toEqual(
      []
    );
  });
});
