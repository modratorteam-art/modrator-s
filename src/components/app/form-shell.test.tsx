import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Ban, Type } from "lucide-react";
import { FullScreenForm, FormSection, useFormSections } from "./form-shell";

// The save button sits in the form's own action bar, exactly like the real card forms.
function Harness() {
  const sec = useFormSections();
  return (
    <FullScreenForm title="نموذج" onClose={() => {}} sections={sec} footer={<button onClick={() => sec.open("الرد")}>احفظ</button>}>
      <FormSection icon={Type} title="الرد" required><textarea aria-label="الرد" /></FormSection>
      <FormSection icon={Ban} title="لا تفعل" optional><textarea aria-label="لا تفعل" /></FormSection>
    </FullScreenForm>
  );
}

afterEach(cleanup);

describe("form sections", () => {
  it("starts every part closed and opens only the part the user clicks", () => {
    render(<Harness />);
    expect(screen.queryByLabelText("الرد")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("لا تفعل")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /لا تفعل/ }));
    expect(screen.getByLabelText("لا تفعل")).toBeInTheDocument();
    expect(screen.queryByLabelText("الرد")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /لا تفعل/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("also starts the base title part closed until selected", () => {
    render(
      <FullScreenForm title="نموذج" onClose={() => {}}>
        <FormSection icon={Type} title="عنوان البطاقة"><input aria-label="العنوان" /></FormSection>
        <FormSection icon={Ban} title="لا تفعل"><textarea aria-label="لا تفعل" /></FormSection>
      </FullScreenForm>,
    );
    expect(screen.queryByLabelText("العنوان")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("لا تفعل")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /عنوان البطاقة/ }));
    expect(screen.getByLabelText("العنوان")).toBeInTheDocument();
  });

  it("opens the base part by default when marked plain, others stay closed", () => {
    render(
      <FullScreenForm title="نموذج" onClose={() => {}}>
        <FormSection icon={Type} title="عنوان البطاقة" plain><input aria-label="العنوان" /></FormSection>
        <FormSection icon={Ban} title="لا تفعل"><textarea aria-label="لا تفعل" /></FormSection>
      </FullScreenForm>,
    );
    expect(screen.getByLabelText("العنوان")).toBeInTheDocument();
    expect(screen.queryByLabelText("لا تفعل")).not.toBeInTheDocument();
  });

  it("opens a part from the action bar when its required field is still empty", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "احفظ" }));
    expect(screen.getByLabelText("الرد")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /الرد/ })).toHaveAttribute("aria-expanded", "true");
  });
});
