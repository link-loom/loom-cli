import { screen } from "@testing-library/react";

import appConfig from "@app-config";
import en from "@i18n/en";
import { renderWithProviders } from "@tests/support/render";
import { RECORD, serviceMock } from "@tests/security/api-key/security-api-key.fixtures";
import SecurityApiKeyDetailComponent from "@components/pages/security/api-key/record/SecurityApiKeyDetail.component";

const mockService = serviceMock();
jest.mock("@services/security/api-key/security-api-key.service", () => jest.fn(() => mockService));
jest.mock("@veripass/react-sdk", () => ({
  useAuth: () => ({ user: { memberships: { active: { organization_id: "org-1" } } } }),
}));

const entityCopy = en.security.apiKey;
const renderDetail = () =>
  renderWithProviders(<SecurityApiKeyDetailComponent />, {
    route: `${appConfig.basePath}/security/api-keys/${RECORD.id}`,
    path: `${appConfig.basePath}/security/api-keys/:id`,
  });

describe("SecurityApiKeyDetailComponent", () => {
  beforeEach(() => jest.clearAllMocks());

  it("shows the key of the address with what the server keeps", async () => {
    mockService.read.mockResolvedValue({ record: RECORD });
    renderDetail();

    expect(await screen.findByDisplayValue(RECORD.name)).toBeInTheDocument();
    expect(screen.getByText(RECORD.key_hint)).toBeInTheDocument();
    expect(mockService.read).toHaveBeenCalledWith({ id: RECORD.id, organizationId: "org-1" });
  });

  it("says when the key does not exist", async () => {
    mockService.read.mockResolvedValue({ record: null });
    renderDetail();

    expect(await screen.findByText(entityCopy.notFound)).toBeInTheDocument();
  });
});
