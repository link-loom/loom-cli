import { useEffect, useMemo, useRef, useState } from "react";

import { useListState } from "@link-loom/react-sdk";

import { useCopy, useLocale } from "@i18n/index";

const PAGE_SIZES = [10, 20, 50];
const SORT_DIRECTIONS = ["asc", "desc"];
const DAY_IN_MS = 86400000;
const NEWEST = { field: "created", direction: "desc" };
// What "reset filters" leaves alone, and what each kind of filter is when empty.
const VIEW_STATE = ["q", "page", "size"];
const EMPTY_BY_KIND = { list: [], flag: false, text: "" };

const CREATED_OPTIONS = [
  { id: "any", copyKey: "anyTime", days: 0 },
  { id: "last7", copyKey: "last7Days", days: 7 },
  { id: "last30", copyKey: "last30Days", days: 30 },
];

// What the address keeps, so a refresh or a shared link opens the same list.
const LIST_STATE = { q: "text", status: "list", created: "text", sort: "text", deleted: "flag", page: "text", size: "text" };

/**
 * The server-side list of a CRUD screen: the state kept in the address, the records it asks for and the
 * props `DataCollection` takes.
 *
 *   load(query, values)  asks the service; `query` carries page, sort, search, status and date filters
 *   loadStatuses()       the statuses a person may set or filter by, asked once
 *   byStatus             false when the backend cannot filter by status
 *   ready                false while the screen does not know yet whose records to ask for
 *   nameField            the column that names a record, offered as a sort
 *   sortFields           columns the backend can order by
 *   byDate               false when the backend can neither order nor filter by creation date
 *   searchPlaceholder    without it the screen has no search, for records that hold no text of their own
 *   extraState           the filters only this screen has, as `useListState` declares them
 *   extraSections        (values, change) => the filter sections of those
 */
export default function useCollectionList({
  load,
  loadStatuses,
  nameField = "name",
  sortFields = [],
  byDate = true,
  byStatus = true,
  searchPlaceholder,
  extraState = {},
  extraSections,
  ready = true,
}) {
  const copy = useCopy();
  const { locale } = useLocale();
  const { values, setValues, key: listKey } = useListState({ ...LIST_STATE, ...extraState });
  const fetchIdRef = useRef(0);

  const [rows, setRows] = useState([]);
  const [rowCount, setRowCount] = useState(0);
  const [statuses, setStatuses] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadFailure, setLoadFailure] = useState(null);

  const listCopy = copy.shared.collectionList;
  const [sortField, sortDirection] = values.sort.split(".");
  const isSortable = sortField === "created" || sortField === nameField || sortFields.includes(sortField);
  const sort = isSortable && SORT_DIRECTIONS.includes(sortDirection) ? { field: sortField, direction: sortDirection } : NEWEST;
  const createdWithin = CREATED_OPTIONS.find((option) => option.id === values.created) || CREATED_OPTIONS[0];
  // Stable between renders: the Command Center registers the page again when it changes.
  const paginationModel = useMemo(
    () => ({
      page: Math.max(Number(values.page) - 1 || 0, 0),
      pageSize: PAGE_SIZES.includes(Number(values.size)) ? Number(values.size) : PAGE_SIZES[0],
    }),
    [values.page, values.size]
  );

  // Every narrowing or ordering of the list starts again on its first page.
  const change = (patch) => setValues({ page: "", ...patch });

  const changeSort = ({ field, direction }) => {
    const isNewest = field === NEWEST.field && direction === NEWEST.direction;
    change({ sort: isNewest ? "" : `${field}.${direction}` });
  };

  const buildQuery = () => {
    const query = {
      page: paginationModel.page + 1,
      pageSize: paginationModel.pageSize,
      sort: [{ key: sort.field === "created" ? "created.timestamp" : sort.field, direction: sort.direction }],
    };
    const statusNames = values.status.length && values.deleted ? [...values.status, "deleted"] : values.status;

    if (values.q.trim()) {
      query.query = values.q.trim();
    }

    if (statusNames.length) {
      query.include_status = statusNames.join(",");
    }

    if (!values.deleted) {
      query.exclude_status = "deleted";
    }

    if (createdWithin.days) {
      query.created_from = String(Date.now() - createdWithin.days * DAY_IN_MS);
    }

    return query;
  };

  const reload = async () => {
    const fetchId = ++fetchIdRef.current;
    setLoading(true);
    setLoadFailure(null);

    const response = await load(buildQuery(), values).catch((failure) => failure);

    if (fetchId !== fetchIdRef.current) return;

    setLoading(false);
    setLoadFailure(response?.success ? null : response || true);
    setRows(response?.success ? response.result?.items || [] : []);
    setRowCount(response?.success ? response.result?.totalItems || 0 : 0);
  };

  const fetchStatuses = async () => {
    const response = await loadStatuses?.().catch(() => null);
    setStatuses(response?.result || {});
  };

  const emptyFilters = Object.fromEntries(
    Object.entries({ ...LIST_STATE, ...extraState })
      .filter(([name]) => !VIEW_STATE.includes(name))
      .map(([name, kind]) => [name, EMPTY_BY_KIND[kind]])
  );

  const statusOptions = Object.values(statuses)
    .filter((status) => status?.name && status.name !== "deleted")
    .map((status) => ({ id: status.name, label: status.title || status.name }));

  const sortOptions = [
    { id: "newest", label: listCopy.newest, field: "created", direction: "desc" },
    { id: "oldest", label: listCopy.oldest, field: "created", direction: "asc" },
    nameField && { id: "name", label: listCopy.byName, field: nameField, direction: "asc" },
  ].filter(Boolean);

  const filterSections = [
    byStatus &&
      statusOptions.length > 0 && {
        id: "status",
        label: listCopy.status,
        multiple: true,
        options: statusOptions,
        value: values.status,
        onChange: (status) => change({ status }),
        active: values.status.length > 0,
      },
    ...(extraSections?.(values, change) || []),
    byDate && {
      id: "created",
      label: listCopy.createdWithin,
      options: CREATED_OPTIONS.map((option) => ({ id: option.id, label: listCopy[option.copyKey] })),
      value: createdWithin.id,
      onChange: (created) => change({ created: created === "any" ? "" : created }),
      active: createdWithin.days > 0,
    },
    byDate && {
      id: "sort",
      label: listCopy.sortBy,
      options: sortOptions,
      value: sortOptions.find((option) => option.field === sort.field && option.direction === sort.direction)?.id,
      onChange: (id) => changeSort(sortOptions.find((option) => option.id === id)),
    },
    {
      id: "deleted",
      kind: "switch",
      label: listCopy.showDeleted,
      checked: values.deleted,
      onChange: (deleted) => change({ deleted }),
      active: values.deleted,
    },
  ].filter(Boolean);

  useEffect(() => {
    if (ready) reload();
  }, [listKey, ready]);

  useEffect(() => {
    if (ready) fetchStatuses();
  }, [ready]);

  return {
    rows,
    setRows,
    rowCount,
    statuses,
    loading,
    listKey,
    paginationModel,
    showDeleted: values.deleted,
    setShowDeleted: (next) => change({ deleted: typeof next === "function" ? next(values.deleted) : next }),
    reload,
    collectionProps: {
      rows,
      loading,
      locale,
      error: loadFailure,
      onRetry: reload,
      search: searchPlaceholder && {
        value: values.q,
        onChange: (query) => change({ q: query }),
        placeholder: searchPlaceholder,
      },
      filters: { sections: filterSections, onReset: () => change(emptyFilters) },
      filtered: Boolean(values.q) || filterSections.some((section) => section.active),
      onClearFilters: () => change({ ...emptyFilters, q: "" }),
      paginationMode: "server",
      rowCount,
      paginationModel,
      onPaginationModelChange: (model) =>
        setValues({
          page: model.page ? model.page + 1 : "",
          size: model.pageSize === PAGE_SIZES[0] ? "" : model.pageSize,
        }),
      pageSizeOptions: PAGE_SIZES,
      sortingMode: "server",
      sortModel: sort.field === "created" ? [] : [{ field: sort.field, sort: sort.direction }],
      onSortModelChange: ([model]) => changeSort(model?.sort ? { field: model.field, direction: model.sort } : NEWEST),
    },
  };
}
