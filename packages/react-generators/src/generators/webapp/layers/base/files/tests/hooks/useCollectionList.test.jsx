import { act, waitFor } from "@testing-library/react";

import en from "@i18n/en";
import useCollectionList from "@hooks/useCollectionList.hook";
import { renderWithProviders } from "@tests/support/render";

const listCopy = en.shared.collectionList;
const statuses = { active: { name: "active", title: "Active" }, deleted: { name: "deleted", title: "Deleted" } };
const loaded = () => jest.fn().mockResolvedValue({ success: true, result: { items: [{ id: "1" }], totalItems: 1 } });

const renderList = ({ address = "/", load = loaded(), ...options } = {}) => {
  const result = { current: null };
  const loadStatuses = jest.fn().mockResolvedValue({ result: statuses });

  function Probe() {
    result.current = useCollectionList({ load, loadStatuses, ...options });
    return null;
  }

  renderWithProviders(<Probe />, { route: address });
  return { result, load };
};

const sectionsOf = (result) => result.current.collectionProps.filters.sections;

describe("useCollectionList", () => {
  it("asks for the newest records and leaves the deleted ones out", async () => {
    const { result, load } = renderList();

    await waitFor(() => expect(result.current.rows).toEqual([{ id: "1" }]));
    expect(load.mock.calls[0][0]).toEqual({
      page: 1,
      pageSize: 10,
      sort: [{ key: "created.timestamp", direction: "desc" }],
      exclude_status: "deleted",
    });
    expect(result.current.rowCount).toBe(1);
    expect(result.current.collectionProps.search).toBeUndefined();
  });

  it("reads the search, filters and page the address carries", async () => {
    const { load } = renderList({
      address: "/?q=alpha&status=active&deleted=true&sort=slug.asc&page=2&size=20",
      sortFields: ["slug"],
      searchPlaceholder: listCopy.search,
    });

    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(load.mock.calls[0][0]).toEqual({
      page: 2,
      pageSize: 20,
      sort: [{ key: "slug", direction: "asc" }],
      query: "alpha",
      include_status: "active,deleted",
    });
  });

  it("offers the statuses but not the deleted one, which has its own switch", async () => {
    const { result } = renderList();

    await waitFor(() => expect(sectionsOf(result)[0].id).toBe("status"));
    expect(sectionsOf(result)[0].options).toEqual([{ id: "active", label: "Active" }]);
  });

  it("goes back to the first page when a filter narrows the list", async () => {
    const { result, load } = renderList({ address: "/?page=3" });
    await waitFor(() => expect(load).toHaveBeenCalled());

    act(() => result.current.setShowDeleted(true));

    await waitFor(() => expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }), expect.anything()));
    expect(result.current.showDeleted).toBe(true);
  });

  it("keeps the statuses but no status filter when the backend has none", async () => {
    const { result } = renderList({ byStatus: false });
    await waitFor(() => expect(result.current.statuses).toEqual(statuses));

    expect(sectionsOf(result).map((section) => section.id)).not.toContain("status");
  });

  it("offers no date filter nor order when the backend has neither", async () => {
    const { result, load } = renderList({ byDate: false });
    await waitFor(() => expect(load).toHaveBeenCalled());

    expect(sectionsOf(result).map((section) => section.id)).not.toEqual(expect.arrayContaining(["created", "sort"]));
  });

  it("waits until the screen knows whose records to ask for", () => {
    const { load } = renderList({ ready: false });

    expect(load).not.toHaveBeenCalled();
  });

  it("keeps the failure so the screen can offer to retry", async () => {
    const failure = new Error("The backend is down");
    const { result } = renderList({ load: jest.fn().mockRejectedValue(failure) });

    await waitFor(() => expect(result.current.collectionProps.error).toBe(failure));
    expect(result.current.rows).toEqual([]);
  });
});
