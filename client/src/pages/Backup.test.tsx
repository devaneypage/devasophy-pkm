import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  act,
  cleanup,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  export: vi.fn(),
  preview: vi.fn(),
  restore: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error },
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({ invalidate: mocks.invalidate }),
    backup: {
      export: {
        useQuery: () => ({ refetch: mocks.export, isFetching: false }),
      },
      preview: {
        useMutation: () => ({ mutateAsync: mocks.preview, isPending: false }),
      },
      restore: {
        useMutation: () => ({ mutateAsync: mocks.restore, isPending: false }),
      },
    },
  },
}));
import Backup from "./Backup";
const preview = {
  checksum: "a".repeat(64),
  totalRecords: 2,
  counts: { documents: 2 },
  warnings: ["Repeated restores create new copies."],
};
function file(
  json = '{"format":"devanomy-pkm","version":1}',
  size = json.length
) {
  return { name: "archive.json", size, text: vi.fn(async () => json) };
}
function choose(selected = file()) {
  fireEvent.change(screen.getByLabelText("Backup JSON file"), {
    target: { files: [selected] },
  });
}
async function prepare() {
  choose();
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Validate and preview" })
        .getAttribute("disabled")
    ).toBeNull()
  );
  fireEvent.click(screen.getByRole("button", { name: "Validate and preview" }));
  await screen.findByText("Restore preview");
}
beforeEach(() => {
  Object.values(mocks).forEach(fn => fn.mockReset());
  mocks.export.mockResolvedValue({
    data: {
      format: "devanomy-pkm",
      version: 1,
      collections: { documents: [] },
    },
  });
  mocks.preview.mockResolvedValue(preview);
  mocks.restore.mockResolvedValue({
    restoredRecords: 2,
    counts: { documents: 2 },
    warnings: [],
  });
  mocks.invalidate.mockResolvedValue(undefined);
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:test-backup"),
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
describe("Backup and restore workspace", () => {
  it("downloads a versioned archive and gives success feedback", async () => {
    render(<Backup />);
    fireEvent.click(
      screen.getByRole("button", { name: "Download full backup" })
    );
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    expect(mocks.success).toHaveBeenCalledWith(
      expect.stringMatching(/download/i)
    );
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-backup");
  });
  it("never downloads empty fallback data after an export API failure", async () => {
    mocks.export.mockResolvedValue({ error: new Error("Export failed") });
    render(<Backup />);
    fireEvent.click(
      screen.getByRole("button", { name: "Download full backup" })
    );
    await screen.findByText("Export failed");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalled();
  });
  it("validates the selected payload and gates restore behind explicit confirmation", async () => {
    render(<Backup />);
    await prepare();
    expect(mocks.preview).toHaveBeenCalledWith({
      json: '{"format":"devanomy-pkm","version":1}',
    });
    expect(
      screen.getByText("Repeated restores create new copies.")
    ).toBeTruthy();
    const restore = screen.getByRole("button", {
      name: "Restore as new copies",
    });
    expect(restore.getAttribute("disabled")).not.toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /I understand/ }));
    fireEvent.click(restore);
    await waitFor(() =>
      expect(mocks.restore).toHaveBeenCalledWith({
        json: '{"format":"devanomy-pkm","version":1}',
        checksum: preview.checksum,
        confirmed: true,
      })
    );
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith(
        expect.stringMatching(/2 records restored/i)
      )
    );
    expect(mocks.invalidate).toHaveBeenCalled();
    expect(screen.queryByText("Restore preview")).toBeNull();
  });
  it("invalidates a preview and acknowledgement when selecting another file", async () => {
    render(<Backup />);
    await prepare();
    fireEvent.click(screen.getByRole("checkbox", { name: /I understand/ }));
    choose(file('{"version":2}'));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Validate and preview" })
          .getAttribute("disabled")
      ).toBeNull()
    );
    expect(screen.queryByText("Restore preview")).toBeNull();
    expect(mocks.restore).not.toHaveBeenCalled();
  });
  it("ignores preview responses for replaced files", async () => {
    let resolve!: (value: typeof preview) => void;
    mocks.preview.mockReturnValue(
      new Promise(done => {
        resolve = done;
      })
    );
    render(<Backup />);
    choose();
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Validate and preview" })
          .getAttribute("disabled")
      ).toBeNull()
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Validate and preview" })
    );
    choose(file('{"version":2}'));
    await act(async () => resolve(preview));
    expect(screen.queryByText("Restore preview")).toBeNull();
    expect(mocks.success).not.toHaveBeenCalled();
  });
  it("rejects oversized files before reading or sending their contents", async () => {
    const selected = file("{}", 25 * 1024 * 1024);
    render(<Backup />);
    choose(selected);
    await screen.findByText(/Backup file exceeds/);
    expect(selected.text).not.toHaveBeenCalled();
    expect(mocks.preview).not.toHaveBeenCalled();
  });
  it("shows validation errors without enabling restore", async () => {
    mocks.preview.mockRejectedValue(new Error("Unsupported backup version"));
    render(<Backup />);
    choose();
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Validate and preview" })
          .getAttribute("disabled")
      ).toBeNull()
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Validate and preview" })
    );
    await screen.findByText("Unsupported backup version");
    expect(screen.queryByText("Restore preview")).toBeNull();
  });
  it("keeps final skip warnings visible even if cache refresh fails", async () => {
    mocks.restore.mockResolvedValue({
      restoredRecords: 1,
      counts: { documents: 1 },
      warnings: ["Existing workspace preferences were kept."],
    });
    mocks.invalidate.mockRejectedValue(new Error("Cache refresh failed"));
    render(<Backup />);
    await prepare();
    fireEvent.click(screen.getByRole("checkbox", { name: /I understand/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Restore as new copies" })
    );
    await screen.findByText("Existing workspace preferences were kept.");
    expect(mocks.success).toHaveBeenCalledWith(
      expect.stringMatching(/1 records restored/)
    );
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it("locks restore against repeated clicks even when mutation state lags", async () => {
    mocks.restore.mockReturnValue(new Promise(() => {}));
    render(<Backup />);
    await prepare();
    fireEvent.click(screen.getByRole("checkbox", { name: /I understand/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Restore as new copies" })
    );
    expect(
      screen.getByLabelText("Backup JSON file").getAttribute("disabled")
    ).not.toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Restoring/);
    expect(mocks.restore).toHaveBeenCalledTimes(1);
  });
});
