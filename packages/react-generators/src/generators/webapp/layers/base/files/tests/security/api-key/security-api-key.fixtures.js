// A saved API key as the backend answers it, and the statuses it can take.

export const STATUSES = Object.freeze({
  active: { id: 1, name: "active", title: "Active", color: "#2e7d32" },
  inactive: { id: 2, name: "inactive", title: "Inactive", color: "#757575" },
  deleted: { id: 3, name: "deleted", title: "Deleted", color: "#d32f2f" },
});

export const RECORD = Object.freeze({
  id: "security-api-key-1",
  name: "SAP production",
  key_hint: "key_0123…cdef",
  scopes: ["data.write", "data.read"],
  status: STATUSES.active,
  created: { timestamp: "1700000000000" },
});

/** A stand-in for SecurityApiKeyService: every method a Jest mock. */
export const serviceMock = () => ({
  list: jest.fn(),
  read: jest.fn(),
  statuses: jest.fn(),
  add: jest.fn(),
  edit: jest.fn(),
  rotate: jest.fn(),
  revoke: jest.fn(),
});
