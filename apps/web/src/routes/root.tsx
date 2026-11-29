import { Outlet } from '@tanstack/react-router';

/** The shell: no navigation of its own, so no control can lead outside the slice's routes. */
export function RootLayout() {
  return <Outlet />;
}
