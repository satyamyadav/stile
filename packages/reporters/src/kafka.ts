import { API_VERSION, ReporterFactory } from "@stile/types";
import { peer } from "./peer";

export interface KafkaOptions {
  brokers: string[];
  topic: string;
  ssl?: boolean;
  /** As kafkajs takes it: { mechanism, username, password } */
  sasl?: Record<string, unknown>;
}

/** One message per scan, keyed by project so that a project's scans stay in order */
export const kafka: ReporterFactory = (options: KafkaOptions | undefined, run) => {
  const { brokers, topic, ssl, sasl } = options ?? ({} as KafkaOptions);
  if (!Array.isArray(brokers) || !brokers.length) throw new Error("kafka reporter: brokers is required");
  if (typeof topic !== "string" || !topic) throw new Error("kafka reporter: topic is required");
  const { Kafka, CompressionTypes, logLevel } = peer("kafka", "kafkajs", run.root);
  return {
    name: "kafka",
    apiVersion: API_VERSION,
    remote: true,
    async send(report) {
      // Failures are thrown; the client's own log would repeat them
      const client = new Kafka({ clientId: "stile", brokers, ssl, sasl, logLevel: logLevel.NOTHING });
      const producer = client.producer();
      try {
        await producer.connect();
        await producer.send({
          topic,
          // A large report passes the broker's 1 MB limit only compressed
          compression: CompressionTypes.GZIP,
          messages: [{ key: report.scan.project, value: JSON.stringify(report) }],
        });
      } finally {
        await producer.disconnect();
      }
    },
  };
};
