/**
 * Route placeholder while screens land one commit at a time (stage 11). Each screen
 * replaces its entry in App.tsx.
 */
export function ScreenPending({ title }: { title: string }) {
  return (
    <s-page heading={title}>
      <s-section>
        <s-paragraph color="subdued">This screen is being built.</s-paragraph>
      </s-section>
    </s-page>
  );
}
