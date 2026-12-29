import { BaseApi } from "@link-loom/react-sdk";

import { pageOf, recordOf, resultOf } from "@utils/response.utils";

const ENDPOINT = "/security/api-key";

/**
 * The organization's API keys on the app's backend. The backend answers: GET /security/api-key/<queryselector>
 * (organization-id, id, status), POST, PATCH and DELETE /security/api-key, and POST /security/api-key/rotate.
 * The value of a key (`key`) only comes back when it is created or rotated.
 */
export default class SecurityApiKeyService extends BaseApi {
  constructor(args) {
    super(args);

    this.serviceEndpoints = {
      baseUrl: import.meta.env.VITE_APP_BACKEND_URL,
      get: `${ENDPOINT}/`,
      create: ENDPOINT,
      update: ENDPOINT,
      delete: ENDPOINT,
    };
  }

  // Unlike getByParameters, a failed request throws as it is, so the screen can tell support what failed.
  async #query(parameters) {
    const { baseUrl, get } = this.serviceEndpoints;
    const url = `${baseUrl}${get}${parameters.queryselector}${this.objectToQueryString(parameters)}`;
    const response = await this.request().get(url);
    return response.data;
  }

  /** One page of the organization's keys: `{ items, totalItems }`. */
  async list({ organizationId, page = 1, pageSize = 10, showDeleted = false }) {
    const response = await this.#query({
      queryselector: "organization-id",
      search: organizationId,
      organization_id: organizationId,
      exclude_status: showDeleted ? "" : "deleted",
      page,
      pageSize,
    });
    return pageOf(resultOf(response));
  }

  /** One key by id, as the kit's record reads it: `{ record }` (null when it does not exist). */
  async read({ id, organizationId }) {
    const response = await this.#query({ queryselector: "id", search: id, organization_id: organizationId });
    return { record: recordOf(resultOf(response)) };
  }

  /** The statuses a person may set a key to, as the status selector reads them. */
  async statuses({ organizationId }) {
    const response = await this.#query({ queryselector: "status", organization_id: organizationId });
    return resultOf(response);
  }

  async add(payload) {
    return resultOf(await this.create(payload));
  }

  async edit(id, payload) {
    return resultOf(await this.update({ ...payload, id }));
  }

  async rotate(id) {
    return resultOf(await this.post({ id }, { endpoint: `${ENDPOINT}/rotate` }));
  }

  async revoke(id) {
    return resultOf(await this.delete({ id }));
  }
}
