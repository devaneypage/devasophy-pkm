import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";

const state = vi.hoisted(() => ({
  rows: {} as Record<string, Array<Record<string, any>>>,
  writes: 0,
}));
const dialect = new MySqlDialect();
function matches(row: Record<string, any>, predicate?: SQL) {
  if (!predicate) return true;
  const query = dialect.sqlToQuery(predicate);
  let parameter = 0;
  const expression = query.sql
    .replace(/`[^`]+`\.`([^`]+)` = \?/g, (_, field) =>
      String(row[field] === query.params[parameter++])
    )
    .replace(/\band\b/g, "&&")
    .replace(/\bor\b/g, "||");
  if (!/^[\s()truefals&|]+$/.test(expression))
    throw new Error(`Unsupported predicate: ${query.sql}`);
  return Function(`return (${expression})`)();
}
function fakeDatabase() {
  const db: any = {
    select: () => {
      let table = "",
        predicate: SQL | undefined;
      let limit = Infinity;
      const query: any = {
        from: (value: any) => {
          table = getTableName(value);
          return query;
        },
        where: (value: SQL) => {
          predicate = value;
          return query;
        },
        limit: (value: number) => {
          limit = value;
          return query;
        },
        for: () => query,
        orderBy: () => query,
        then: (resolve: any, reject: any) =>
          Promise.resolve(
            (state.rows[table] ?? [])
              .filter(row => matches(row, predicate))
              .slice(0, limit)
              .map(row => ({ ...row }))
          ).then(resolve, reject),
      };
      return query;
    },
    insert: (table: any) => ({
      values: async (data: any) => {
        state.writes++;
        const rows = (state.rows[getTableName(table)] ??= []);
        const id = rows.length + 100;
        rows.push({ id, ...data });
        return [{ insertId: id }];
      },
    }),
    update: (table: any) => ({
      set: (data: any) => ({
        where: async (predicate: SQL) => {
          state.writes++;
          for (const row of state.rows[getTableName(table)] ?? [])
            if (matches(row, predicate)) Object.assign(row, data);
          return [{ affectedRows: 1 }];
        },
      }),
    }),
    delete: (table: any) => ({
      where: async (predicate: SQL) => {
        state.writes++;
        const name = getTableName(table);
        state.rows[name] = (state.rows[name] ?? []).filter(
          row => !matches(row, predicate)
        );
        return [{ affectedRows: 1 }];
      },
    }),
    transaction: async (work: any) => {
      const snapshot = structuredClone(state.rows);
      try {
        return await work(db);
      } catch (error) {
        state.rows = snapshot;
        throw error;
      }
    },
  };
  return db;
}
vi.mock("drizzle-orm/mysql2", () => ({ drizzle: () => fakeDatabase() }));
import {
  createProject,
  updateProject,
  deleteProject,
  createTask,
  updateTask,
} from "./db";
beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "mysql://test-only.invalid/never-connected");
  state.writes = 0;
  state.rows = {
    projects: [
      { id: 1, userId: 7, title: "Owned" },
      { id: 2, userId: 8, title: "Private" },
    ],
    tasks: [
      {
        id: 10,
        userId: 7,
        projectId: 1,
        linkedProjectId: 1,
        status: "completed",
        completedDate: new Date(),
      },
      { id: 11, userId: 8, projectId: 1, linkedProjectId: 1 },
    ],
    goals: [
      { id: 20, userId: 7, linkedProjectId: 1 },
      { id: 21, userId: 8, linkedProjectId: 1 },
    ],
    taxonomy_categories: [
      { id: 3, userId: 7 },
      { id: 4, userId: 8 },
    ],
  };
});

describe("reachable Action CRUD safety", () => {
  it("rejects foreign category anchors before creating projects", async () => {
    await expect(
      createProject(7, { title: "New", categoryId: 4 })
    ).rejects.toThrow();
    expect(state.writes).toBe(0);
  });
  it("rejects foreign project anchors before creating tasks", async () => {
    await expect(
      createTask(7, { title: "New", projectId: 2 })
    ).rejects.toThrow();
    expect(state.writes).toBe(0);
  });
  it("synchronizes both Task project fields on creation", async () => {
    await createTask(7, { title: "New", projectId: 1 });
    expect(state.rows.tasks.at(-1)).toMatchObject({
      projectId: 1,
      linkedProjectId: 1,
    });
  });
  it("validates an update anchor and allows explicit category and date clearing", async () => {
    await expect(updateProject(7, 2, { title: "Wrong" })).rejects.toThrow();
    expect(state.writes).toBe(0);
    await updateProject(7, 1, {
      categoryId: null,
      startDate: null,
      endDate: null,
    });
    expect(state.rows.projects[0]).toMatchObject({
      categoryId: null,
      startDate: null,
      endDate: null,
    });
  });
  it("rejects foreign categories on Project and Task updates", async () => {
    await expect(updateProject(7, 1, { categoryId: 4 })).rejects.toThrow();
    await expect(updateTask(7, 10, { categoryId: 4 })).rejects.toThrow();
    expect(state.writes).toBe(0);
  });
  it("rejects foreign Task reassignment and supports unassignment", async () => {
    await expect(updateTask(7, 10, { projectId: 2 })).rejects.toThrow();
    expect(state.writes).toBe(0);
    await updateTask(7, 10, { projectId: null, dueDate: null, status: "todo" });
    expect(state.rows.tasks[0]).toMatchObject({
      projectId: null,
      linkedProjectId: null,
      dueDate: null,
      completedDate: null,
    });
  });
  it("sets a completion timestamp when completing and clears it when reopening", async () => {
    await updateTask(7, 10, { status: "completed" });
    expect(state.rows.tasks[0].completedDate).toBeInstanceOf(Date);
    await updateTask(7, 10, { status: "in-progress" });
    expect(state.rows.tasks[0].completedDate).toBeNull();
  });
  it("rejects foreign Task mutation anchors", async () => {
    await expect(updateTask(7, 11, { title: "Wrong" })).rejects.toThrow();
    expect(state.writes).toBe(0);
  });
  it("deleting an owned Project clears only owned Task and Goal anchors", async () => {
    await deleteProject(7, 1);
    expect(state.rows.projects.map(row => row.id)).toEqual([2]);
    expect(state.rows.tasks[0]).toMatchObject({
      projectId: null,
      linkedProjectId: null,
    });
    expect(state.rows.goals[0].linkedProjectId).toBeNull();
    expect(state.rows.tasks[1]).toMatchObject({
      projectId: 1,
      linkedProjectId: 1,
    });
    expect(state.rows.goals[1].linkedProjectId).toBe(1);
  });
});
