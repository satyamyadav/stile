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
