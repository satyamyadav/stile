import moment from "moment";
import { Table, tokens } from "@acme/ui";
import { LineChart, Line } from "recharts";
import { Footer } from "./Footer";

export function Report() {
  return (
    <section
      style={{
        color: "#333333",
        backgroundColor: "#fafafa",
        padding: "20px",
        marginTop: 10,
        fontSize: "13px",
        borderRadius: "3px",
        borderColor: tokens.color.primary,
      }}
    >
      <p>{moment().format("YYYY-MM-DD")}</p>
      <Table />
      <LineChart>
        <Line />
      </LineChart>
      <Footer />
    </section>
  );
}
