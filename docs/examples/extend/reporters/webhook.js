// A reporter sends the report somewhere: here, a short summary to a webhook
module.exports = ({ url }) => ({
  name: "webhook",
  apiVersion: 1,
  remote: true, // runs after the local reporters
  async send({ scan, scores, counts }) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project: scan.project, scores, errors: counts.errors }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`webhook answered ${response.status}`);
  },
});
