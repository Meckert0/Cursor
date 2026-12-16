import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getLibraryTablePreferences,
  updateLibraryTablePreferences,
  type LibraryComponentDto,
  type LibraryTablePreferencesDto
} from "@/lib/api";
import { ItemDatabaseViewer, type ItemDatabaseViewerProps } from "./item-database-viewer";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api")>(),
  getLibraryTablePreferences: vi.fn(),
  updateLibraryTablePreferences: vi.fn()
}));

const scope = "admin_item_database_wire";
const load = vi.mocked(getLibraryTablePreferences);
const save = vi.mocked(updateLibraryTablePreferences);
const item: LibraryComponentDto = {
  id: "wire", category: "wire", family: "Test", partNumber: "W-1", description: "White wire",
  isActive: true, isReviewed: true, stockStatus: "unknown", attributes: { color: "White" },
  createdByUserId: "admin", createdAt: "", lastEditedByUserId: "admin", lastEditedAt: "", updatedAt: ""
};

function mount(user = "admin") {
  return render(
    <ItemDatabaseViewer
      currentUserId={user}
      visibleCategories={["wire"]}
      categoryLabel={{ wire: "Wire" } as ItemDatabaseViewerProps["categoryLabel"]}
      items={[item]}
      expandMatchingCategories
      editAction={vi.fn()}
      createAction={vi.fn()}
      deleteAction={vi.fn()}
    />
  );
}

function headers() {
  return screen.getAllByRole("columnheader").map(header => header.textContent);
}

function moveColorBeforeFamily() {
  const source = screen.getByText("Color");
  const target = screen.getByText("Family").closest("th")!;
  const dataTransfer = { setData: vi.fn() };
  fireEvent.dragStart(source, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, { dataTransfer });
  fireEvent.dragEnd(source);
}

function resizeColor(delta: number) {
  fireEvent.mouseDown(screen.getByRole("separator", { name: "Resize Color column" }), { clientX: 200 });
  fireEvent.mouseMove(document, { clientX: 200 + delta });
  fireEvent.mouseUp(document, { clientX: 200 + delta });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  load.mockResolvedValue(null);
  save.mockImplementation(async payload => ({ ...payload, updatedAt: new Date().toISOString() }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  window.localStorage.clear();
});

describe("admin item table layout", () => {
  it("keeps a drag and resize across an immediate refresh, even if the server is unavailable", async () => {
    const first = mount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    moveColorBeforeFamily();
    resizeColor(80);
    expect(headers().slice(0, 3)).toEqual(["Part number", "Color", "Family"]);
    expect(screen.getByText("Color").closest("th")).toHaveStyle({ width: "200px" });
    fireEvent(window, new Event("pagehide"));
    first.unmount();
    expect(save).toHaveBeenCalledTimes(1);
    const payload = save.mock.calls[0][0];
    expect(payload.scope).toBe(scope);
    expect(payload.columnOrder.slice(0, 3)).toEqual(["partNumber", "color", "family"]);
    expect(payload.columnWidths).toEqual({ color: 200 });
    expect(payload.keepalive).toBe(true);

    load.mockRejectedValue(new Error("offline"));
    const second = mount();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(headers().slice(0, 3)).toEqual(["Part number", "Color", "Family"]);
    expect(screen.getByText("Color").closest("th")).toHaveStyle({ width: "200px" });
    second.unmount();
    mount("another-admin");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(headers().slice(0, 2)).toEqual(["Part number", "Family"]);
    expect(screen.getByText("Color").closest("th")).toHaveStyle({ width: "120px" });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("restores account preferences in saved order, keeps Part number first and appends new columns", async () => {
    load.mockResolvedValue({
      scope, columnOrder: ["color", "removed", "partNumber", "patchcordCode", "color"],
      columnWidths: { color: 231, patchcordCode: 190 },
      updatedAt: "2026-05-19T12:00:00Z"
    });
    const first = mount();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(headers().slice(0, 4)).toEqual(["Part number", "Color", "Patchcord code", "Family"]);
    expect(screen.getByText("Color").closest("th")).toHaveStyle({ width: "231px" });
    expect(screen.getByText("Patchcord code").closest("th")).toHaveStyle({ width: "190px" });
    fireEvent(window, new Event("pagehide"));
    first.unmount();
    load.mockRejectedValue(new Error("offline"));
    mount();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(headers().slice(0, 4)).toEqual(["Part number", "Color", "Patchcord code", "Family"]);
    expect(screen.getByText("Color").closest("th")).toHaveStyle({ width: "231px" });
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps edits made before a delayed preference load and saves widths accepted by the API", async () => {
    let resolveLoad!: (value: LibraryTablePreferencesDto) => void;
    load.mockReturnValue(new Promise(resolve => { resolveLoad = resolve; }));
    mount();
    moveColorBeforeFamily();
    resizeColor(-100);
    await act(async () => {
      resolveLoad({ scope, columnOrder: ["family", "color"], columnWidths: { color: 180 } });
    });
    expect(headers().slice(0, 3)).toEqual(["Part number", "Color", "Family"]);
    expect(screen.getByText("Color").closest("th")).toHaveStyle({ width: "60px" });
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].columnWidths).toEqual({ color: 60 });
    expect(save.mock.calls[0][0].columnOrder.slice(0, 3)).toEqual(["partNumber", "color", "family"]);
  });
});
