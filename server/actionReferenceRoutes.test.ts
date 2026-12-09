import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
const m = vi.hoisted(() => ({
  getDb: vi.fn(),
  search: vi.fn(),
  hydrate: vi.fn(),
  set: vi.fn(),
  database: {},
}));
vi.mock("./db", () => ({ getDb: m.getDb }));
vi.mock("./actionReferences", () => ({
  searchOwnedActionReferences: m.search,
  getOwnedActionReferences: m.hydrate,
  setOwnedActionReferences: m.set,
}));
import { actionReferencesRouter } from "./actionReferenceRoutes";
const context = {
  user: { id: 7 },
  req: { headers: {} },
  res: {},
} as TrpcContext;
beforeEach(() => {
  vi.clearAllMocks();
  m.getDb.mockResolvedValue(m.database);
  m.search.mockResolvedValue([]);
  m.hydrate.mockResolvedValue({ references: [], warnings: [] });
  m.set.mockResolvedValue({ references: [] });
});
describe("protected Action reference endpoints", () => {
  it("rejects unauthenticated search, hydration, and set before obtaining a DB", async () => {
    const caller = actionReferencesRouter.createCaller({
      ...context,
      user: null,
    });
    await expect(caller.search({ query: "Learning" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller.forRecord({ recordType: "project", recordId: 10 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.set({ recordType: "task", recordId: 20, references: [] })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(m.getDb).not.toHaveBeenCalled();
  });
  it("passes authenticated ownership separately from validated inputs including []", async () => {
    const caller = actionReferencesRouter.createCaller(context);
    expect(
      await caller.search({ query: "  Learning  ", type: "document" })
    ).toEqual([]);
    expect(m.search).toHaveBeenCalledWith(m.database, 7, {
      query: "Learning",
      type: "document",
    });
    expect(
      await caller.forRecord({ recordType: "project", recordId: 10 })
    ).toEqual({ references: [], warnings: [] });
    expect(m.hydrate).toHaveBeenCalledWith(m.database, 7, {
      recordType: "project",
      recordId: 10,
    });
    expect(
      await caller.set({ recordType: "task", recordId: 20, references: [] })
    ).toEqual({ references: [] });
    expect(m.set).toHaveBeenCalledWith(m.database, 7, {
      recordType: "task",
      recordId: 20,
      references: [],
    });
  });
  it("rejects spoofed owner, unsupported types, invalid IDs and excess search input before service invocation", async () => {
    const caller = actionReferencesRouter.createCaller(context);
    await expect(
      caller.search({ query: "x".repeat(201) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.forRecord({ recordType: "project", recordId: 0 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.set({
        recordType: "task",
        recordId: 20,
        references: [{ type: "idea", id: 1 }],
      } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.set({
        recordType: "task",
        recordId: 20,
        references: [],
        userId: 99,
      } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(m.getDb).not.toHaveBeenCalled();
    expect(m.set).not.toHaveBeenCalled();
  });
  it("reports a retryable DB-unavailable error instead of invoking a service", async () => {
    m.getDb.mockResolvedValue(null);
    await expect(
      actionReferencesRouter
        .createCaller(context)
        .set({ recordType: "project", recordId: 10, references: [] })
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect(m.set).not.toHaveBeenCalled();
  });
});
