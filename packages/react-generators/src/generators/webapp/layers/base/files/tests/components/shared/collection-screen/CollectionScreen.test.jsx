import { fireEvent, render, screen } from "@testing-library/react";

import CollectionScreenComponent from "@components/shared/collection-screen/CollectionScreen.component";

describe("CollectionScreenComponent", () => {
  it("keeps the title and the create button around the records", () => {
    const onCreate = jest.fn();
    render(
      <CollectionScreenComponent title="Products" description="What you sell" createLabel="New product" onCreate={onCreate}>
        <p>The records</p>
      </CollectionScreenComponent>
    );

    expect(screen.getByRole("heading", { name: "Products" })).toBeInTheDocument();
    expect(screen.getByText("The records")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New product" }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("disables creating while the records load, and offers nothing without a handler", () => {
    const { rerender } = render(
      <CollectionScreenComponent title="Products" createLabel="New product" onCreate={() => {}} disabled />
    );
    expect(screen.getByRole("button", { name: "New product" })).toBeDisabled();

    rerender(<CollectionScreenComponent title="Products" createLabel="New product" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
