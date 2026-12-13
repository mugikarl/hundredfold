import type { ReactNode } from 'react';
import type { SAppNavAttributes } from '@shopify/app-bridge-types';

/**
 * @shopify/app-bridge-types declares its elements on the global JSX namespace; React 19
 * reads React.JSX, so the one App Bridge element this app uses is declared here too.
 */
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      's-app-nav': Omit<SAppNavAttributes, 'children'> & { children?: ReactNode };
    }
  }
}
