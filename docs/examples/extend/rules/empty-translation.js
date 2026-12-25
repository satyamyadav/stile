// A rule for what the loader above returns
module.exports = {
  name: "empty-translation",
  apiVersion: 1,
  accepts: ["json"],
  checks: true,
  run({ input, report }) {
    for (const [key, text] of Object.entries(input.data)) {
      if (!text) report({ message: `No text for "${key}"` });
    }
  },
};
