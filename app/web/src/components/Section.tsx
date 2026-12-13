import type { ReactNode } from 'react';

/** A section whose heading row carries a right-aligned summary or link. */
export function Section({
  heading,
  meta,
  children,
}: {
  heading: string;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <s-section accessibilityLabel={heading}>
      <s-stack gap="base">
        <s-stack
          direction="inline"
          justifyContent="space-between"
          alignItems="center"
          gap="small-200"
        >
          <s-heading>{heading}</s-heading>
          {meta}
        </s-stack>
        {children}
      </s-stack>
    </s-section>
  );
}
