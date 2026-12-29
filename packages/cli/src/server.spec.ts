import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ensureEnv, serverDown, serverToken } from "./server";

describe("stile server", () => {
  let dir: string;

  beforeEach(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stile-server-")), "server");
  });

  it("creates private passwords once and keeps them", () => {
    const first = ensureEnv(dir);

    expect(first["STILE_TOKEN"]).toMatch(/^[0-9a-f]{48}$/);
    expect(new Set(Object.values(first)).size).toBe(Object.keys(first).length);
    expect(fs.statSync(path.join(dir, ".env")).mode & 0o777).toBe(0o600);
    expect(ensureEnv(dir)).toEqual(first);
  });

  it("gives a folder of its own its own Docker project", () => {
    expect(ensureEnv(dir)["STILE_COMPOSE_PROJECT"]).toMatch(/^stile-server-[0-9a-f]{8}$/);
  });

  describe("with a stand-in for docker", () => {
    const { PATH, STILE_COMPOSE_PROJECT } = process.env;
    let bin: string;
    const calls = () => fs.readFileSync(path.join(bin, "calls"), "utf-8");
    const docker = (volumes: string) => {
      fs.writeFileSync(path.join(bin, "docker"), `#!/bin/sh\necho "$@" >> "${bin}/calls"\n[ "$1" = volume ] && printf "${volumes}"\nexit 0\n`, { mode: 0o755 });
    };

    beforeEach(() => {
      bin = fs.mkdtempSync(path.join(os.tmpdir(), "stile-docker-"));
      process.env["PATH"] = `${bin}${path.delimiter}${PATH}`;
    });
    afterEach(() => {
      process.env["PATH"] = PATH;
      if (STILE_COMPOSE_PROJECT === undefined) delete process.env["STILE_COMPOSE_PROJECT"];
      else process.env["STILE_COMPOSE_PROJECT"] = STILE_COMPOSE_PROJECT;
    });

    it("deletes the data of a server started under a name of its own", () => {
      docker("mine_data");
      process.env["STILE_COMPOSE_PROJECT"] = "mine";
      ensureEnv(dir);
      delete process.env["STILE_COMPOSE_PROJECT"];

      serverDown({ dir, deleteData: true });

      expect(calls()).toContain("project=mine\n");
      expect(calls()).toMatch(/compose -p mine .* down --volumes/);
    });

    it("does not call it done when there is no data to delete", () => {
      docker("");
      ensureEnv(dir);

      expect(() => serverDown({ dir, deleteData: true })).toThrow(/nothing was deleted.*STILE_COMPOSE_PROJECT/);
      expect(calls()).not.toContain("compose -p");
      serverDown({ dir });
      expect(calls()).toContain(" down\n");
    });
  });

  it("prints the token", () => {
    const { STILE_TOKEN } = ensureEnv(dir);
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);

    serverToken({ dir });

    expect(log).toHaveBeenCalledWith(STILE_TOKEN);
    log.mockRestore();
  });

  it("says what to do when there is no server", () => {
    expect(() => serverDown({ dir })).toThrow(/server up/);
  });
});
