import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";

const calls = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn(), record: vi.fn(), remove: vi.fn(), resolve: vi.fn() }));
vi.mock("./db", async original => ({
  ...(await original<typeof import("./db")>()),
  createSemanticLink: calls.create,
  getSemanticLinks: calls.list,
  getSemanticLinksForRecord: calls.record,
  deleteSemanticLink: calls.remove,
  applyDeduplicationAction: calls.resolve,
}));
import { appRouter } from "./routers";
const user = { id: 7, openId: "test-owner", name: "Test", email: "test@example.com", role: "user", loginMethod: "test", createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as const;
function caller(authenticated = true) {
  return appRouter.createCaller({ user: authenticated ? user : null, req: { protocol: "https", headers: {} }, res: {} } as TrpcContext);
}
const link = { sourceType: "notebook" as const, sourceId: 1, targetType: "lexicon" as const, targetId: 2, linkType: "supports" };
beforeEach(() => { Object.values(calls).forEach(call => call.mockReset()); });

describe("link and deduplication API boundaries", () => {
  it("requires authentication for all link operations", async () => {
    const api = caller(false);
    for (const promise of [api.links.create(link), api.links.list({ sourceType: "notebook", sourceId: 1 }), api.links.forRecord({ recordType: "lexicon", recordId: 2 }), api.links.delete({ id: 1 })]) {
      await expect(promise).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    }
    expect(calls.create).not.toHaveBeenCalled();
  });
  it.each([0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1])("rejects invalid ID %s before a helper runs", async id => {
    const api = caller();
    await expect(api.links.create({ ...link, targetId: id })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(api.links.list({ sourceType: "notebook", sourceId: id })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(api.links.forRecord({ recordType: "lexicon", recordId: id })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(api.links.delete({ id })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.create).not.toHaveBeenCalled();
    expect(calls.list).not.toHaveBeenCalled();
    expect(calls.record).not.toHaveBeenCalled();
    expect(calls.remove).not.toHaveBeenCalled();
  });
  it("enforces the database link-type length", async () => {
    await expect(caller().links.create({ ...link, linkType: "x".repeat(101) })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.create).not.toHaveBeenCalled();
  });
  it("delegates owned input and keeps outgoing and record APIs separate", async () => {
    calls.create.mockResolvedValue([{ insertId: 10 }]);
    calls.list.mockResolvedValue([{ id: 10 }]);
    calls.record.mockResolvedValue([{ id: 10, perspective: "incoming" }]);
    const api = caller();
    await api.links.create(link);
    expect(calls.create).toHaveBeenCalledWith(7, link);
    expect(await api.links.list({ sourceType: "notebook", sourceId: 1 })).toEqual([{ id: 10 }]);
    expect(await api.links.forRecord({ recordType: "lexicon", recordId: 2 })).toEqual([{ id: 10, perspective: "incoming" }]);
    expect(calls.record).toHaveBeenCalledWith(7, "lexicon", 2);
    await api.links.delete({ id: 10 });
    expect(calls.remove).toHaveBeenCalledWith(7, 10);
  });
  it.each(["document:0", "document:-1", "document:1.5", "document:01", "notebook:1", "idea:9007199254740992"])("rejects malformed deduplication key %s", async key => {
    await expect(caller().deduplication.resolve({ canonicalKey: key, targetKeys: ["document:2"], action: "delete" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller().deduplication.resolve({ canonicalKey: "document:1", targetKeys: [key], action: "delete" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.resolve).not.toHaveBeenCalled();
  });
});
