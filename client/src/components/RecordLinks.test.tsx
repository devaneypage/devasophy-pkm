import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ query: vi.fn(), refetch: vi.fn(), toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn() } }));
vi.mock("sonner", () => ({ toast: mock.toast }));
vi.mock("@/lib/trpc", () => ({
  trpc: { links: { forRecord: { useQuery: mock.query } } },
}));
import RecordLinks from "./RecordLinks";

const outgoing = {
  id: 10,
  userId: 7,
  sourceType: "notebook",
  sourceId: 1,
  targetType: "lexicon",
  targetId: 2,
  linkType: "supports",
  perspective: "outgoing",
  createdAt: new Date(),
  opposite: {
    type: "lexicon",
    id: 2,
    title: "Aletheia",
    href: "/lexicon/2",
    available: true,
  },
};
const incoming = {
  ...outgoing,
  id: 11,
  sourceType: "document",
  sourceId: 3,
  targetType: "notebook",
  targetId: 1,
  perspective: "incoming",
  opposite: {
    type: "document",
    id: 3,
    title: "Learning essay",
    href: "/documents?documentId=3",
    available: true,
  },
};

beforeEach(() => {
  mock.query.mockReset();
  mock.refetch.mockReset();
  Object.values(mock.toast).forEach(mock => mock.mockReset());
  mock.query.mockReturnValue({
    data: [outgoing, incoming],
    isLoading: false,
    error: null,
  });
});
afterEach(cleanup);

describe("RecordLinks", () => {
  it("offers an accessible quiet retry, locks double submission and retains safe inline errors", async () => {
    let reject!: (error: Error) => void;
    mock.refetch.mockReturnValue(new Promise((_resolve, decline) => { reject = decline; }));
    mock.query.mockReturnValue({ data: [outgoing], error: new Error("PRIVATE server error"), isLoading: false, refetch: mock.refetch });
    render(<RecordLinks recordType="notebook" recordId={1} />);
    const retry = screen.getByRole("button", { name: "Retry loading links" }) as HTMLButtonElement;
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(mock.refetch).toHaveBeenCalledTimes(1);
    expect(retry.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("Loading links");
    expect(screen.queryByRole("link")).toBeNull();
    await act(async () => { reject(new Error("PRIVATE retry error")); });
    expect(screen.getByRole("alert").textContent).toContain("Could not load links");
    expect(screen.queryByText(/PRIVATE/)).toBeNull();
    expect((screen.getByRole("button", { name: "Retry loading links" }) as HTMLButtonElement).disabled).toBe(false);
    Object.values(mock.toast).forEach(mock => expect(mock).not.toHaveBeenCalled());
  });

  it("does not let an obsolete retry end the new record's retry", async () => {
    const completions: Array<() => void> = [];
    mock.refetch.mockImplementation(() => new Promise<void>(resolve => { completions.push(resolve); }));
    mock.query.mockReturnValue({ error: new Error("failure"), isLoading: false, refetch: mock.refetch });
    const view = render(<RecordLinks recordType="notebook" recordId={1} />);
    fireEvent.click(screen.getByRole("button", { name: "Retry loading links" }));
    view.rerender(<RecordLinks recordType="document" recordId={2} />);
    fireEvent.click(screen.getByRole("button", { name: "Retry loading links" }));
    await act(async () => { completions[0](); });
    expect(screen.getByRole("status")).toBeTruthy();
    await act(async () => { completions[1](); });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("queries the current endpoint and renders outgoing and incoming navigable labels", () => {
    render(<RecordLinks recordType="notebook" recordId={1} />);
    expect(mock.query).toHaveBeenCalledWith(
      { recordType: "notebook", recordId: 1 },
      { enabled: true }
    );
    const outgoingGroup = screen.getByRole("region", {
      name: "Outgoing links",
    });
    const incomingGroup = screen.getByRole("region", {
      name: "Incoming links / backlinks",
    });
    expect(within(outgoingGroup).getByText("Supports →")).toBeTruthy();
    expect(within(incomingGroup).getByText("Supported by ←")).toBeTruthy();
    const termLink = within(outgoingGroup).getByRole("link", {
      name: "Aletheia",
    });
    expect(termLink.getAttribute("href")).toBe("/lexicon/2");
    expect(termLink.className).toContain("focus-visible:");
    expect(
      within(incomingGroup)
        .getByRole("link", { name: "Learning essay" })
        .getAttribute("href")
    ).toBe("/documents?documentId=3");
  });

  it("honors backward defines semantics without changing stored direction", () => {
    mock.query.mockReturnValue({
      data: [
        { ...outgoing, linkType: "defines" },
        { ...incoming, linkType: "defines" },
      ],
      isLoading: false,
    });
    render(<RecordLinks recordType="notebook" recordId={1} />);
    expect(
      within(screen.getByRole("region", { name: "Outgoing links" })).getByText(
        "Defined by ←"
      )
    ).toBeTruthy();
    expect(
      within(
        screen.getByRole("region", { name: "Incoming links / backlinks" })
      ).getByText("Defines →")
    ).toBeTruthy();
  });

  it("retains directional custom relationships instead of declaring symmetry", () => {
    mock.query.mockReturnValue({
      data: [
        { ...outgoing, linkType: "builds_on" },
        { ...incoming, linkType: "builds_on" },
      ],
      isLoading: false,
    });
    render(<RecordLinks recordType="notebook" recordId={1} />);
    expect(screen.getByText("Builds On →")).toBeTruthy();
    expect(screen.getByText("Incoming relationship: Builds On ←")).toBeTruthy();
    expect(screen.queryByText(/↔/)).toBeNull();
  });

  it("marks orphaned records unavailable without rendering a broken or foreign link", () => {
    mock.query.mockReturnValue({
      data: [
        {
          ...outgoing,
          opposite: {
            type: "lexicon",
            id: 2,
            title: null,
            href: null,
            available: false,
          },
        },
      ],
      isLoading: false,
    });
    render(<RecordLinks recordType="notebook" recordId={1} />);
    expect(screen.getByText("Unavailable lexicon record #2")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("announces loading without rendering stale labels", () => {
    mock.query.mockReturnValue({ data: [outgoing], isLoading: true });
    render(<RecordLinks recordType="notebook" recordId={1} />);
    expect(screen.getByRole("status").textContent).toContain("Loading links");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("status").querySelector("svg")?.getAttribute("class")).toContain("motion-safe:animate-spin");
    expect(screen.getByRole("status").querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    Object.values(mock.toast).forEach(mock => expect(mock).not.toHaveBeenCalled());
  });

  it("announces errors without exposing raw server messages", () => {
    mock.query.mockReturnValue({
      data: [outgoing],
      isLoading: false,
      error: { message: "SECRET internal failure" },
    });
    render(<RecordLinks recordType="notebook" recordId={1} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not load links"
    );
    expect(screen.queryByText(/SECRET/)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders a useful empty state and disables invalid record queries", () => {
    mock.query.mockReturnValue({ data: [], isLoading: false });
    const view = render(<RecordLinks recordType="lexicon" recordId={2} />);
    expect(screen.getByText("No outgoing links yet.")).toBeTruthy();
    expect(screen.getByText("No incoming links yet.")).toBeTruthy();
    view.rerender(<RecordLinks recordType="lexicon" recordId={0} />);
    expect(mock.query).toHaveBeenLastCalledWith(
      { recordType: "lexicon", recordId: 0 },
      { enabled: false }
    );
  });
});
