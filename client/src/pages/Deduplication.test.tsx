import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const notifications = vi.hoisted(() => ({ loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: notifications }));

const mockRefetch = vi.fn(async (): Promise<{ error?: Error } | undefined> => undefined);
const mockResolve = vi.fn(async (_payload: unknown) => ({ action: "archive", targetKeys: ["document:2"], skippedTargetKeys: [] as string[] }));

const mockGroups = [
  {
    id: "dedup-group-1",
    sameModule: false,
    allowedActions: ["archive", "delete"],
    suggestedCanonicalKey: "commonplace:1",
    confidence: 0.93,
    bases: ["title_body"],
    records: [
      {
        dedupKey: "commonplace:1",
        module: "commonplace",
        id: 1,
        label: "Archive architecture notes",
        title: "Archive architecture notes",
        body: "Rethink the board structure with calmer defaults.",
        entryType: "research_note",
        archivable: true,
      },
      {
        dedupKey: "document:2",
        module: "document",
        id: 2,
        label: "Archive architecture notes",
        title: "Archive architecture notes",
        body: "Rethink the board structure with calmer defaults.",
        archivable: true,
      },
    ],
  },
];

let currentGroups = mockGroups;

vi.mock("@/lib/trpc", () => ({
  trpc: {
    deduplication: {
      scan: {
        useQuery: () => ({
          data: currentGroups,
          isLoading: false,
          isFetching: false,
          error: null,
          refetch: mockRefetch,
        }),
      },
      resolve: {
        useMutation: (options?: { onSuccess?: (result: { action: string; targetKeys: string[]; skippedTargetKeys?: string[] }) => void; onError?: (error: Error) => void }) => ({
          mutateAsync: async (payload: unknown) => {
            const result = await mockResolve(payload);
            options?.onSuccess?.(result);
            return result;
          },
          isPending: false,
        }),
      },
    },
  },
}));

import Deduplication from "./Deduplication";

afterEach(cleanup);
describe("Deduplication page", () => {
  beforeEach(() => {
    currentGroups = mockGroups;
    mockRefetch.mockReset().mockResolvedValue(undefined);
    mockResolve.mockReset().mockResolvedValue({ action: "archive", targetKeys: ["document:2"], skippedTargetKeys: [] });
    Object.values(notifications).forEach(mock => mock.mockReset());
    notifications.loading.mockReturnValue("dedup-loading");
  });

  it("locks resolution double submissions with accessible loading and exactly one success", async () => {
    let finish!: (result: { action: string; targetKeys: string[]; skippedTargetKeys: string[] }) => void;
    mockResolve.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<Deduplication />);
    const apply = screen.getByRole("button", { name: "Apply archive" }) as HTMLButtonElement;
    fireEvent.click(apply);
    fireEvent.click(apply);
    expect(mockResolve).toHaveBeenCalledTimes(1);
    expect(apply.disabled).toBe(true);
    expect(apply.querySelector("svg")?.getAttribute("class")).toContain("motion-safe:animate-spin");
    expect(screen.getByRole("status").textContent).toContain("Applying archive");
    expect((screen.getByRole("button", { name: "Rescan workspace" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => { finish({ action: "archive", targetKeys: ["document:2"], skippedTargetKeys: [] }); });
    expect(notifications.loading).toHaveBeenCalledTimes(1);
    expect(notifications.success).toHaveBeenCalledWith("Applied archive to 1 duplicate record.");
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.dismiss).toHaveBeenCalledWith("dedup-loading");
    expect(screen.getByText("Applied archive to 1 duplicate record.")).toBeTruthy();
  });

  it("announces resolution errors once inline and via toast without leaking a rejected handler", async () => {
    mockResolve.mockRejectedValueOnce(new Error("Resolution needs retry"));
    render(<Deduplication />);
    fireEvent.click(screen.getByRole("button", { name: "Apply archive" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Resolution needs retry"));
    expect(notifications.error).toHaveBeenCalledWith("Resolution needs retry");
    expect(notifications.error).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "Apply archive" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it.each(["success", "error"])("dismisses pending resolution on unmount and does not toast late %s", async outcome => {
    let finish!: (result: { action: string; targetKeys: string[]; skippedTargetKeys: string[] }) => void;
    let reject!: (error: Error) => void;
    mockResolve.mockReturnValue(new Promise((resolve, decline) => { finish = resolve; reject = decline; }));
    const view = render(<Deduplication />);
    fireEvent.click(screen.getByRole("button", { name: "Apply archive" }));
    view.unmount();
    expect(notifications.dismiss).toHaveBeenCalledWith("dedup-loading");
    await act(async () => {
      if (outcome === "success") finish({ action: "archive", targetKeys: ["document:2"], skippedTargetKeys: [] });
      else reject(new Error("Obsolete failure"));
    });
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it("keeps rescanning separate from resolution and prevents duplicate rescans", async () => {
    let finish!: () => void;
    mockRefetch.mockReturnValue(new Promise<undefined>(resolve => { finish = () => resolve(undefined); }));
    render(<Deduplication />);
    const rescan = screen.getByRole("button", { name: "Rescan workspace" }) as HTMLButtonElement;
    fireEvent.click(rescan);
    fireEvent.click(rescan);
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(rescan.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("Scanning");
    expect((screen.getByRole("button", { name: "Apply archive" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => { finish(); });
    expect(rescan.disabled).toBe(false);
    expect(notifications.success).toHaveBeenCalledTimes(1);
  });

  it("tracks pending groups independently instead of locking every resolution", async () => {
    currentGroups = [mockGroups[0], {
      ...mockGroups[0], id: "dedup-group-2", suggestedCanonicalKey: "commonplace:3",
      records: mockGroups[0].records.map((record, index) => ({ ...record, dedupKey: index === 0 ? "commonplace:3" : "document:4", id: index + 3 })),
    }];
    let finish!: (result: { action: string; targetKeys: string[]; skippedTargetKeys: string[] }) => void;
    mockResolve.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    render(<Deduplication />);
    const buttons = screen.getAllByRole("button", { name: "Apply archive" }) as HTMLButtonElement[];
    fireEvent.click(buttons[0]);
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(false);
    fireEvent.click(buttons[1]);
    await waitFor(() => expect(notifications.success).toHaveBeenCalledTimes(1));
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(false);
    await act(async () => { finish({ action: "archive", targetKeys: ["document:2"], skippedTargetKeys: [] }); });
    expect(buttons[0].disabled).toBe(false);
    expect(notifications.success).toHaveBeenCalledTimes(2);
  });

  it("uses inline and toast feedback for an explicitly requested failed rescan", async () => {
    mockRefetch.mockResolvedValueOnce({ error: new Error("Scan unavailable") });
    render(<Deduplication />);
    fireEvent.click(screen.getByRole("button", { name: "Rescan workspace" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Scan unavailable"));
    expect(notifications.error).toHaveBeenCalledWith("Scan unavailable");
    expect(notifications.success).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Rescan workspace" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Rescan workspace" }));
    await waitFor(() => expect(notifications.success).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Scan unavailable")).toBeNull();
  });

  it.each(["success", "error"])("dismisses rescan loading on unmount without late %s notifications", async outcome => {
    let finish!: (result: { error?: Error } | undefined) => void;
    mockRefetch.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const view = render(<Deduplication />);
    fireEvent.click(screen.getByRole("button", { name: "Rescan workspace" }));
    view.unmount();
    expect(notifications.dismiss).toHaveBeenCalledWith("dedup-loading");
    await act(async () => { finish(outcome === "error" ? { error: new Error("Obsolete scan failure") } : undefined); });
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it("renders duplicate groups and cross-module action guidance", () => {
    render(<Deduplication />);

    expect(screen.getByText("Deduplication Tool")).toBeTruthy();
    expect(screen.getAllByText("Archive architecture notes").length).toBeGreaterThan(0);
    expect(screen.getByText("Cross module")).toBeTruthy();
    expect(screen.getByText("title body")).toBeTruthy();
  });

  it("submits the selected canonical record and targets through the resolve mutation", async () => {
    render(<Deduplication />);

    fireEvent.click(screen.getByRole("button", { name: "Apply archive" }));

    await waitFor(() => {
      expect(mockResolve).toHaveBeenCalledWith({
        canonicalKey: "commonplace:1",
        targetKeys: ["document:2"],
        action: "archive",
      });
    });
  });

  it("reports targets resolved by another session and refreshes the workspace", async () => {
    mockResolve.mockResolvedValueOnce({ action: "merge", targetKeys: [], skippedTargetKeys: ["lexicon:91456"] });
    render(<Deduplication />);
    fireEvent.click(screen.getByRole("button", { name: "Apply archive" }));
    await waitFor(() => expect(screen.getByText(/already resolved elsewhere/i)).toBeTruthy());
    expect(mockRefetch).toHaveBeenCalled();
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.success.mock.calls[0][0]).toContain("already resolved elsewhere");
  });
});
