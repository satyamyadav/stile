import { BrowserRouter, Link } from "react-router-dom";
import { Button, Stack } from "@acme/ui";
import { Card as ProductCard } from "./Card";
import { Header } from "./Header";
import { Report } from "./Report";

// Brand blue used to be #0055ff, do not reintroduce it.
export function App() {
  return (
    <BrowserRouter>
      <Stack>
        <Header />
        <Link to="/reports">Reports</Link>
        <div style={{ padding: 0, margin: 0, width: "100%" }}>
          <Button>Save</Button>
          <ProductCard />
          <Report />
        </div>
      </Stack>
    </BrowserRouter>
  );
}
