import { fireEvent, screen, waitFor } from "@testing-library/react";

import en from "@i18n/en";
import { renderWithProviders } from "@tests/support/render";
import { serviceMock } from "@tests/security/api-key/security-api-key.fixtures";
import SecurityApiKeyRecordComponent from "@components/pages/security/api-key/record/SecurityApiKeyRecord.component";

const mockService = serviceMock();
jest.mock("@services/security/api-key/security-api-key.service", () => jest.fn(() => mockService));
jest.mock("@veripass/react-sdk", () => ({
  useAuth: () => ({ user: { memberships: { active: { organization_id: "org-1" } } } }),
}));

const entityCopy = en.security.apiKey;
const typeName = (value) =>
  fireEvent.change(screen.getByRole("textbox", { name: entityCopy.columns.name }), { target: { value } });

describe("SecurityApiKeyRecordComponent", () => {
  beforeEach(() => jest.clearAllMocks());

  it("asks for at least one permission", async () => {
    renderWithProviders(<SecurityApiKeyRecordComponent record={null} />);

    typeName("SAP");
    screen.getAllByRole("checkbox").forEach((permission) => fireEvent.click(permission));
    fireEvent.click(screen.getByRole("button", { name: entityCopy.create }));

    expect(await screen.findByText(entityCopy.choosePermission)).toBeInTheDocument();
    expect(mockService.add).not.toHaveBeenCalled();
  });

  it("creates the key and hands its value over", async () => {
    mockService.add.mockResolvedValue({ key: "key_shown_once" });
    const onSecret = jest.fn();
    const onClose = jest.fn();
    renderWithProviders(<SecurityApiKeyRecordComponent record={null} onSecret={onSecret} onClose={onClose} />);

    typeName("SAP");
    fireEvent.click(screen.getByRole("button", { name: entityCopy.create }));

    await waitFor(() => expect(onSecret).toHaveBeenCalledWith("key_shown_once"));
    expect(onClose).toHaveBeenCalled();
  });
});
