/** @stile/preset-react: opinionated defaults for React projects */
import type { StileConfig } from "@stile/types";

const preset: Partial<StileConfig> = {
  include: ["src/**/*"],
  exclude: ["**/*.{spec,test,stories}.*", "**/__tests__/**"],
  designSystem: { ignore: ["react", "react-dom", "react-router", "react-router-dom"] },
  rules: {
    "component-usage": {},
    tokens: {},
    dependency: { track: ["react", "react-dom", "typescript"] },
  },
};

export default preset;
