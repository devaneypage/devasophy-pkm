import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
const calls = vi.hoisted(() => ({
  createProject: vi.fn(),
  updateProject: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
}));
vi.mock("./db", async original => ({
  ...(await original<typeof import("./db")>()),
  ...calls,
}));
import { appRouter } from "./routers";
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
function caller(authenticated = true) {
  return appRouter.createCaller({
    user: authenticated ? user : null,
    req: { protocol: "https", headers: {} },
    res: {},
  } as TrpcContext);
}
beforeEach(() => Object.values(calls).forEach(fn => fn.mockReset()));
describe("Action CRUD procedure contracts", () => {
  it("requires authentication before Action writes", async () => {
    await expect(
      caller(false).projects.create({ title: "Private" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller(false).tasks.update({ id: 1, status: "todo" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(calls.createProject).not.toHaveBeenCalled();
    expect(calls.updateTask).not.toHaveBeenCalled();
  });
  it("accepts date objects and explicit null clearing for Project updates", async () => {
    const date = new Date("2026-12-10T00:00:00Z");
    await caller().projects.update({
      id: 1,
      startDate: date,
      endDate: null,
      categoryId: null,
    });
    expect(calls.updateProject).toHaveBeenCalledWith(7, 1, {
      startDate: date,
      endDate: null,
      categoryId: null,
    });
  });
  it("accepts Task project reassignment and date clearing", async () => {
    await caller().tasks.update({
      id: 10,
      projectId: null,
      categoryId: null,
      dueDate: null,
      completedDate: null,
    });
    expect(calls.updateTask).toHaveBeenCalledWith(7, 10, {
      projectId: null,
      categoryId: null,
      dueDate: null,
      completedDate: null,
    });
    await caller().tasks.create({ title: "Unassigned", projectId: null });
    expect(calls.createTask).toHaveBeenCalledWith(7, {
      title: "Unassigned",
      projectId: null,
    });
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid Action IDs %s before helpers",
    async id => {
      await expect(caller().projects.update({ id })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller().tasks.update({ id: 10, projectId: id })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(calls.updateProject).not.toHaveBeenCalled();
      expect(calls.updateTask).not.toHaveBeenCalled();
    }
  );
  it("trims titles and rejects empty or oversized Action titles", async () => {
    await caller().projects.create({ title: "  Focus  " });
    expect(calls.createProject).toHaveBeenCalledWith(7, { title: "Focus" });
    await expect(
      caller().projects.create({ title: "  " })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller().tasks.create({ title: "x".repeat(256) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("rejects numeric date payloads rather than silently dropping them", async () => {
    await expect(
      caller().projects.update({
        id: 1,
        startDate: 1796860800000 as unknown as Date,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.updateProject).not.toHaveBeenCalled();
  });
});
