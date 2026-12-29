import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { componentUsage } from "./component-usage";
import { runRule } from "./testing";

const designSystem = { packages: ["@acme/ui"], ignore: ["react-router-dom"] };

const uses = async (code: string) => {
  const { facts } = await runRule(componentUsage, code, { designSystem });
  return facts.map((f) => [f.name, f.data?.["category"], f.data?.["source"]]);
};

describe("component-usage", () => {
  it("resolves default, named, aliased and namespace imports", async () => {
    expect(
      await uses(`
        import Modal from "@acme/ui/Modal";
        import { Button as Btn, Card } from "@acme/ui";
        import * as M from "@acme/ui";
        const x = <><Modal /><Btn></Btn><Card.Header /><M.Card /></>;
      `)
    ).toEqual([
      ["Modal", "ds", "@acme/ui/Modal"],
      ["Button", "ds", "@acme/ui"],
      ["Card.Header", "ds", "@acme/ui"],
      ["Card", "ds", "@acme/ui"],
    ]);
  });

  it("classifies custom, other and ignored components", async () => {
    expect(
      await uses(`
        import { Fragment } from "react";
        import { Link } from "react-router-dom";
        import { Thing } from "@acme/ui-extra";
        import A from "./A";
        import B from "@/components/B";
        import C from "~/C";
        import { motion } from "framer-motion";
        const Local = () => null;
        const x = <Fragment><Link /><Thing /><A /><B /><C /><motion.div /><Local /></Fragment>;
      `)
    ).toEqual([
      ["Fragment", "ignored", "react"],
      ["Link", "ignored", "react-router-dom"],
      ["Thing", "other", "@acme/ui-extra"],
      ["A", "custom", "./A"],
      ["B", "custom", "@/components/B"],
      ["C", "custom", "~/C"],
      ["motion.div", "other", "framer-motion"],
      ["Local", "custom", "local"],
    ]);
  });

  it("looks through barrels that export each other without walking every route", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-barrels-"));
    const names = Array.from({ length: 40 }, (_, i) => `c${i}`);
    fs.writeFileSync(path.join(root, "index.ts"), names.map((n) => `export * from "./${n}";`).join("\n"));
    for (const name of names) fs.writeFileSync(path.join(root, `${name}.ts`), `export * from "./index";`);
    const code = `import { Nope } from "./index"; const x = <Nope />;`;
    try {
      const { facts } = await runRule(componentUsage, code, { designSystem, root, path: "a.tsx" });
      expect(facts.map((f) => f.data?.["category"])).toEqual(["custom"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("skips DOM elements and code without JSX", async () => {
    expect(
      await uses(`
        import type { Button } from "@acme/ui";
        const x: Array<Button> = [];
        const y = <div><span /><my-element /><svg:path /></div>;
      `)
    ).toEqual([]);
  });
});

describe("component-usage with a design system in the repository", () => {
  let root: string;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-ds-"));
    write("src/ui/index.ts", `export * from "./button";`);
    write("src/ui/button.tsx", `export const Button = () => <button />;`);
    write("src/ui/card.tsx", `export default function Card() { return null; }`);
    write("src/shared/index.ts", `
      export { Button as PrimaryButton } from "../ui/button";
      export { default as Card } from "@/ui/card";
      export * from "../ui";
      export * from "./styled";
    `);
    write("src/shared/styled.ts", `
      import styled from "styled-components";
      import { Button } from "../ui";
      import { Box } from "framer-motion";
      export const BigButton = styled(Button)\`margin: 0;\`;
      export const Panel = styled(Box).attrs({})\`margin: 0;\`;
      export const Plain = styled.div\`margin: 0;\`;
      export const Theme = React.createContext(null);
    `);
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const categories = async (code: string, file = "src/App.tsx") => {
    const designSystem = {
      packages: ["@acme/ui"],
      paths: [path.join(root, "src/ui")],
      aliases: [{ prefix: "@/", target: path.join(root, "src") }],
    };
    const { facts } = await runRule(componentUsage, code, { designSystem, root, path: file });
    return facts.map((f) => [f.name, f.data?.["category"]]);
  };

  it("counts relative, alias and barrel imports of the design system", async () => {
    expect(
      await categories(`
        import { Button } from "./ui";
        import Card from "@/ui/card";
        import * as UI from "@/ui";
        import { PrimaryButton, Card as Shared, Button as Starred } from "@/shared";
        const x = <><Button /><Card /><UI.Button /><PrimaryButton /><Shared /><Starred /></>;
      `)
    ).toEqual([
      ["Button", "ds"],
      ["Card", "ds"],
      ["Button", "ds"],
      ["Button", "ds"],
      ["Card", "ds"],
      ["Button", "ds"],
    ]);
  });

  it("gives styled components the category of what they wrap", async () => {
    expect(
      await categories(`
        import styled from "styled-components";
        import { Dialog } from "@acme/ui";
        import { BigButton, Panel, Plain } from "@/shared";
        const Wide = styled(Dialog)({});
        const Wider = styled(Wide)\`margin: 0;\`;
        const Own = styled.div\`margin: 0;\`;
        const x = <><Wide /><Wider /><BigButton /><Panel /><Plain /><Own /></>;
      `)
    ).toEqual([
      ["Dialog", "ds"],
      ["Dialog", "ds"],
      ["Button", "ds"],
      ["Panel", "other"],
      ["Plain", "custom"],
      ["Own", "custom"],
    ]);
  });

  it("gives memo and observer components the category of what they wrap", async () => {
    write("src/Rows.tsx", `
      import * as React from "react";
      import { Button } from "@acme/ui";
      export const MemoButton = React.memo(Button);
      export default React.memo(Button);
    `);
    write("src/Row.tsx", `
      import { memo } from "react";
      function Row() { return null; }
      export default memo(Row);
    `);
    expect(
      await categories(`
        import { memo } from "react";
        import { observer } from "mobx-react-lite";
        import styled from "styled-components";
        import { Button, Card } from "@acme/ui";
        import { Chart } from "charts";
        import DefaultButton, { MemoButton } from "@/Rows";
        import Row from "@/Row";
        const Compared = memo(Button, () => true);
        const Typed = memo(Button) as typeof Button;
        const Header = observer(Card.Header);
        const Both = memo(observer(Button));
        const Wide = memo(styled(Button)\`margin: 0;\`);
        const Graph = memo(Chart);
        const Own = memo(() => <Card />);
        const x = <><Compared /><Typed /><Header /><Both /><Wide /><MemoButton /><DefaultButton /><Graph /><Own /><Row /></>;
      `)
    ).toEqual([
      ["Card", "ds"],
      ["Button", "ds"],
      ["Button", "ds"],
      ["Card.Header", "ds"],
      ["Button", "ds"],
      ["Button", "ds"],
      ["Button", "ds"],
      ["Button", "ds"],
      ["Graph", "other"],
      ["Own", "custom"],
      ["Row", "custom"],
    ]);
  });

  it("marks local components built on the design system, up to 30% custom inside", async () => {
    write("src/Copy.tsx", `
      import { Button } from "@acme/ui";
      import { Clock } from "icons";
      export default function Copy() { return <div><span>Copy</span><Button><Clock /></Button></div>; }
      export const Twice = () => <Copy />;
      export function Hand() { return <button>Copy</button>; }
      export const Text = () => <div>text</div>;
    `);
    const { facts } = await runRule(
      componentUsage,
      `
        import { memo } from "react";
        import { Button as B } from "@acme/ui";
        import Copy, { Twice, Hand, Text } from "@/Copy";
        const AtLimit = memo(() => <><B /><B /><B /><B /><B /><B /><B /><button /><input /><Hand /></>);
        const OverLimit = () => <><B /><B /><button /></>;
        function Tree() { return <><B /><B /><B /><Tree /></>; }
        const A = () => <Other />;
        const Other = () => <A />;
        const Slot = ({ icon: Icon }) => <Icon />;
        const Page = () => <><Copy /><Twice /><Hand /><Text /><AtLimit /><OverLimit /><Tree /><A /><Slot /></>;
      `,
      { designSystem: { packages: ["@acme/ui"], aliases: [{ prefix: "@/", target: path.join(root, "src") }] }, root, path: "src/Page.tsx" }
    );
    const custom = facts.filter((f) => f.data?.["category"] === "custom");
    const marked = (value?: string) => [...new Set(custom.filter((f) => f.value === value).map((f) => f.name))].sort();
    expect(marked("built-on-system")).toEqual(["AtLimit", "Copy", "Tree", "Twice"]);
    expect(marked()).toEqual(["A", "Hand", "Icon", "Other", "OverLimit", "Slot", "Text"]);
    expect(facts.filter((f) => f.data?.["category"] !== "custom" && f.value !== undefined)).toEqual([]);
  });

  it("treats aliased local files as custom and contexts as ignored", async () => {
    write("src/Widget.tsx", `export const Widget = () => null;`);
    expect(
      await categories(`
        import { createContext } from "react";
        import { Widget } from "@/Widget";
        import { Theme } from "@/shared";
        import { UserContext } from "some-library";
        const Store = createContext<number>(0);
        const x = <><Widget /><Theme /><UserContext /><Store /></>;
      `)
    ).toEqual([
      ["Widget", "custom"],
      ["Theme", "ignored"],
      ["UserContext", "ignored"],
      ["Store", "ignored"],
    ]);
  });

  it("gives member aliases the category of their source", async () => {
    write("src/aliases.ts", `
      import { Typography, Form } from "@acme/ui";
      import { motion } from "framer-motion";
      export const { Title, Text: Copy } = Typography;
      export const FormItem = Form.Item;
      const Moving = motion.div;
      export { Moving };
      export default Form.List;
    `);
    expect(
      await categories(`
        import { Typography, Form } from "@acme/ui";
        import List, { Title, Copy, FormItem, Moving } from "@/aliases";
        const { Paragraph } = Typography;
        const Item = Form.Item as React.FC;
        const Again = Item;
        const Local = () => null;
        const Renamed = Local;
        function Page(props) {
          const { Icon } = props;
          return <><Paragraph /><Item /><Again /><Renamed /><Icon />
            <Title /><Copy /><FormItem /><Moving /><List /></>;
        }
      `)
    ).toEqual([
      ["Typography.Paragraph", "ds"],
      ["Form.Item", "ds"],
      ["Form.Item", "ds"],
      ["Renamed", "custom"],
      ["Icon", "custom"],
      ["Typography.Title", "ds"],
      ["Typography.Text", "ds"],
      ["Form.Item", "ds"],
      ["Moving", "other"],
      ["Form.List", "ds"],
    ]);
  });

  it("follows exact, prefix and pattern aliases of the repository's packages", async () => {
    write("pkg/kit/src/dialog.tsx", `export const Dialog = () => null;`);
    write("pkg/app/src/header.tsx", `export const Header = () => null;`);
    write("pkg/ui/src/chip.tsx", `export const Chip = () => null;`);
    const aliases = [
      { prefix: "#header", target: path.join(root, "pkg/app/src/header.tsx") },
      { prefix: "kit/*/view", target: path.join(root, "pkg/kit/src/*.tsx") },
      { prefix: "@app*", target: path.join(root, "pkg/app/src*") },
      { prefix: "ui/", target: path.join(root, "pkg/ui/src") },
      { prefix: "kit/", target: path.join(root, "pkg/kit") },
      { prefix: "react", target: path.join(root, "node_modules/react") },
    ];
    const designSystem = { packages: [], paths: [path.join(root, "pkg/ui")], aliases };
    const { facts } = await runRule(
      componentUsage,
      `
        import { Header } from "#header";
        import { Dialog } from "kit/dialog/view";
        import { Header as Partial } from "@app/header";
        import { Chip } from "ui/chip";
        import Icon from "kit/icon.svg";
        import { Other } from "kite";
        const x = <><Header /><Dialog /><Partial /><Chip /><Icon /><Other /></>;
      `,
      { designSystem, root }
    );
    expect(facts.map((f) => f.data?.["category"])).toEqual(["custom", "custom", "custom", "ds", "custom", "other"]);
  });

  it("records which design system entry each use comes from", async () => {
    write("two/kit/button.tsx", `export const Kit = () => null;`);
    write("two/barrel/index.ts", `
      export * from "@acme/ui";
    `);
    write("two/shared/index.ts", `
      import styled from "styled-components";
      import { Kit } from "../kit/button";
      import { Chart } from "@acme/charts";
      export * from "../kit/button";
      export * from "../barrel";
      export { Chart as Graph };
      export const Wide = styled(Chart)\`margin: 0;\`;
      export const Alias = Kit;
    `);
    const designSystem = {
      packages: ["@acme/ui", "@acme/charts", "@acme/ui/forms"],
      paths: [path.join(root, "two/kit")],
      root,
    };
    const { facts } = await runRule(
      componentUsage,
      `
        import { Button } from "@acme/ui";
        import Input from "@acme/ui/forms/Input";
        import { Kit, Graph, Wide, Alias, Unknown } from "./shared";
        import * as All from "./shared";
        import { Local } from "./local";
        const x = <><Button /><Input /><Kit /><Graph /><Wide /><Alias /><All.Kit /><Unknown /><Local /></>;
      `,
      { designSystem, root, path: "two/App.tsx" }
    );
    expect(facts.map((f) => [f.name, f.data?.["system"]])).toEqual([
      ["Button", "@acme/ui"],
      ["Input", "@acme/ui/forms"],
      ["Kit", "./two/kit"],
      ["Chart", "@acme/charts"],
      ["Chart", "@acme/charts"],
      ["Kit", "./two/kit"],
      ["Kit", "./two/kit"],
      ["Unknown", "@acme/ui"],
      ["Local", undefined],
    ]);
    expect(facts[0].data?.["systems"]).toBe("4");
  });

  it("does not mark facts for a single design system", async () => {
    const { facts } = await runRule(componentUsage, `import { B } from "@acme/ui"; const x = <B />;`, {
      designSystem: { packages: ["@acme/ui"] },
    });
    expect(facts[0].data).toEqual({ category: "ds", source: "@acme/ui", system: "@acme/ui" });
  });

  it("records nothing for the design system's own files", async () => {
    expect(await categories(`const A = () => null; const x = <A />;`, "src/ui/button.tsx")).toEqual([]);
  });
});

describe("React members through the default import", () => {
  it("ignores React.Fragment", async () => {
    const { facts } = await runRule(componentUsage, `import React from "react"; const x = <React.Fragment />;`);
    expect(facts.map((f) => f.data?.["category"])).toEqual(["ignored"]);
  });
});
