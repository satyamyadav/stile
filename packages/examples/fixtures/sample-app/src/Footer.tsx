import { Stack, tokens } from "@acme/ui";

// Issue #123: keep the footer free of raw values.
export function Footer() {
  return (
    <Stack>
      <footer style={{ color: tokens.color.text, fontSize: tokens.fontSize.body, margin: 0 }}>
        Sample
      </footer>
    </Stack>
  );
}
