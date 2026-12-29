import SecurityApiKeyService from "@services/security/api-key/security-api-key.service";

const ok = (result) => ({ success: true, result });

describe("SecurityApiKeyService", () => {
  let service;
  let get;

  beforeEach(() => {
    service = new SecurityApiKeyService();
    get = jest.fn().mockResolvedValue({ data: ok({ items: [{ id: "a" }], totalItems: 1 }) });
    jest.spyOn(service, "request").mockReturnValue({ get });
  });

  it("lists a page of the organization's keys, without the deleted ones", async () => {
    await expect(service.list({ organizationId: "org-1", page: 2, pageSize: 20 })).resolves.toEqual({
      items: [{ id: "a" }],
      totalItems: 1,
    });
    expect(get.mock.calls[0][0]).toBe(
      "http://backend.test/security/api-key/organization-id?queryselector=organization-id&search=org-1&organization_id=org-1&exclude_status=deleted&page=2&pageSize=20"
    );
  });

  it("asks for the deleted ones too when the filter is cleared", async () => {
    await service.list({ organizationId: "org-1", showDeleted: true });

    expect(get.mock.calls[0][0]).not.toContain("exclude_status=deleted");
  });

  it("reads one by id", async () => {
    await expect(service.read({ id: "a", organizationId: "org-1" })).resolves.toEqual({ record: { id: "a" } });
  });

  it("throws the backend's message when a read fails", async () => {
    get.mockResolvedValue({ data: { success: false, message: "Not allowed" } });

    await expect(service.list({ organizationId: "org-1" })).rejects.toThrow("Not allowed");
  });

  it("rotates on its own route and revokes by id", async () => {
    const post = jest.spyOn(service, "post").mockResolvedValue(ok({ id: "a", key: "new" }));
    const remove = jest.spyOn(service, "delete").mockResolvedValue(ok({ id: "a" }));

    await expect(service.rotate("a")).resolves.toEqual({ id: "a", key: "new" });
    await service.revoke("a");

    expect(post).toHaveBeenCalledWith({ id: "a" }, { endpoint: "/security/api-key/rotate" });
    expect(remove).toHaveBeenCalledWith({ id: "a" });
  });
});
