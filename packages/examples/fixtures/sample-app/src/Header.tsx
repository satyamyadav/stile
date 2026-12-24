import * as UI from "@acme/ui";
import DatePicker from "react-datepicker";

export function Header() {
  return (
    <UI.Box>
      <h1 style={{ color: "var(--color-text)", fontSize: "24px" }}>Dashboard</h1>
      <a href="#add">Add item</a>
      <UI.Text>Pick a date</UI.Text>
      <DatePicker />
    </UI.Box>
  );
}
