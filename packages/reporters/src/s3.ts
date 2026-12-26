import { API_VERSION, ReporterFactory } from "@stile/types";
import { peer } from "./peer";

export interface S3Options {
  bucket: string;
  /** Folder in the bucket, default "stile" */
  prefix?: string;
  region?: string;
  /** For S3-compatible storage, such as MinIO */
  endpoint?: string;
  forcePathStyle?: boolean;
  /** For the whole upload in ms, default 30000 */
  timeout?: number;
}

/** One object per scan. Credentials come from the usual AWS places. */
export const s3: ReporterFactory = (options: S3Options | undefined, run) => {
  const { bucket, prefix = "stile", region, endpoint, forcePathStyle, timeout = 30000 } = options ?? ({} as S3Options);
  if (typeof bucket !== "string" || !bucket) throw new Error("s3 reporter: bucket is required");
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error("s3 reporter: timeout must be a number above 0");
  const { S3Client, PutObjectCommand } = peer("s3", "@aws-sdk/client-s3", run.root);
  return {
    name: "s3",
    apiVersion: API_VERSION,
    remote: true,
    async send(report) {
      const { project, timestamp, scanId } = report.scan;
      const folder = [prefix.replace(/\/+$/, ""), project.replace(/[^\w.@-]+/g, "_"), timestamp.slice(0, 10)];
      const client = new S3Client({ region, endpoint, forcePathStyle });
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: [...folder, `${scanId}.json`].filter(Boolean).join("/"),
            Body: JSON.stringify(report),
            ContentType: "application/json",
          }),
          // The client itself waits for ever on a server that does not answer
          { abortSignal: AbortSignal.timeout(timeout) }
        );
      } finally {
        client.destroy();
      }
    },
  };
};
