/** The Shaper binary that "stile dashboard" runs: a pinned release, downloaded once and verified */
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

export const SHAPER_VERSION = "v0.30.0";
const RELEASE = `https://github.com/taleshape-com/shaper/releases/download/${SHAPER_VERSION}`;

const ASSETS: Record<string, { name: string; sha256: string }> = {
  "darwin-x64": {
    name: "shaper-darwin-amd64",
    sha256: "50640015c63072f35b10de34fe6a3d773365feb79b7c604c19e2638c8b637a37",
  },
  "darwin-arm64": {
    name: "shaper-darwin-arm64",
    sha256: "56ec88950adcb0a757fc60df094009f7138a4c65b1e7096adf49295e8afdb596",
  },
  "linux-x64": {
    name: "shaper-linux-amd64",
    sha256: "e450c0c1e76ac848363d6ba71724219b94cb92c01ba8c36256201299c327059f",
  },
  "linux-arm64": {
    name: "shaper-linux-arm64",
    sha256: "0d029ac4f0bc2b2a3ba098eb4bd7b046fb8cf96ed18d18b6aef51058e256e748",
  },
};

export function shaperAsset(platform: string = process.platform, arch: string = process.arch) {
  const asset = ASSETS[`${platform}-${arch}`];
  if (!asset) {
    throw new Error(
      `"stile dashboard" needs macOS or Linux (x64 or arm64), not ${platform}-${arch}. ` +
        `On Windows run it in WSL, or use "stile server".`
    );
  }
  return asset;
}

/** Writes to a temporary name and renames only after the checksum matches */
export async function download(url: string, sha256: string, file: string, get: typeof fetch = fetch): Promise<void> {
  const response = await get(url);
  if (!response.ok || !response.body) throw new Error(`Could not download ${url}: HTTP ${response.status}`);

  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.part`;
  const hash = createHash("sha256");
  try {
    const handle = await fs.promises.open(temporary, "w");
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk);
        await handle.write(chunk);
      }
    } finally {
      await handle.close();
    }
    const found = hash.digest("hex");
    if (found !== sha256) throw new Error(`Checksum mismatch for ${url}: expected ${sha256}, got ${found}`);
    fs.chmodSync(temporary, 0o755);
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

/** STILE_SHAPER_PATH, or the pinned release in <dir>/bin */
export async function shaperBinary(dir: string): Promise<string> {
  const own = process.env["STILE_SHAPER_PATH"];
  if (own) {
    if (!fs.existsSync(own)) throw new Error(`STILE_SHAPER_PATH: no file at ${own}`);
    return path.resolve(own);
  }
  const { name, sha256 } = shaperAsset();
  const file = path.join(dir, "bin", `shaper-${SHAPER_VERSION}`);
  if (!fs.existsSync(file)) {
    console.log(`Downloading Shaper ${SHAPER_VERSION} from GitHub (about 130 MB, first start only)`);
    await download(`${RELEASE}/${name}`, sha256, file);
  }
  return file;
}
