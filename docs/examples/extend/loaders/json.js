// A loader reads a new kind of file for your rules
module.exports = {
  name: "json",
  apiVersion: 1,
  load(file) {
    try {
      return { kind: "json", data: JSON.parse(file.content) };
    } catch (error) {
      error.name = "ParseError"; // the scan reports the file and goes on
      throw error;
    }
  },
};
