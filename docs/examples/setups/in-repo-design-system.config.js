// The design system is a folder of this repository, as with shadcn/ui
module.exports = {
  project: "web",
  extends: ["@stile/preset-react"],
  include: ["src/**/*.{ts,tsx,css,scss}"],
  designSystem: {
    packages: ["./src/components/ui"],
    ignore: ["react", "react-dom", "next", "lucide-react"], // not design system material
  },
  tokens: "./tokens.json",
};
