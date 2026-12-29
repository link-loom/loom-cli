import { screen } from "@testing-library/react";

import appConfig from "@app-config";
import { renderWithProviders } from "@tests/support/render";
import { RECORD, serviceMock } from "@tests/security/api-key/security-api-key.fixtures";
import SecurityApiKeyDialogComponent from "@components/pages/security/api-key/record/SecurityApiKeyDialog.component";

const mockService = serviceMock();
jest.mock("@services/security/api-key/security-api-key.service", () => jest.fn(() => mockService));
jest.mock("@veripass/react-sdk", () => ({
  useAuth: () => ({ user: { memberships: { active: { organization_id: "org-1" } } } }),
}));

describe("SecurityApiKeyDialogComponent", () => {
  it("opens the key the address names", async () => {
    mockService.read.mockResolvedValue({ record: RECORD });
    renderWithProviders(<SecurityApiKeyDialogComponent />, {
      route: `${appConfig.basePath}/security/api-keys?id=${RECORD.id}`,
    });

    expect(await screen.findByDisplayValue(RECORD.name)).toBeInTheDocument();
    expect(mockService.read).toHaveBeenCalledWith({ id: RECORD.id, organizationId: "org-1" });
  });
});
