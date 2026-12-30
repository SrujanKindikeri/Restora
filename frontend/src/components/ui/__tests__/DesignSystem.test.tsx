import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RestoraLogo } from "@/components/brand/RestoraLogo";
import { Button } from "@/components/ui/Button";
import { DataTable, DataColumn } from "@/components/ui/DataTable";
import { PasswordInput, Switch } from "@/components/ui/Inputs";
import { Modal } from "@/components/ui/Overlays";
import { ToastProvider } from "@/components/ui/Feedback";
import { ThemeProvider } from "@/hooks/useTheme";
import { DesignSystemPage } from "@/pages/design-system/DesignSystemPage";

describe("Restora Design System", () => {
  it("renders RestoraLogo variants properly", () => {
    const { rerender } = render(<RestoraLogo variant="primary" showTagline />);
    expect(screen.getByText("Restora")).toBeInTheDocument();
    expect(screen.getByText("Run Your Restaurant Smarter.")).toBeInTheDocument();

    rerender(<RestoraLogo variant="icon-only" />);
    expect(screen.queryByText("Restora")).not.toBeInTheDocument();
  });

  it("handles Button loading and disabled states", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>
    );
    const btn = screen.getByRole("button", { name: /save/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("toggles PasswordInput visibility with accessible button", () => {
    render(<PasswordInput label="Password" />);
    const input = screen.getByLabelText("Password") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input.type).toBe("password");
  });

  it("toggles Switch with aria-checked", () => {
    const onChange = vi.fn();
    render(<Switch label="Maintenance" checked={false} onChange={onChange} />);
    const sw = screen.getByRole("switch", { name: "Maintenance" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("filters and sorts DataTable rows", () => {
    type Row = { id: string; name: string };
    const rows: Row[] = [
      { id: "1", name: "Bravo" },
      { id: "2", name: "Alpha" },
    ];
    const cols: DataColumn<Row>[] = [
      { key: "name", header: "Name", sortable: true, sortValue: (r) => r.name, render: (r) => r.name },
    ];
    render(
      <DataTable
        data={rows}
        columns={cols}
        rowKey={(r) => r.id}
        searchable
        searchFilter={(r, q) => r.name.toLowerCase().includes(q)}
      />
    );
    expect(screen.getByText("Bravo")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Filter rows..."), { target: { value: "alp" } });
    expect(screen.queryByText("Bravo")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it("closes Modal on Escape key", () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Test Modal">
        Body
      </Modal>
    );
    expect(screen.getByRole("dialog", { name: "Test Modal" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("renders DesignSystemPage and switches light/dark theme", () => {
    localStorage.clear();
    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter>
            <DesignSystemPage />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    );
    expect(screen.getByText("1. Brand Identity")).toBeInTheDocument();
    expect(screen.getByText("4. Liquid Glass Surface System")).toBeInTheDocument();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    fireEvent.click(screen.getAllByRole("button", { name: /switch to dark theme/i })[0]);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });
});
