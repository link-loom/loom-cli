import { Button } from "@mui/material";
import { AddOutlined as AddIcon } from "@mui/icons-material";

const CREATE_SX = { textTransform: "none", fontWeight: 600, fontSize: "13px", boxShadow: "none" };

// The card of a list screen. The title and the create button stay put while only the records load.
function CollectionScreenComponent({ title, description, createLabel, onCreate, disabled = false, children }) {
  return (
    <section className="container-fluid my-4 px-2 px-sm-4">
      <div className="row">
        <div className="col-12">
          <article className="card shadow">
            <section className="card-body p-3 p-sm-4">
              <header className="d-flex justify-content-between align-items-start gap-2">
                <section>
                  <h4 className="mt-0 mb-1">{title}</h4>
                  {description && <p className="text-muted font-14 mb-3">{description}</p>}
                </section>
                {onCreate && (
                  <section className="flex-shrink-0">
                    <Button variant="contained" disabled={disabled} onClick={onCreate} sx={CREATE_SX}>
                      <AddIcon fontSize="small" sx={{ mr: 0.5, fontSize: 16 }} />
                      {createLabel}
                    </Button>
                  </section>
                )}
              </header>
              {children}
            </section>
          </article>
        </div>
      </div>
    </section>
  );
}

export default CollectionScreenComponent;
