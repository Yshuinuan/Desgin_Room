import { Outlet } from 'react-router-dom';

import { TopBar } from './TopBar';

export function AppLayout() {
  return (
    <div className="qws-app">
      <TopBar />
      <main className="qws-app__main">
        <Outlet />
      </main>
    </div>
  );
}
