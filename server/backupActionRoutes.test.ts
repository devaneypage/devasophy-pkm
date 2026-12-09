import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
const calls = vi.hoisted(() => ({
  database: {},
  getDb: vi.fn(),
  export: vi.fn(),
  preview: vi.fn(),
  restore: vi.fn(),
  search: vi.fn(),
  record: vi.fn(),
  set: vi.fn(),
}));
vi.mock("./db", () => ({ getDb: calls.getDb }));
vi.mock("./backup", () => ({
  exportBackup: calls.export,
  previewBackup: calls.preview,
  restoreBackup: calls.restore,
}));
vi.mock("./actionReferences", () => ({
  searchOwnedActionReferences: calls.search,
  getOwnedActionReferences: calls.record,
  setOwnedActionReferences: calls.set,
}));
import { backupRouter } from "./backupRoutes";
import { actionReferencesRouter } from "./actionReferenceRoutes";
const user = {
  id: 7,
  openId: "test-only",
  name: "Test",
  email: "test@example.com",
  role: "user",
  loginMethod: "test",
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
} as const;
function context(authenticated = true) {
  return {
    user: authenticated ? user : null,
    req: { protocol: "https", headers: {} },
    res: {},
  } as TrpcContext;
}
const checksum = "a".repeat(64);
beforeEach(() => {
  Object.values(calls).forEach(fn => {
    if (typeof fn === "function") fn.mockReset();
  });
  calls.getDb.mockResolvedValue(calls.database);
});
describe("backup procedure boundaries", () => {
  it("requires auth for export, preview and restore before accessing the database", async () => {
    const api = backupRouter.createCaller(context(false));
    for (const call of [
      api.export(),
      api.preview({ json: "{}" }),
      api.restore({ json: "{}", checksum, confirmed: true }),
    ])
      await expect(call).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(calls.getDb).not.toHaveBeenCalled();
  });
  it("passes only the authenticated user into backup services", async () => {
    const api = backupRouter.createCaller(context());
    await api.export();
    await api.preview({ json: "{}" });
    await api.restore({ json: "{}", checksum, confirmed: true });
    expect(calls.export).toHaveBeenCalledWith(calls.database, 7);
    expect(calls.preview).toHaveBeenCalledWith(calls.database, 7, "{}");
    expect(calls.restore).toHaveBeenCalledWith(calls.database, 7, {
      json: "{}",
      checksum,
      confirmed: true,
    });
  });
  it("requires explicit confirmation and a valid payload checksum", async () => {
    const api = backupRouter.createCaller(context());
    await expect(
      api.restore({ json: "{}", checksum, confirmed: false as true })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.restore({ json: "{}", checksum: "invalid", confirmed: true })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.getDb).not.toHaveBeenCalled();
    expect(calls.restore).not.toHaveBeenCalled();
  });
  it("rejects account replacement and supplied owner fields", async () => {
    await expect(
      backupRouter
        .createCaller(context())
        .preview({ json: "{}", userId: 8 } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      backupRouter
        .createCaller(context())
        .restore({
          json: "{}",
          checksum,
          confirmed: true,
          mode: "replace",
        } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.getDb).not.toHaveBeenCalled();
  });
  it("reports database unavailability without calling backup services", async () => {
    calls.getDb.mockResolvedValue(null);
    await expect(
      backupRouter.createCaller(context()).export()
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect(calls.export).not.toHaveBeenCalled();
  });
});
describe("Action reference procedure boundaries", () => {
  it("requires auth for candidate search, hydration and save", async () => {
    const api = actionReferencesRouter.createCaller(context(false));
    for (const call of [
      api.search({ query: "Evidence" }),
      api.forRecord({ recordType: "project", recordId: 1 }),
      api.set({ recordType: "task", recordId: 10, references: [] }),
    ])
      await expect(call).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(calls.getDb).not.toHaveBeenCalled();
  });
  it("preserves explicit empty-array clearing and delegates authenticated ownership", async () => {
    const api = actionReferencesRouter.createCaller(context());
    await api.search({ query: " Evidence ", type: "document" });
    await api.forRecord({ recordType: "project", recordId: 1 });
    await api.set({ recordType: "task", recordId: 10, references: [] });
    expect(calls.search).toHaveBeenCalledWith(calls.database, 7, {
      query: "Evidence",
      type: "document",
    });
    expect(calls.record).toHaveBeenCalledWith(calls.database, 7, {
      recordType: "project",
      recordId: 1,
    });
    expect(calls.set).toHaveBeenCalledWith(calls.database, 7, {
      recordType: "task",
      recordId: 10,
      references: [],
    });
  });
  it("rejects unsupported modules, invalid IDs and untyped legacy references", async () => {
    const api = actionReferencesRouter.createCaller(context());
    for (const references of [
      [{ type: "commonplace", id: 1 }],
      [{ type: "document", id: 0 }],
      ["document:1"],
    ])
      await expect(
        api.set({ recordType: "project", recordId: 1, references } as any)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.getDb).not.toHaveBeenCalled();
    expect(calls.set).not.toHaveBeenCalled();
  });
});
