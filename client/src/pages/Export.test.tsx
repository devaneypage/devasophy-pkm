import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  export: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error },
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    notebook: {
      exportAll: {
        useQuery: () => ({
          refetch: mocks.export,
          error: null,
          data: undefined,
        }),
      },
    },
    lexicon: {
      list: {
        useQuery: () => ({
          data: undefined,
          isLoading: true,
          error: new Error("Unrelated Lexicon error"),
        }),
      },
    },
    documents: {
      list: {
        useQuery: () => ({
          data: undefined,
          isLoading: true,
          error: new Error("Unrelated document error"),
        }),
      },
    },
  },
}));
import Export from "./Export";
beforeEach(() => {
  Object.values(mocks).forEach(fn => fn.mockReset());
  mocks.export.mockResolvedValue({ data: [] });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:collection"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("Collection exports", () => {
  it("labels legacy Notebook accurately and directs full Commonplace recovery to backup", () => {
    render(<Export />);
    expect(screen.getAllByText("Legacy Notebook").length).toBeGreaterThan(0);
    expect(screen.queryByText("Commonplace Workspace")).toBeNull();
    expect(
      screen.getByRole("link", { name: /Full backup/ }).getAttribute("href")
    ).toBe("/backup");
  });
  it("downloads an empty JSON collection without unrelated query errors blocking it", async () => {
    render(<Export />);
    const button = screen.getByRole("button", { name: "Export now" });
    expect(button.getAttribute("disabled")).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    expect(mocks.success).toHaveBeenCalledWith(
      "Collection export download started."
    );
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it("never exports a fake empty archive after a failed Notebook query", async () => {
    mocks.export.mockResolvedValue({
      error: new Error("Notebook export failed"),
    });
    render(<Export />);
    fireEvent.click(screen.getByRole("button", { name: "Export now" }));
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith("Notebook export failed")
    );
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
  });
});
