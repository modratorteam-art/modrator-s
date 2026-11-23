import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TitleCombobox } from "./title-combobox";

describe("TitleCombobox", () => {
  it("shows the typing box directly, without opening anything", () => {
    render(<TitleCombobox value="" onChange={() => {}} options={["تحية"]} />);
    expect(screen.getByLabelText("عنوان البطاقة")).toBeTruthy();
  });
  it("adds a newly typed title", () => {
    const onChange = vi.fn();
    render(<TitleCombobox value="" onChange={onChange} options={["تحية"]} />);
    const box = screen.getByLabelText("عنوان البطاقة");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "سعر الشحن" } });
    fireEvent.click(screen.getByText(/إضافة عنوان جديد/));
    expect(onChange).toHaveBeenCalledWith("سعر الشحن");
  });
  it("picks an existing title from the list", () => {
    const onChange = vi.fn();
    render(<TitleCombobox value="" onChange={onChange} options={["تحية", "حجز منتج"]} />);
    fireEvent.focus(screen.getByLabelText("عنوان البطاقة"));
    fireEvent.click(screen.getByText("حجز منتج"));
    expect(onChange).toHaveBeenCalledWith("حجز منتج");
  });
});
