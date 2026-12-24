import { Button as PrimaryButton, tokens } from "@acme/ui";
import * as Tooltip from "@radix-ui/react-tooltip";

/* Old palette: #ff0000, #00ff00 */
function Badge() {
  return (
    <span
      style={{
        color: "#ff0000",
        borderRadius: 4,
        padding: "var(--spacing-sm)",
      }}
    >
      New
    </span>
  );
}

export function Card() {
  return (
    <div
      style={{
        backgroundColor: tokens.color.surface,
        padding: "var(--spacing-md)",
        margin: "12px",
      }}
    >
      <Tooltip.Root>
        <Badge />
        <PrimaryButton>Buy</PrimaryButton>
      </Tooltip.Root>
    </div>
  );
}
