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
