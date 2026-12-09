import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
const m = vi.hoisted(() => ({
  refs: [] as any[],
  candidates: [] as any[],
  warnings: [] as string[],
  set: vi.fn(),
  refetch: vi.fn(),
  error: null as Error | null,
  pending: false,
  fail: false,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    actionReferences: {
      forRecord: {
        useQuery: () => ({
          data: { references: m.refs, warnings: m.warnings },
          isLoading: false,
          error: m.error,
          refetch: m.refetch,
        }),
      },
      search: {
        useQuery: () => ({
          data: m.candidates,
          isLoading: false,
          isFetching: false,
          error: null,
          refetch: m.refetch,
        }),
      },
      set: {
        useMutation: (options: any) => ({
          isPending: m.pending,
          mutateAsync: async (input: any) => {
            m.set(input);
            if (m.fail) throw new Error("Reference save failed");
            options?.onSuccess?.({ references: input.references });
            return { references: input.references };
          },
        }),
      },
    },
  },
}));
import KnowledgeReferences from "./KnowledgeReferences";
const fixtures = [
  {
    type: "notebook",
    id: 1,
    title: "Notebook passage",
    href: "/notebook/1",
    available: true,
  },
  {
    type: "lexicon",
    id: 2,
    title: "Aletheia",
    href: "/lexicon/2",
    available: true,
  },
  {
    type: "document",
    id: 3,
    title: "Essay",
    href: "/documents?documentId=3",
    available: true,
  },
];
afterEach(cleanup);
beforeEach(() => {
  m.refs = [...fixtures];
  m.candidates = [...fixtures];
  m.warnings = [];
  m.error = null;
  m.pending = false;
  m.fail = false;
  vi.clearAllMocks();
});
describe("KnowledgeReferences", () => {
  it("renders exact hrefs and unavailable references without an anchor", () => {
    m.refs.push({
      type: "document",
      id: 9,
      title: null,
      href: null,
      available: false,
    });
    render(<KnowledgeReferences recordType="project" recordId={10} />);
    expect(
      screen
        .getByRole("link", { name: /Notebook passage/ })
        .getAttribute("href")
    ).toBe("/notebook/1");
    expect(
      screen.getByRole("link", { name: /Aletheia/ }).getAttribute("href")
    ).toBe("/lexicon/2");
    expect(
      screen.getByRole("link", { name: /Essay/ }).getAttribute("href")
    ).toBe("/documents?documentId=3");
    expect(screen.getByText(/Unavailable document/)).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });
  it("clears saved references with an explicit empty array", async () => {
    render(<KnowledgeReferences recordType="project" recordId={10} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit references" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    fireEvent.click(screen.getByRole("button", { name: "Save references" }));
    await waitFor(() =>
      expect(m.set).toHaveBeenCalledWith({
        recordType: "project",
        recordId: 10,
        references: [],
      })
    );
  });
  it("selects a candidate once and preserves draft selection during a reload", async () => {
    m.refs = [];
    const view = render(
      <KnowledgeReferences recordType="task" recordId={20} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit references" }));
    fireEvent.change(screen.getByLabelText("Search knowledge records"), {
      target: { value: "Essay" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Add Essay" }));
    m.refs = [fixtures[0]];
    view.rerender(<KnowledgeReferences recordType="task" recordId={20} />);
    fireEvent.click(screen.getByRole("button", { name: "Save references" }));
    await waitFor(() =>
      expect(m.set).toHaveBeenCalledWith({
        recordType: "task",
        recordId: 20,
        references: [{ type: "document", id: 3 }],
      })
    );
  });
  it("keeps a failed draft for retry with visible feedback", async () => {
    m.fail = true;
    render(<KnowledgeReferences recordType="task" recordId={20} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit references" }));
    fireEvent.click(screen.getByRole("button", { name: "Save references" }));
    expect(await screen.findByText("Reference save failed")).toBeTruthy();
    m.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Save references" }));
    await waitFor(() => expect(m.set).toHaveBeenCalledTimes(2));
  });
  it("requires deliberate acknowledgement before replacing unsupported legacy data", async () => {
    m.warnings = [
      "Some legacy references are unsupported and are not shown. Saving will replace them with this selection.",
    ];
    render(<KnowledgeReferences recordType="project" recordId={10} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit references" }));
    expect(
      (
        screen.getByRole("button", {
          name: "Save references",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(
      (
        screen.getByRole("button", {
          name: "Save references",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I understand saving replaces unsupported or unreadable legacy references/,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Save references" }));
    await waitFor(() =>
      expect(m.set).toHaveBeenCalledWith({
        recordType: "project",
        recordId: 10,
        references: [],
      })
    );
  });
  it("shows hydration retry and locks editing while pending", () => {
    m.error = new Error("Could not load references");
    const view = render(
      <KnowledgeReferences recordType="task" recordId={20} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry references" }));
    expect(m.refetch).toHaveBeenCalled();
    m.error = null;
    view.rerender(<KnowledgeReferences recordType="task" recordId={20} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit references" }));
    m.pending = true;
    view.rerender(<KnowledgeReferences recordType="task" recordId={20} />);
    expect(
      (
        screen.getByRole("button", {
          name: /Saving references/,
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      document.querySelector(".motion-reduce\\:animate-none")
    ).toBeTruthy();
  });
});
