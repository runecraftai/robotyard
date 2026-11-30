import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';

import { themeCss } from '@robotyard/ui';

import { createAppRouter } from './router.tsx';
import './styles.css';

const host = document.getElementById('root');

if (host === null) {
  throw new Error('the root element is missing from index.html');
}

// The tokens the components read are published once, at load: both variants are
// in the sheet and the browser picks one through `data-theme`, never at runtime.
const tokens = document.createElement('style');
tokens.textContent = themeCss;
document.head.append(tokens);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: false },
  },
});
const router = createAppRouter();

createRoot(host).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
