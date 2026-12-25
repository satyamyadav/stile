import { Button } from "@acme/ui";
import moment from "moment";

export const App = () => (
  <div style={{ color: "#ff0000" }} onClick={() => console.log(moment())}>
    <Button>Save</Button>
  </div>
);
